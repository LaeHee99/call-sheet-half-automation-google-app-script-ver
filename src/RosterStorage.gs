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
  if (!template || lastOccupied > template.row || sheet.getMaxColumns() !== CONFIG.COLUMN_COUNT) {
    throw new Error('명부 마지막 행의 수식과 드롭다운, 열 개수를 확인해 주세요.');
  }
  return { row: template.row + 1, cells: template.cells, expand: true, last };
}

// 새 행에는 서식과 규칙, 자동 채움 수식만 복제한다. 기존 후보자 값은 복사하지 않는다.
function growthRequests_(sheetId, target) {
  const count = CONFIG.EXPANSION_ROWS;
  const startIndex = target.row - 1;
  const requests = startIndex === target.last
    ? [{ appendDimension: { sheetId, dimension: 'ROWS', length: count } }]
    : [{ insertDimension: { range: { sheetId, dimension: 'ROWS', startIndex,
        endIndex: startIndex + count }, inheritFromBefore: true } }];

  function copy(pasteType, first, width) {
    requests.push({ copyPaste: {
      source: grid_(sheetId, target.row - 1, 1, first, width),
      destination: grid_(sheetId, target.row, count, first, width),
      pasteType,
    } });
  }
  copy('PASTE_FORMAT', 1, CONFIG.COLUMN_COUNT);
  copy('PASTE_DATA_VALIDATION', 1, CONFIG.COLUMN_COUNT);
  for (const col of FORMULA_COLUMNS.concat(14)) {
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

function saveCandidate_(cells) {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) {
    return { status: 'busy', message: '다른 상담을 등록 중입니다. 잠시 후 다시 시도해 주세요.' };
  }
  try {
    const sheet = getCandidateSheet_();
    validateSheetHeaders_(sheet);
    const id = sheet.getParent().getId();
    const sheetId = sheet.getSheetId();
    const target = findRosterTarget_(id, sheet, cells[0].value);
    if (target.duplicate) return { status: 'duplicate', row: target.duplicate };

    // 시트의 실제 선택 목록이 바뀐 경우 등록 전에 사용자에게 알려 준다.
    for (const cell of cells) {
      const rule = (target.cells[cell.column - 1] || {}).dataValidation;
      if (rule && rule.condition.type === 'ONE_OF_LIST' &&
          !(rule.condition.values || []).some(v => v.userEnteredValue === cell.value)) {
        return { status: 'invalid', errors: { [cell.column === 4 ? 'owner' : 'form']:
          cell.label + ' 항목이 명부의 선택 목록과 일치하지 않습니다.' } };
      }
    }
    // 행 확장과 모든 값 입력을 하나의 원자적 요청으로 처리한다.
    const requests = target.expand ? growthRequests_(sheetId, target) : [];
    requests.push(...cellRequests_(sheetId, target.row, cells));
    Sheets.Spreadsheets.batchUpdate({ requests }, id);
    return { status: 'created', row: target.row };
  } finally {
    lock.releaseLock();
  }
}
