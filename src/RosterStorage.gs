// Sheets API의 GridRange는 0부터, 행 번호와 화면 열 번호는 1부터 시작한다.
function grid_(sheetId, row, count, firstColumn, width) {
  return { sheetId, startRowIndex: row - 1, endRowIndex: row - 1 + count,
    startColumnIndex: firstColumn - 1, endColumnIndex: firstColumn - 1 + width };
}

// 숫자로 보관된 기존 ID도 비교하되 신규 값은 반드시 문자열로 쓴다.
function normalizedId_(value) {
  const text = String(value == null ? '' : value).trim();
  return /^[0-9]{1,8}$/.test(text) ? text.padStart(8, '0') : '';
}

function hasFormula_(cells, column) {
  const cell = cells[column - 1];
  return Boolean(cell && cell.userEnteredValue && cell.userEnteredValue.formulaValue);
}

// N열의 템플릿 수식만 예외로 허용한다. 수동 입력된 N열과 작성 중인 행은 건너뛴다.
function availableRow_(cells) {
  return cells.every((cell, index) => {
    const col = index + 1;
    if (!cell.userEnteredValue) return true;
    return (FORMULA_COLUMNS.includes(col) || col === 14) && hasFormula_(cells, col);
  });
}

function preparedRow_(cells) {
  return FORMULA_COLUMNS.every(col => hasFormula_(cells, col)) &&
    [4, 5, 6, 8, 10, 11, 14, 16, 22].every(col => {
      const rule = cells[col - 1] && cells[col - 1].dataValidation;
      return rule && rule.condition && ['ONE_OF_LIST', 'ONE_OF_RANGE'].includes(rule.condition.type);
    });
}

