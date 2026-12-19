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
  try {
    requireAccess_();
  } catch {
    return HtmlService.createHtmlOutput('접근 권한이 없습니다. 로그인 계정과 ALLOWED_EMAILS 설정을 확인해 주세요.');
  }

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
 * 서버의 동작 모드를 화면에 함께 전달한다.
 *
 * @return {Object} 동작 모드와 상담 항목
 */
function getFormOptions() {

  return { mode: requireAccess_(), fields: getCandidateOptions_() };
}

/**
 * 프론트엔드에서 호출하는 시트 연결 확인 함수
 *
 * @return {Object} 시트 연결 결과
 */
function checkSheetConnection() {

  requireAccess_();
  return checkSheetConnection_();
}
/**
 * 검증 모드는 시트에 접근하지 않는다. 화면을 열어 둔 동안 모드가 바뀌면 다시 확인한다.
 * 실제 등록은 WRITE가 명시된 경우에만 허용한다.
 */
function submitCandidate(input, expectedMode) {
  const mode = requireAccess_();
  if (mode !== expectedMode) {
    return { status: 'changed', message: '등록 설정이 변경됐습니다. 새로고침 후 다시 시도해 주세요.' };
  }
  const checked = validateCandidate_(input);
  if (checked.errors) return { status: 'invalid', errors: checked.errors };
  const cells = mapCandidateCells_(checked.values);
  if (mode === 'PREVIEW') return { status: 'preview', cells };
  return saveCandidate_(cells);
}
