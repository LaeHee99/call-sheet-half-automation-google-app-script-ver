/**
 * 웹 앱 URL에 접속했을 때 실행되는 진입점
 *
 * @return {GoogleAppsScript.HTML.HtmlOutput} 사용자에게 보여줄 HTML 화면
 */
function doGet() {

  // Index.html 파일을 불러와 웹 페이지로 반환한다.
  return HtmlService
    .createHtmlOutputFromFile('Index')
    .setTitle('고관여 후보자 상담 등록');
}


/**
 * 후보자 ID 검증 및 서버 통신 테스트
 *
 * @param {string} candidateId 전화번호 뒤 8자리
 * @return {Object} 검증 결과 및 응답 메시지
 */
function testCandidate(candidateId) {

  // 숫자 8자리로 구성되어 있는지 확인한다.
  // 앞자리가 0일 수 있으므로 문자열로 처리한다.
  if (typeof candidateId !== 'string' ||
      !/^[0-9]{8}$/.test(candidateId)) {

    return {
      success: false,
      message: '후보자 ID는 숫자 8자리로 입력해 주세요.'
    };
  }

  // 정상적인 후보자 ID인 경우 성공 응답을 반환한다.
  return {
    success: true,
    message: '서버 통신 및 후보자 ID 검증에 성공했습니다.',
    candidateId: candidateId
  };
}