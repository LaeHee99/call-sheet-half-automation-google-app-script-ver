const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

// Google 계정, 인증 파일, 실제 후보자 데이터 없이 서버 함수를 실행한다.
const api = vm.createContext({});
for (const file of fs.readdirSync('src').filter(file => file.endsWith('.gs'))) {
  vm.runInContext(fs.readFileSync('src/' + file, 'utf8'), api, { filename: file });
}
const minimum = { candidateId: '01234567', owner: ' 가상 ', consent: 'N' };
const full = { ...minimum, hours: '평일 저녁', earnings: '100-200만원', employment: '본업 있음',
  start: '바로', experience: '무경력', currentAgent: '아니오', license: '준비 중',
  area: '인천', meeting: '저녁', phone: '낮', conditions: '재택', considerations: '본업 병행' };

function cells(input) {
  const validated = api.validateCandidate_(input);
  assert.equal(validated.errors, undefined);
  return Object.fromEntries(api.mapCandidateCells_(validated.values).map(c => [c.letter, c.value]));
}

test('필수값만 입력하면 5셀만 작성하고 N 수식도 유지', () => {
  assert.deepEqual(cells(minimum), { A: '01234567', D: '가상', E: '매칭 대기', F: 'GA 탐색', V: 'N' });
});

test('A~V 전체에서 지정된 17셀만 매핑', () => {
  assert.deepEqual(cells(full), { A: '01234567', D: '가상', E: '매칭 대기', F: 'GA 탐색',
    H: '본업 있음', J: '아니오', K: '무경력', L: '준비 중', N: '바로', O: '평일 저녁',
    P: '100-200만원', Q: '재택', R: '본업 병행', S: '낮', T: '저녁', U: '인천', V: 'N' });
});

for (const [key, value] of Object.entries({
  candidateId: '1234abcd', owner: '  ', consent: '미확인', start: '내일', phone: 'a'.repeat(41),
  conditions: '가'.repeat(101), considerations: '나'.repeat(101), currentAgent: ['예'],
})) {
  test('잘못된 값 거절 ' + key, () => {
    assert.ok(api.validateCandidate_({ ...minimum, [key]: value }).errors[key]);
  });
}
test('필수값 누락, 숫자 ID, 잘못된 형식 및 추가 열 거절', () => {
  assert.equal(Object.keys(api.validateCandidate_({}).errors).length, 3);
  assert.ok(api.validateCandidate_({ ...minimum, candidateId: 12345678 }).errors.candidateId);
  for (const input of [null, [], { ...minimum, column: 2 }, { ...minimum, matching: '바로' }]) {
    assert.ok(api.validateCandidate_(input).errors.form);
  }
});
test('글자 수 경계와 여러 줄 입력', () => {
  const c = cells({ ...minimum, conditions: '가'.repeat(100), hours: '나'.repeat(40),
    considerations: '첫째\n둘째', consent: 'Y' });
  assert.equal(c.Q.length, 100);
  assert.equal(c.O.length, 40);
  assert.equal(c.R, '첫째\n둘째');
  assert.equal(c.V, 'Y');
});