// 전체 ID를 먼저 확인한 뒤 빈칸을 찾는다. 이름과 연락처의 계산 결과는 가져오지 않는다.
function findRosterTarget_(id, sheet, candidateId) {
  const tab = "'" + CONFIG.SHEET_NAME.replace(/'/g, "''") + "'!";
  const first = CONFIG.FIRST_DATA_ROW;
  const ids = Sheets.Spreadsheets.Values.get(id, tab + 'A' + first + ':A',
    { valueRenderOption: 'UNFORMATTED_VALUE' }).values || [];
  const index = ids.findIndex(row => normalizedId_(row[0]) === candidateId);
  if (index >= 0) return { duplicate: first + index };

  const last = sheet.getMaxRows();
  let template;
  let lastOccupied = first - 1;
  for (let from = first; from <= last; from += 100) {
    const to = Math.min(last, from + 99);
    // 이미 ID가 있는 구간은 생략하되 마지막 양식 행은 확장용으로 확인한다.
    if (to < last && to - first + 1 < ids.length &&
        ids.slice(from - first, to - first + 1).every(row => normalizedId_(row[0]))) {
      lastOccupied = to;
      continue;
    }
    const response = Sheets.Spreadsheets.get(id, {
      ranges: [tab + 'A' + from + ':V' + to],
      fields: 'sheets(data(rowData(values(userEnteredValue,dataValidation))))',
    });
    const rows = response.sheets[0].data[0].rowData || [];
    for (let i = 0; i < rows.length; i++) {
      const cells = rows[i].values || [];
      const row = from + i;
      const free = availableRow_(cells) && !normalizedId_((ids[row - first] || [])[0]);
      if (!free) lastOccupied = row;
      if (!preparedRow_(cells)) continue;
      if (free) return { row, cells };
      template = { row, cells };
    }
  }
  // 양식이 불완전하거나 하단에 별도 데이터가 있으면 자동 삽입을 중단한다.
  if (!template || lastOccupied > template.row || sheet.getMaxColumns() < CONFIG.COLUMN_COUNT) {
    throw new Error('명부 마지막 행의 수식과 드롭다운, 열 개수를 확인해 주세요.');
  }
  return expansionTarget_(sheet, template, last, CONFIG.COLUMN_COUNT);
}

// 양식 밖에도 열이 있다면 행 전체를 중간 삽입하지 않는다. 별도 관리 열의
// 기존 셀 위치를 그대로 두고 시트 끝에 추가한 뒤 마지막 정상 양식을 복사한다.
function expansionTarget_(sheet, template, last, width) {
  const after = sheet.getMaxColumns() > width ? last : template.row;
  return { row: after + 1, sourceRow: template.row, cells: template.cells, expand: true, last };
}

// 새 행에는 서식과 규칙, 자동 채움 수식만 복제한다. 기존 후보자 값은 복사하지 않는다.
function growthRequests_(sheetId, target, width = CONFIG.COLUMN_COUNT, formulas = FORMULA_COLUMNS.concat(14)) {
  const count = CONFIG.EXPANSION_ROWS;
  const startIndex = target.row - 1;
  const requests = startIndex === target.last
    ? [{ appendDimension: { sheetId, dimension: 'ROWS', length: count } }]
    : [{ insertDimension: { range: { sheetId, dimension: 'ROWS', startIndex,
        endIndex: startIndex + count }, inheritFromBefore: true } }];

  function copy(pasteType, first, width) {
    requests.push({ copyPaste: {
      source: grid_(sheetId, target.sourceRow, 1, first, width),
      destination: grid_(sheetId, target.row, count, first, width),
      pasteType,
    } });
  }
  copy('PASTE_FORMAT', 1, width);
  copy('PASTE_DATA_VALIDATION', 1, width);
  for (const col of formulas) {
    if (hasFormula_(target.cells, col)) copy('PASTE_FORMULA', col, 1);
  }
  return requests;
}

// stringValue는 앞자리 0을 보존하고 '='로 시작하는 메모도 수식으로 실행하지 않는다.
function cellRequests_(sheetId, row, cells) {
  return cells.map(cell => ({
    updateCells: {
      start: { sheetId, rowIndex: row - 1, columnIndex: cell.column - 1 },
      rows: [{ values: [{ userEnteredValue: { stringValue: cell.value } }] }],
      fields: 'userEnteredValue',
    },
  }));
}

function callSheet_(book) {
  const sheet = book.getSheetByName(CALL_TAB);
  if (!sheet || sheet.getMaxColumns() < CALL_HEADERS.length) throw Error('콜기록 탭을 확인해 주세요.');
  const names = sheet.getRange(5, 1, 1, CALL_HEADERS.length).getDisplayValues()[0];
  if (CALL_HEADERS.some((name, i) => name.replace(/\s/g, '') !== (names[i] || '').replace(/\s/g, ''))) {
    throw Error('콜기록 5행 머리글을 확인해 주세요.');
  }
  return sheet;
}

// 콜기록은 같은 ID도 반복 가능하다. 최신 콜 계산을 위해 마지막 ID 다음부터 찾는다.
function findCallTarget_(id, sheet) {
  const tab = "'" + CALL_TAB + "'!";
  const last = sheet.getMaxRows();
  const ids = Sheets.Spreadsheets.Values.get(id, tab + 'C6:C',
    { valueRenderOption: 'UNFORMATTED_VALUE' }).values || [];
  let template;
  // 양식만 있고 ID가 없는 마지막 구간도 검사한다. K~O에 수기 입력한 행은 건너뛴다.
  for (let from = Math.max(6, 5 + ids.length); from <= last; from += 100) {
    const response = Sheets.Spreadsheets.get(id, {
      ranges: [tab + 'A' + from + ':U' + Math.min(last, from + 99)],
      fields: 'sheets(data(rowData(values(userEnteredValue,dataValidation))))',
    });
    const rows = response.sheets[0].data[0].rowData || [];
    for (let i = 0; i < rows.length; i++) {
      const cells = rows[i].values || [];
      const row = from + i;
      const ready = CALL_FORMULAS.every(c => hasFormula_(cells, c)) &&
        [2, 5, 6, 7, 9, 10].every(c => cells[c-1]?.dataValidation?.condition?.type === 'ONE_OF_LIST');
      const occupied = cells.some((cell, j) => cell.userEnteredValue &&
        !(CALL_FORMULAS.includes(j+1) && hasFormula_(cells, j+1)));
      if (!ready) {
        if (occupied) template = null;
        continue;
      }
      if (!occupied && row >= 6 + ids.length) return { row, cells };
      template = { row, cells };
    }
  }
  if (!template) throw Error('콜기록의 수식과 드롭다운을 확인해 주세요.');
  return expansionTarget_(sheet, template, last, CALL_HEADERS.length);
}

function prepareWrites_(sheet, target, cells, history) {
  const sheetId = sheet.getSheetId();
  for (const cell of cells) {
    const rule = target.cells[cell.column - 1]?.dataValidation;
    if (rule?.condition.type === 'ONE_OF_LIST' &&
        !(rule.condition.values || []).some(v => v.userEnteredValue === cell.value)) {
      const key = cell.column === (history ? 2 : 4) ? 'owner' : 'form';
      return { errors: { [key]: cell.label + ' 항목이 시트의 선택 목록과 일치하지 않습니다.' } };
    }
  }
  const requests = [];
  if (target.expand) {
    requests.push(...(history
      ? growthRequests_(sheetId, target, CALL_HEADERS.length, CALL_FORMULAS)
      : growthRequests_(sheetId, target)));
  }
  requests.push(...cellRequests_(sheetId, target.row, cells));
  return { requests };
}

// 한 잠금 안에서 두 탭의 위치를 정하고 Sheets API 요청 하나로 함께 반영한다.
function saveCandidate_(cells, history, requestId) {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) {
    return { status: 'busy', message: '다른 상담을 등록 중입니다. 잠시 후 다시 시도해 주세요.' };
  }
  try {
    const id = getSpreadsheetId_();
    const receipt = registrationReceipt_(id, requestId);
    if (receipt.previous) return receipt.previous;
    const book = SpreadsheetApp.openById(id);
    const log = callSheet_(book);
    const call = findCallTarget_(id, log);
    const batch = prepareWrites_(log, call, history, true);
    if (batch.errors) return { status: 'invalid', errors: batch.errors };
    const result = { status: 'created', callRow: call.row };
    if (cells.length) {
      const sheet = book.getSheetByName(CONFIG.SHEET_NAME);
      if (!sheet) throw Error('고관여후보자 명부 탭을 확인해 주세요.');
      validateSheetHeaders_(sheet);
      const target = findRosterTarget_(id, sheet, cells[0].value);
      if (target.duplicate) {
        result.existingRow = target.duplicate;
      } else {
        const roster = prepareWrites_(sheet, target, cells, false);
        if (roster.errors) return { status: 'invalid', errors: roster.errors };
        batch.requests.push(...roster.requests);
        result.row = target.row;
      }
    }
    batch.requests.push(...receipt.requests(result));
    Sheets.Spreadsheets.batchUpdate({ requests: batch.requests }, id);
    return result;
  } finally {
    lock.releaseLock();
  }
}

