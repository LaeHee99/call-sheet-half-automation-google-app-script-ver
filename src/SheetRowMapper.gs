// 1부터 시작하는 시트 열 번호. B, C, G, I, M은 기존 수식을 유지한다.
const FORMULA_COLUMNS = Object.freeze([2, 3, 7, 9, 13]);

function mappingError_(message) {
  const error = new Error(message);
  error.name = 'SheetMappingError';
  return error;
}

/**
 * 검증된 후보자 정보에서 실제로 쓸 셀만 생성한다.
 * 빈 선택값을 보내지 않아 N열도 선택했을 때만 수식을 대체한다.
 */
function mapCandidateCells_(values) {
  const cells = [];
  const assigned = new Set();
  function add(column, label, value) {
    if (!Number.isInteger(column) || column < 1 || column > CONFIG.COLUMN_COUNT) {
      throw mappingError_(label + ' 항목의 열 번호가 명부 범위를 벗어났습니다.');
    }
    const letter = String.fromCharCode(64 + column);
    if (FORMULA_COLUMNS.includes(column)) {
      throw mappingError_(letter + '열은 자동 계산 열입니다. ' + label + ' 항목의 연결을 확인해 주세요.');
    }
    if (assigned.has(column)) {
      throw mappingError_(letter + '열에 입력 항목이 중복 연결됐습니다.');
    }
    // 시트 머리글 검증과 동일하게 공백과 줄바꿈 차이는 허용한다.
    // 다른 이름이나 열 순서 변경은 잘못된 저장을 막기 위해 계속 차단한다.
    const header = SHEET_HEADERS[column - 1] || '';
    if (header.replace(/\s+/g, '') !== label.replace(/\s+/g, '')) {
      throw mappingError_(letter + '열 머리글 불일치 (' + header +
        ' / 예상 항목 ' + label + '). 명부 열 설정을 확인해 주세요.');
    }
    assigned.add(column);
    if (value) cells.push({ column, letter, label, value });
  }

  add(1, '후보자 ID', values.candidateId);
  add(5, '매칭 진행 상황', CONFIG.DEFAULT_MATCHING_STATUS);
  add(6, '다음 조치', CONFIG.DEFAULT_NEXT_ACTION);
  add(17, '희망 조건', values.conditions);
  for (const field of getCandidateOptions_()) {
    add(field.column, field.label, values[field.key]);
  }
  if (assigned.size + FORMULA_COLUMNS.length !== CONFIG.COLUMN_COUNT) {
    throw mappingError_('명부에 연결되지 않은 항목이 있습니다.');
  }
  return cells.sort((a, b) => a.column - b.column);
}
