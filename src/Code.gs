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