/**
 * 대상 스프레드시트에서 고관여후보자 명부 탭을 가져온다.
 *
 * @return {GoogleAppsScript.Spreadsheet.Sheet}
 */
function getCandidateSheet_() {
  // 스크립트 속성에서 스프레드시트 ID 조회
  const spreadsheetId = getSpreadsheetId_();

  // 스프레드시트 열기
  const spreadsheet = SpreadsheetApp.openById(spreadsheetId);

  // 대상 명부 탭 조회
  const sheet = spreadsheet.getSheetByName(CONFIG.SHEET_NAME);

  // 탭이 존재하지 않으면 실행 중단
  if (!sheet) {
    throw new Error('고관여후보자 명부 탭을 찾을 수 없습니다.');
  }

  return sheet;
}

/**
 * 실제 시트의 머리글과 프로그램이 기대하는
 * 머리글의 위치 및 이름이 일치하는지 검증한다.
 *
 * 시트 양식 변경으로 잘못된 열에 데이터가
 * 입력되는 사고를 방지하기 위한 검증이다.
 *
 * @param {GoogleAppsScript.Spreadsheet.Sheet} sheet
 */
function validateSheetHeaders_(sheet) {
  // 최종 고관여후보자 명부의 A~V열 머리글
  const expectedHeaders = [
    '후보자 ID', // A
    '이름', // B
    '연락처', // C
    '담당자', // D
    '매칭 진행 상황', // E
    '다음 조치', // F
    '상담날짜', // G
    '본업 여부', // H
    '거주지', // I
    '현직 설계사 여부', // J
    '보험 경력', // K
    '자격증', // L
    '활동 형태', // M
    '활동 시작 시점', // N
    '활동 가능 시간', // O
    '희망 월수입', // P
    '희망 조건', // Q
    '고려 사항', // R
    '연락 가능 시간', // S
    '미팅 가능 시간', // T
    '이동 가능 지역', // U
    '정보 전달 동의', // V
  ];

  // 대상 시트의 열 개수 확인
  if (sheet.getMaxColumns() < CONFIG.COLUMN_COUNT) {
    throw new Error('명부의 열 개수가 부족합니다. 시트 양식을 확인해 주세요.');
  }

  // 5행 A열부터 V열까지 한 번에 조회
  const actualHeaders = sheet
    .getRange(CONFIG.HEADER_ROW, 1, 1, CONFIG.COLUMN_COUNT)
    .getDisplayValues()[0];

  // 각 열의 머리글 검증
  for (let i = 0; i < expectedHeaders.length; i++) {
    // 공백 및 줄바꿈 제거 후 비교
    const expected = expectedHeaders[i].replace(/\s+/g, '');

    const actual = actualHeaders[i].replace(/\s+/g, '');

    if (expected !== actual) {
      // 배열 인덱스를 실제 열 문자로 변환
      const column = String.fromCharCode(65 + i);

      throw new Error(
        `${column}열 머리글이 일치하지 않습니다. ` + `예상 항목: ${expectedHeaders[i]}`
      );
    }
  }
}

/**
 * 스프레드시트 연결 및 명부 구조 확인
 *
 * 후보자 데이터는 조회하거나 수정하지 않는다.
 *
 * @return {Object} 연결 확인 결과
 */
function checkSheetConnection_() {
  // 대상 명부 조회
  const sheet = getCandidateSheet_();

  // 머리글 검증
  validateSheetHeaders_(sheet);

  // 검증에 성공하면 결과 반환
  return {
    success: true,

    message: '구글 시트 연결 및 머리글 검증 성공',

    sheetName: sheet.getName(),

    columnCount: CONFIG.COLUMN_COUNT,
  };
}
