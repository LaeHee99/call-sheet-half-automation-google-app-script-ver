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

// Sheets API에서 문자열 또는 숫자로 계산된 후보자 ID를 동일한 방식으로 읽는다.
function effectiveId_(cell) {
  const value = cell?.effectiveValue;
  return value?.stringValue ?? value?.numberValue ?? '';
}

function matchingRosterRows_(rows, candidateId) {
  return rows.flatMap((value, index) =>
    normalizedId_(value) === candidateId ? [CONFIG.FIRST_DATA_ROW + index] : []);
}

// 같은 시트에 여러 범위를 요청하면 GridData가 여러 개 반환될 수 있다.
function requestedGrid_(sheet, row, column) {
  return sheet?.data?.find(data =>
    (data.startRow || 0) === row - 1 && (data.startColumn || 0) === column - 1);
}

function preparedCallRow_(cells) {
  return CALL_FORMULAS.every(c => hasFormula_(cells, c)) &&
    [2, 5, 6, 7, 9, 10].every(c => cells[c-1]?.dataValidation?.condition?.type === 'ONE_OF_LIST');
}

function occupiedCallRow_(cells) {
  return cells.some((cell, index) => cell.userEnteredValue &&
    !(CALL_FORMULAS.includes(index+1) && hasFormula_(cells, index+1)));
}

// 저장 직전 콜기록의 전체 ID와 대상 행, 기존 명부의 전체 ID를 함께 확인한다.
// 시트 직접 편집자는 ScriptLock으로 잠글 수 없어 조회 후 쓰기 사이의 위험을 줄인다.
function verifyWriteTargets_(id, log, call, history, roster, existingRow, candidateId) {
  const templateRow = call.expand ? call.sourceRow : call.row;
  const ranges = [
    log.prefix + 'C' + CONFIG.FIRST_DATA_ROW + ':C',
    log.prefix + 'A' + templateRow + ':U' + templateRow,
  ];
  // 중간에 양식을 삽입한다면 그 위치가 여전히 빈 구간인지도 확인한다.
  const inserting = call.expand && call.row <= log.last;
  if (inserting) ranges.push(log.prefix + 'A' + call.row + ':U' + call.row);
  if (existingRow) ranges.push(roster.prefix + 'A' + CONFIG.FIRST_DATA_ROW + ':A');
  const response = Sheets.Spreadsheets.get(id, {
    ranges,
    fields: 'sheets(properties(sheetId,gridProperties(rowCount,columnCount)),data(startRow,startColumn,rowData(values(userEnteredValue,effectiveValue,dataValidation))))',
  });
  const currentLog = response.sheets.find(s => s.properties.sheetId === log.sheetId);
  const grid = currentLog?.properties?.gridProperties;
  if (!grid || grid.rowCount !== log.last || grid.columnCount !== log.width) return false;

  const idsData = requestedGrid_(currentLog, CONFIG.FIRST_DATA_ROW, 3);
  const template = requestedGrid_(currentLog, templateRow, 1)?.rowData?.[0]?.values;
  if (!idsData || !template || !preparedCallRow_(template)) return false;
  const ids = (idsData.rowData || []).map(row => effectiveId_(row.values?.[0]));
  while (ids.length && ids[ids.length - 1] === '') ids.pop();
  // 뒤의 기록이 먼저 채워졌다면 그 다음 위치부터 다시 찾는다.
  if (call.row < CONFIG.FIRST_DATA_ROW + ids.length) return false;
  if (!call.expand && occupiedCallRow_(template)) return false;
  if (inserting) {
    const insertion = requestedGrid_(currentLog, call.row, 1);
    if (!insertion || occupiedCallRow_(insertion.rowData?.[0]?.values || [])) return false;
  }
  // 저장 계획을 만든 뒤 드롭다운이 변경됐어도 최신 선택 규칙을 적용한다.
  if (prepareWrites_(log, { row: call.row, cells: template }, history, true).errors) return false;

  if (existingRow) {
    const currentRoster = response.sheets.find(s => s.properties.sheetId === roster.sheetId);
    const data = requestedGrid_(currentRoster, CONFIG.FIRST_DATA_ROW, 1);
    if (!data) return false;
    const rosterIds = (data.rowData || []).map(row => effectiveId_(row.values?.[0]));
    const matchingRows = matchingRosterRows_(rosterIds, candidateId);
    if (matchingRows.length !== 1 || matchingRows[0] !== existingRow) return false;
  }
  return true;
}

