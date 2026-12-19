/**
 * 웹 앱 메인 페이지 진입점
 *
 * 사용자가 웹 앱 URL에 접속하면 실행된다.
 * Index.html 내부의 템플릿 코드를 처리한 후
 * 완성된 HTML 페이지를 반환한다.
 *
 * @return {GoogleAppsScript.HTML.HtmlOutput}
 */
function doGet() {

  return HtmlService
    .createTemplateFromFile('Index')
    .evaluate()
    .setTitle('고관여 후보자 상담 등록')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1');
}


/**
 * 분리된 HTML 파일을 불러오는 공통 함수
 *
 * CSS와 JavaScript를 별도 파일로 관리하기 위해 사용한다.
 *
 * @param {string} filename 불러올 파일명
 * @return {string} 해당 파일의 HTML 문자열
 */
function include_(filename) {

  return HtmlService
    .createHtmlOutputFromFile(filename)
    .getContent();
}

/**
 * 프론트엔드에 상담 입력 항목을 제공한다.
 *
 * 추후 사용자 접근 권한 검증을 적용할 예정이다.
 *
 * @return {Array<Object>} 상담 항목 및 선택지 목록
 */
function getFormOptions() {

  return getCandidateOptions_();
}

/**
 * 프론트엔드에서 호출하는 시트 연결 확인 함수
 *
 * @return {Object} 시트 연결 결과
 */
function checkSheetConnection() {

  return checkSheetConnection_();
}