/**
 * 프로그램 공통 설정
 *
 * 실제 스프레드시트 ID는 스크립트 속성에서 관리한다.
 * 시트 구조와 관련된 고정 설정은 이 파일에서 관리한다.
 */
const CONFIG = Object.freeze({

  // 대상 명부 탭 이름
  SHEET_NAME: '2. 고관여후보자 명부',

  // 머리글 행 번호
  HEADER_ROW: 5,

  // 후보자 데이터 입력 시작 행
  FIRST_DATA_ROW: 6,

  // 전체 열 개수 (A ~ V)
  COLUMN_COUNT: 22,

  // 빈 행이 부족할 때 추가할 행 개수
  EXPANSION_ROWS: 20,

  // 신규 후보자 등록 시 기본값
  DEFAULT_MATCHING_STATUS: '매칭 대기',

  DEFAULT_NEXT_ACTION: 'GA 탐색'

});


/**
 * 스크립트 속성에서 대상 스프레드시트 ID를 가져온다.
 *
 * @return {string} 스프레드시트 ID
 */
function getSpreadsheetId_() {

  const properties =
    PropertiesService.getScriptProperties();

  const spreadsheetId =
    properties.getProperty('SPREADSHEET_ID');

  // 설정값이 존재하지 않는 경우 실행 중단
  if (!spreadsheetId || !spreadsheetId.trim()) {

    throw new Error(
      'SPREADSHEET_ID가 설정되지 않았습니다.'
    );
  }

  return spreadsheetId.trim();
}