// 잠금 대기 중 다른 등록이 행을 확장할 수 있어 ID와 행 수는 잠금 후 다시 읽는다.
// 요청한 범위의 순서와 실제 탭 순서가 달라도 같은 탭을 찾도록 sheetId를 사용한다.
function registrationSnapshot_(id, tabs) {
  const response = Sheets.Spreadsheets.get(id, {
    ranges: tabs.map(t => t.prefix + t.key + CONFIG.FIRST_DATA_ROW + ':' + t.key),
    fields: 'developerMetadata(metadataId,metadataKey,metadataValue,visibility),' +
      'sheets(properties(sheetId,gridProperties(rowCount,columnCount)),data(rowData(values(effectiveValue))))',
  });
  for (const tab of tabs) {
    const sheet = response.sheets.find(s => s.properties.sheetId === tab.sheetId);
    const grid = sheet.properties.gridProperties;
    tab.last = grid.rowCount;
    tab.width = grid.columnCount;
    tab.ids = (sheet.data[0].rowData || []).map(row => effectiveId_(row.values?.[0]));
    while (tab.ids.length && tab.ids[tab.ids.length - 1] === '') tab.ids.pop();
    // 마지막 사용 행은 빈칸이 없을 때 복제할 양식 후보이기도 하다.
    const gap = tab.key === 'A' ? tab.ids.findIndex(v => !normalizedId_(v)) : -1;
    tab.from = CONFIG.FIRST_DATA_ROW + Math.max(0, gap < 0 ? tab.ids.length - 1 : gap);
  }
  return response.developerMetadata || [];
}

// 평소에는 두 탭의 짧은 구간을 한 번에 읽는다. 빈 양식이 없으면 다음 구간만 넓게 검사한다.
function readPages_(id, tabs, size) {
  const ranges = tabs.map(tab => {
    tab.to = Math.min(tab.last, tab.from + size - 1);
    return tab.prefix + 'A' + tab.from + ':' + tab.end + tab.to;
  });
  const response = Sheets.Spreadsheets.get(id, {
    ranges, fields: 'sheets(properties(sheetId),data(rowData(values(userEnteredValue,effectiveValue,dataValidation))))',
  });
  for (const tab of tabs) {
    const sheet = response.sheets.find(s => s.properties.sheetId === tab.sheetId);
    tab.rows = sheet.data[0].rowData || [];
  }
}

function nextPage_(id, tab) {
  if (tab.to >= tab.last) return false;
  tab.from = tab.to + 1;
  readPages_(id, [tab], 100);
  return true;
}

function findRosterTarget_(id, sheet) {
  const first = CONFIG.FIRST_DATA_ROW;
  const { last, ids } = sheet;
  let template;
  let lastOccupied = first - 1;
  do {
    const { rows, from } = sheet;
    for (let i = 0; i < rows.length; i++) {
      const cells = rows[i].values || [];
      const row = from + i;
      const free = availableRow_(cells) && !normalizedId_(ids[row - first]);
      if (!free) lastOccupied = row;
      if (!preparedRow_(cells)) continue;
      if (free) return { row, cells };
      template = { row, cells };
    }
  } while (nextPage_(id, sheet));
  // 양식이 불완전하거나 하단에 별도 데이터가 있으면 자동 삽입을 중단한다.
  if (!template || lastOccupied > template.row || sheet.width < CONFIG.COLUMN_COUNT) {
    throw new Error('명부 마지막 행의 수식과 드롭다운, 열 개수를 확인해 주세요.');
  }
  return expansionTarget_(sheet, template, last, CONFIG.COLUMN_COUNT);
}

// 양식 밖에도 열이 있다면 행 전체를 중간 삽입하지 않는다. 별도 관리 열의
// 기존 셀 위치를 그대로 두고 시트 끝에 추가한 뒤 마지막 정상 양식을 복사한다.
function expansionTarget_(sheet, template, last, width) {
  const after = sheet.width > width ? last : template.row;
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
      // 빈 객체와 userEnteredValue 필드 마스크로 기존 값만 삭제한다.
      rows: [{ values: [cell.clear ? {} : { userEnteredValue: { stringValue: cell.value } }] }],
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
  const { last, ids } = sheet;
  let template;
  do {
    const { rows, from } = sheet;
    for (let i = 0; i < rows.length; i++) {
      const cells = rows[i].values || [];
      const row = from + i;
      const ready = preparedCallRow_(cells);
      const occupied = occupiedCallRow_(cells);
      if (!ready) {
        if (occupied) template = null;
        continue;
      }
      if (!occupied && row >= 6 + ids.length) return { row, cells };
      template = { row, cells };
    }
  } while (nextPage_(id, sheet));
  if (!template) throw Error('콜기록의 수식과 드롭다운을 확인해 주세요.');
  return expansionTarget_(sheet, template, last, CALL_HEADERS.length);
}

