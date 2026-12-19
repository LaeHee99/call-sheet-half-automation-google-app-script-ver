/**
 * 상담 입력 항목 및 선택지 정보를 반환한다.
 *
 * column은 구글 시트의 실제 열 번호를 의미한다.
 * A열 = 1, B열 = 2, C열 = 3 ...
 *
 * @return {Array<Object>} 상담 항목 목록
 */
function getCandidateOptions_() {

  return [

    // D열 - 콜 담당자
    {
      key: 'owner',
      label: '담당자',
      column: 4,
      type: 'text',
      required: true,
      maxLength: 50
    },

    // P열 - 희망 월수입
    {
      key: 'earnings',
      label: '희망 월수입',
      column: 16,
      type: 'choice',
      required: false,
      choices: [
        '50만원 미만',
        '50-100만원',
        '100-200만원',
        '200-300만원',
        '300만원 이상',
        '200만원 미만',
        '200-400만원',
        '400-700만원',
        '700-1000만원',
        '1000만원 이상',
        '미정',
        '미확인'
      ]
    },

    // O열 - 활동 가능 시간
    {
      key: 'hours',
      label: '활동 가능 시간',
      column: 15,
      type: 'text',
      required: false,
      maxLength: 40
    },

    // H열 - 본업 여부
    {
      key: 'employment',
      label: '본업 여부',
      column: 8,
      type: 'choice',
      required: false,
      choices: [
        '본업 있음',
        '본업 없음',
        '미확인'
      ]
    },

    // N열 - 활동 시작 시점
    {
      key: 'start',
      label: '활동 시작 시점',
      column: 14,
      type: 'choice',
      required: false,
      choices: [
        '바로',
        '1개월 안',
        '3개월 안',
        '미정'
      ]
    },

    // K열 - 보험 경력
    {
      key: 'experience',
      label: '보험 경력',
      column: 11,
      type: 'choice',
      required: false,
      choices: [
        '무경력',
        '1년 미만',
        '1~3년',
        '3년 이상'
      ]
    },

    // L열 - 자격증
    {
      key: 'license',
      label: '자격증',
      column: 12,
      type: 'text',
      required: false,
      maxLength: 40
    },

    // J열 - 현직 설계사 여부
    {
      key: 'currentAgent',
      label: '현직 설계사 여부',
      column: 10,
      type: 'choice',
      required: false,
      choices: [
        '예',
        '아니오',
        '미확인',
        '해촉 예정'
      ]
    },

    // R열 - 고려 사항
    {
      key: 'considerations',
      label: '고려 사항',
      column: 18,
      type: 'textarea',
      required: false,
      maxLength: 100
    },

    // U열 - 이동 가능 지역
    {
      key: 'area',
      label: '이동 가능 지역',
      column: 21,
      type: 'text',
      required: false,
      maxLength: 40
    },

    // T열 - 미팅 가능 시간
    {
      key: 'meeting',
      label: '미팅 가능 시간',
      column: 20,
      type: 'text',
      required: false,
      maxLength: 40
    },

    // S열 - 연락 가능 시간
    {
      key: 'phone',
      label: '연락 가능 시간',
      column: 19,
      type: 'text',
      required: false,
      maxLength: 40
    },

    // V열 - 정보 전달 동의
    {
      key: 'consent',
      label: '정보 전달 동의',
      column: 22,
      type: 'choice',
      required: true,
      choices: [
        'Y',
        'N'
      ]
    }

  ];
}