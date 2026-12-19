// 1부터 시작하는 시트 열 번호. B, C, G, I, M은 기존 수식을 유지한다.
const FORMULA_COLUMNS = Object.freeze([2, 3, 7, 9, 13]);

/**
 * 검증된 후보자 정보에서 실제로 쓸 셀만 생성한다.
 * 빈 선택값을 보내지 않아 N열도 선택했을 때만 수식을 대체한다.
 */
function mapCandidateCells_(values) {
  const cells = [];
  const assigned = new Set();
  function add(column, label, value) {
    if (!Number.isInteger(column) || column < 1 || column > CONFIG.COLUMN_COUNT ||
        FORMULA_COLUMNS.includes(column) || assigned.has(column) ||
        SHEET_HEADERS[column - 1] !== label) {
      throw new Error('명부 열 설정을 확인해 주세요.');
    }
    assigned.add(column);
    if (value) cells.push({ column, letter: String.fromCharCode(64 + column), label, value });
  }

  add(1, '후보자 ID', values.candidateId);
  add(5, '매칭 진행 상황', CONFIG.DEFAULT_MATCHING_STATUS);
  add(6, '다음 조치', CONFIG.DEFAULT_NEXT_ACTION);
  add(17, '희망 조건', values.conditions);
  for (const field of getCandidateOptions_()) {
    add(field.column, field.label, values[field.key]);
  }
  if (assigned.size + FORMULA_COLUMNS.length !== CONFIG.COLUMN_COUNT) {
    throw new Error('명부에 연결되지 않은 항목이 있습니다.');
  }
  return cells.sort((a, b) => a.column - b.column);
}