function prepareWrites_(sheet, target, cells, history) {
  const sheetId = sheet.sheetId;
  for (const cell of cells) {
    const rule = target.cells[cell.column - 1]?.dataValidation;
    if (!cell.clear && rule?.condition.type === 'ONE_OF_LIST' &&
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

// 재상담은 명부의 기존 행을 갱신한다. A열 ID와 자동 계산 열은 유지하고
// D·E·F 및 입력값은 신규 등록 기준으로 반영하며 빈 상담 항목의 기존 수동 값은 지운다.
function existingRosterCells_(cells, target) {
  const updates = cells.filter(cell => cell.column !== 1);
  const assigned = new Set(updates.map(cell => cell.column));
  const fields = getCandidateOptions_().concat({ column: 17, label: '희망 조건' });
  for (const field of fields) {
    const previous = target.cells[field.column - 1];
    // N열의 기존 자동 수식 등 양식 수식은 빈 입력 때문에 삭제하지 않는다.
    if (!assigned.has(field.column) && previous?.userEnteredValue &&
        !hasFormula_(target.cells, field.column)) {
      updates.push({ column: field.column, label: field.label, clear: true });
    }
  }
  return updates.sort((a, b) => a.column - b.column);
}

// 탭 구조 확인은 대기열 밖에서 처리한다. 실제 저장 위치와 요청 이력은 잠금 안에서만 결정한다.
function saveCandidate_(cells, history, requestId) {
  const id = getSpreadsheetId_();
  const book = SpreadsheetApp.openById(id);
  const log = { sheetId: callSheet_(book).getSheetId(), prefix: "'" + CALL_TAB + "'!", key: 'C', end: 'U' };
  const tabs = [log];
  if (cells.length) {
    const roster = book.getSheetByName(CONFIG.SHEET_NAME);
    if (!roster) throw Error('고관여후보자 명부 탭을 확인해 주세요.');
    validateSheetHeaders_(roster);
    tabs.push({ sheetId: roster.getSheetId(), prefix: "'" + CONFIG.SHEET_NAME.replace(/'/g, "''") + "'!", key: 'A', end: 'V' });
  }
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) {
    return { status: 'busy', message: '다른 상담을 등록 중입니다. 같은 요청을 다시 시도해 주세요.' };
  }
  try {
    let wasUpdating = false;
    // 직접 편집으로 위치가 바뀌면 최신 ID 목록으로 한 번만 등록 계획을 다시 세운다.
    for (let attempt = 0; attempt < 2; attempt++) {
      const metadata = registrationSnapshot_(id, tabs);
      const receipt = registrationReceipt_(metadata, requestId);
      if (receipt.previous) return receipt.previous;
      const sheet = tabs[1];
      const matchingRows = sheet ? matchingRosterRows_(sheet.ids, cells[0].value) : [];
      if (matchingRows.length > 1) {
        return { status: 'invalid', errors: { form: '명부에 동일 후보자 ID가 여러 행에 있습니다. 중복 행을 확인한 뒤 다시 등록해 주세요.' } };
      }
      const existingRow = matchingRows[0];
      if (wasUpdating && !existingRow) break;
      if (existingRow) wasUpdating = true;
      // 기존 행의 드롭다운과 입력값을 조회해 갱신 대상을 정확하게 결정한다.
      if (existingRow) sheet.from = existingRow;
      readPages_(id, tabs, 10);
      const call = findCallTarget_(id, log);
      const batch = prepareWrites_(log, call, history, true);
      if (batch.errors) return { status: 'invalid', errors: batch.errors };
      const result = { status: 'created', callRow: call.row };
      if (existingRow) {
        const existing = sheet.rows[0];
        // 처음 읽은 행 번호와 상세 조회 시점의 후보자 ID가 일치해야 한다.
        if (!existing?.values?.length ||
            normalizedId_(effectiveId_(existing.values[0])) !== cells[0].value) continue;
        const target = { row: existingRow, cells: existing.values };
        const roster = prepareWrites_(sheet, target, existingRosterCells_(cells, target), false);
        if (roster.errors) return { status: 'invalid', errors: roster.errors };
        batch.requests.push(...roster.requests);
        result.updatedRow = existingRow;
      } else if (sheet) {
        const target = findRosterTarget_(id, sheet);
        const roster = prepareWrites_(sheet, target, cells, false);
        if (roster.errors) return { status: 'invalid', errors: roster.errors };
        batch.requests.push(...roster.requests);
        result.row = target.row;
      }
      batch.requests.push(...receipt.requests(result));
      if (!verifyWriteTargets_(id, log, call, history, sheet, existingRow, cells[0]?.value)) continue;
      Sheets.Spreadsheets.batchUpdate({ requests: batch.requests }, id);
      return result;
    }
    return { status: 'invalid', errors: { form: '등록 중 콜기록 또는 명부의 후보자 행 위치가 변경되었습니다. 시트를 확인한 뒤 다시 등록해 주세요.' } };
  } finally {
    lock.releaseLock();
  }
}

// 콜 ID가 아니라 등록 시도별 난수로 재전송을 판별한다. 정상 재연락은 새 ID를 받는다.
// 영수증에는 후보자 정보 없이 요청 ID, 처리 시각과 행 번호만 보관한다.
function registrationReceipt_(metadata, requestId) {
  const key = 'callSheet.receipt.v1';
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