// 콜 ID가 아니라 등록 시도별 난수로 재전송을 판별한다. 정상 재연락은 새 ID를 받는다.
// 영수증에는 후보자 정보 없이 요청 ID, 처리 시각과 행 번호만 보관한다.
function registrationReceipt_(id, requestId) {
  const key = 'callSheet.receipt.v1';
  const metadata = Sheets.Spreadsheets.get(id, {
    fields: 'developerMetadata(metadataId,metadataKey,metadataValue,visibility)'
  }).developerMetadata || [];
  const receipts = metadata.filter(item =>
    item.metadataKey === key && item.visibility === 'PROJECT'
  ).map(item => ({ id: item.metadataId, ...JSON.parse(item.metadataValue) }));
  const previous = receipts.find(item => item.requestId === requestId);
  if (previous) return { previous: { ...previous.result, replayed: true } };

  // 동일 배치의 응답이 지연되어도 같은 metadataId 생성은 한 번만 성공한다.
  // 다른 기능의 기존 ID는 건드리지 않고 빈 번호를 찾는다.
  const used = new Set(metadata.map(item => item.metadataId));
  let metadataId = parseInt(requestId.slice(0, 7), 16) + 1;
  while (used.has(metadataId)) metadataId++;
  return {
    requests(result) {
      // 메타데이터 용량을 제한한다. 가장 최근 100건만 유지한다.
      const cleanup = receipts.sort((a, b) => b.timestamp - a.timestamp).slice(99)
        .map(item => ({ deleteDeveloperMetadata: {
          dataFilter: { developerMetadataLookup: { metadataId: item.id, metadataKey: key, visibility: 'PROJECT' } }
        } }));
      return cleanup.concat({ createDeveloperMetadata: { developerMetadata: {
        metadataId, metadataKey: key, visibility: 'PROJECT', location: { spreadsheet: true },
        metadataValue: JSON.stringify({ requestId, timestamp: Date.now(), result })
      } } });
    }
  };
}
