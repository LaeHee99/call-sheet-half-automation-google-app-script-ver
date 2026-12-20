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
    .setTitle('후보자 콜 등록')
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
function getFormOptions(token) {

  return { ...checkSession(token), fields: getCandidateOptions_(), callFields: callOptions_() };
}

/**
 * 프론트엔드에서 호출하는 시트 연결 확인 함수
 *
 * @return {Object} 시트 연결 결과
 */
function checkSheetConnection(token) {

  requireAccess_(token);
  const result = checkSheetConnection_();
  callSheet_(SpreadsheetApp.openById(getSpreadsheetId_()));
  result.sheetName = CALL_TAB + ' / ' + result.sheetName;
  result.columnCount += CALL_HEADERS.length;
  return result;
}

// 선택 요청을 받은 시각을 사용한다. 등록할 때 다시 시간을 계산하지 않는다.
function getCallTime(token) {
  const selected = new Date();
  requireAccess_(token);
  return Utilities.formatDate(selected, 'Asia/Seoul', 'HH:mm');
}

function submitCandidate(input, expectedMode, requestId, token) {
  const mode = requireAccess_(token);
  if (mode !== expectedMode) {
    return { status: 'changed', message: '등록 설정이 변경됐습니다. 새로고침 후 다시 시도해 주세요.' };
  }
  let checked;
  try {
    checked = validateCall_(input);
  } catch (error) {
    // 명부 설정 오류는 화면에 원인과 열 번호를 표시한다.
    if (error.name === 'SheetMappingError') {
      return { status: 'invalid', errors: { form: error.message } };
    }
    throw error;
  }
  if (checked.errors) return { status: 'invalid', errors: checked.errors };
  const { history, roster } = checked;
  if (mode === 'PREVIEW') return { status: 'preview', cells: roster, history };
  if (typeof requestId !== 'string' || !/^[a-f0-9]{32}$/.test(requestId)) {
    return { status: 'invalid', errors: { form: '등록 요청 ID가 없습니다. 새로고침 후 다시 시도해 주세요.' } };
  }
  return saveCandidate_(roster, history, requestId);
}
