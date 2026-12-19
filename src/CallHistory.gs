const CALL_TAB = '1. 후보자콜기록';
const CALL_HEADERS = [
  '연락 일시', '담당자', '후보자 ID', '이름', '수단', '연락 결과', '상담 결과', '메모',
  '거절 범위', '사유 코드', '주담당자', '대체자', '다음 행동', '다음 연락일', '재연락 동의',
  '주 시작일(자동)', '콜일(자동)', '최신 콜(자동)', '처리 구분(자동)', '경과일(자동)', '기한 초과(자동)'
];
const CALL_FORMULAS = [4, 16, 17, 18, 19, 20, 21];

function callOptions_() {
  const choice = (key, label, choices) => ({ key, label, choices, type: 'choice', required: true });
  return [
    choice('channel', '수단', ['유선', '카톡', '문자']),
    choice('contact', '연락 결과', ['무응답', '부재', '연결', '연락']),
    choice('outcome', '상담 결과', ['매칭 희망', '재컨택', '보류', '거절', '확인 미완료']),
    choice('scope', '거절 범위', ['활동 전체 거절', '특정 GA만 거절', '신청 사실 부인']),
    choice('reason', '사유 코드', ['AD 광고 오해', 'EX 시험 부담', 'IN 수입 불안', 'TM 시간 부족',
      'AC 지인 영업', 'AG 기존 설계사', 'OT 기타', 'UN 미확인'])
  ];
}

// 결과에 해당하는 입력만 허용한다. 특히 거절 정보가 다른 통화에 섞이지 않게 한다.
function validateCall_(input) {
  const rejected = input?.outcome === '거절';
  const matched = input?.outcome === '매칭 희망';
  const fields = callOptions_().slice(0, rejected ? 5 : 3);
  fields.push({ key: 'date', label: '연락 일시', type: 'text', required: true },
    { key: 'candidateId', label: '후보자 ID', type: 'text', required: true, maxLength: 8 });
  if (matched) {
    fields.push(...getCandidateOptions_(),
      { key: 'conditions', label: '희망 조건', maxLength: 100 },
      { key: 'matching', label: 'GA 매칭 세부 시점', type: 'text', maxLength: 160 });
  } else {
    fields.push(getCandidateOptions_().find(f => f.key === 'owner'),
      { key: 'memo', label: '메모', required: rejected || input?.outcome === '재컨택', maxLength: 2000 });
  }
  const checked = validateFields_(input, fields);
  if (checked.errors) return checked;
  const v = checked.values;
  if ((matched || rejected) && v.contact !== '연결') {
    return { errors: { contact: '매칭 희망과 거절은 연락 결과를 연결로 선택해 주세요.' } };
  }
  if (v.outcome === '재컨택' && !['부재', '연락'].includes(v.contact)) {
    return { errors: { contact: '재컨택은 연락 결과를 부재 또는 연락으로 선택해 주세요.' } };
  }
  const date = new Date(v.date + 'T00:00:00Z');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v.date) || !Number.isFinite(date.getTime()) ||
      date.toISOString().slice(0, 10) !== v.date) {
    return { errors: { date: '유효한 연락 날짜를 선택해 주세요.' } };
  }
  if (v.outcome === '재컨택' && v.contact !== '부재' && /재연락 요청 시간\s*[:：]?\s*$/.test(v.memo)) {
    return { errors: { memo: '요청받은 재연락 시간을 적어 주세요.' } };
  }
  const memo = matched ? buildCallRecord_(v, v.matching) : v.memo;
  const row = [v.date, v.owner, v.candidateId, null, v.channel, v.contact, v.outcome, memo, v.scope, v.reason];
  const history = row.map((value, i) => ({
    value, column: i + 1, label: CALL_HEADERS[i], letter: String.fromCharCode(65 + i)
  })).filter(cell => cell.value);
  return { history, roster: matched ? mapCandidateCells_(v) : [] };
}

/**
 * 상담 입력값을 통화 기록 형식으로 변환한다.
 *
 * @param {Object} data 상담 입력 데이터
 * @param {string} matching GA 매칭 세부 시점
 * @return {string} 완성된 통화 기록
 */
function buildCallRecord_(data, matching) {

  // 활동 시작 시점
  const start = data.start;

  // 통화 기록 항목 및 입력값 매핑
  const rows = [

    ['기대 수익', data.earnings],

    ['근무가능', data.hours],

    ['참여의사', start],

    ['자격증 유무', data.license],

    ['조건', data.conditions],

    [
      'GA 매칭',
      matching || (start === '바로' ? '바로 가능' : start)
    ],

    ['통화 가능 시간대', data.phone],

    ['미팅 가능 시간대', data.meeting],

    ['이동 가능 범위', data.area],

    ['특이사항', data.considerations]

  ];


  // 각 항목을 통화 기록 문자열로 변환한다.
  return rows.map(([label, value]) => {

    // 여러 줄을 입력해도 항목당 한 줄로 표시
    const text = (value ?? '')
      .trim()
      .replace(/\s*\n\s*/g, ' / ');

    // 미입력 항목 기본값 설정
    const fallback =
      label === '특이사항' ? '' : '확인 필요';

    return `- ${label} : ${text || fallback}`;

  }).join('\n');
}
