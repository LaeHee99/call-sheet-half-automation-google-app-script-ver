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

function fakeSheet(rows) {
  const properties = { ALLOWED_EMAILS: 'owner@example.com', REGISTRATION_MODE: 'WRITE', SPREADSHEET_ID: 'fake' };
  const state = { properties, email: 'owner@example.com', writes: [], released: 0, locked: false, ids: [] };
  api.Session = { getActiveUser: () => ({ getEmail: () => state.email }) };
  api.PropertiesService = { getScriptProperties: () => ({ getProperty: k => properties[k] }) };
  api.LockService = { getScriptLock: () => ({
    tryLock: () => !state.locked, releaseLock: () => state.released++,
  }) };
  const sheet = { getSheetId: () => 0, getMaxColumns: () => 22, getMaxRows: () => 5 + rows.length,
    getParent: () => ({ getId: () => 'fake' }),
    getRange: () => ({ getDisplayValues: () => [state.headers || vm.runInContext('SHEET_HEADERS', api)] }) };
  api.SpreadsheetApp = { openById: () => ({ getSheetByName: () => sheet }) };
  api.Sheets = { Spreadsheets: {
    Values: { get: () => ({ values: state.ids }) },
    get: (_, opt) => {
      const [, from, to] = opt.ranges[0].match(/A(\d+):V(\d+)/);
      const rowData = rows.slice(from - 6, to - 5).map(values => ({ values }));
      return { sheets: [{ data: [{ rowData }] }] };
    },
    batchUpdate: ({requests}) => state.writes.push(requests),
  }};
  return state;
}

function template() {
  const cells = Array.from({ length: 22 }, () => ({}));
  for (const col of [2, 3, 7, 9, 13, 14]) cells[col-1].userEnteredValue = { formulaValue: '=A6' };
  for (const col of [4, 5, 6, 8, 10, 11, 14, 16, 22]) {
    cells[col-1].dataValidation = { condition: { type: 'ONE_OF_RANGE' } };
  }
  return cells;
}

test('허용 목록과 모드 재검증, 미리보기에서는 시트 접근 금지', () => {
  const state = fakeSheet([]);
  state.properties.REGISTRATION_MODE = '';
  api.SpreadsheetApp = null;
  assert.equal(api.submitCandidate(full, 'PREVIEW').cells.length, 17);
  assert.equal(api.submitCandidate(full, 'WRITE').status, 'changed');
  for (const email of ['', 'stranger@example.com']) {
    state.email = email;
    assert.throws(() => api.submitCandidate(full, 'PREVIEW'), /접근 권한/);
    assert.throws(() => api.checkSheetConnection(), /접근 권한/);
    assert.throws(() => api.getFormOptions(), /접근 권한/);
  }
});

test('중복 ID가 빈 행 뒤에 있는 경우와 잠금 경합', () => {
  const state = fakeSheet([template(), template()]);
  state.ids = [[], [1234567]];
  assert.equal(api.submitCandidate(full, 'WRITE').row, 7);
  state.locked = true;
  assert.equal(api.submitCandidate(full, 'WRITE').status, 'busy');
  assert.equal(state.released, 1);
  assert.equal(state.writes.length, 0);
});

test('수동 입력된 N열과 작성 중인 행을 건너뛰고 문자열만 저장', () => {
  const rows = [template(), template(), template()];
  rows[0][13].userEnteredValue = { stringValue: '미정' };
  rows[1][3].userEnteredValue = { stringValue: '가상' };
  const state = fakeSheet(rows);
  const response = api.submitCandidate({ ...minimum, conditions: '=1+1' }, 'WRITE');
  assert.equal(response.row, 8);
  const writes = state.writes[0].map(r => r.updateCells);
  assert.equal(writes.length, 6);
  assert.ok(writes.every(w => w.fields === 'userEnteredValue' && w.start.rowIndex === 7));
  assert.equal(writes[0].rows[0].values[0].userEnteredValue.stringValue, '01234567');
  assert.equal(writes[4].rows[0].values[0].userEnteredValue.stringValue, '=1+1');
});

test('행 확장 요청에 후보자 값은 복제하지 않고 수식과 서식, 검증만 복사', () => {
  for (const tail of [[], [[]]]) {
    const row = template();
    row[0].userEnteredValue = { stringValue: '99999999' };
    row[13].userEnteredValue = { stringValue: '미정' };
    const state = fakeSheet([row, ...tail]);
    assert.equal(api.submitCandidate(full, 'WRITE').row, 7);
    assert.equal(state.writes.length, 1);
    const ops = state.writes[0];
    if (tail.length) assert.equal(ops[0].insertDimension.range.endIndex, 26);
    else assert.equal(ops[0].appendDimension.length, 20);
    assert.equal(ops[1].copyPaste.pasteType, 'PASTE_FORMAT');
    assert.equal(ops[2].copyPaste.pasteType, 'PASTE_DATA_VALIDATION');
    const copies = Array.from(ops.filter(o=>o.copyPaste?.pasteType === 'PASTE_FORMULA'));
    assert.deepEqual(copies.map(o=>o.copyPaste.source.startColumnIndex), [1,2,6,8,12]);
    assert.ok(!JSON.stringify(ops).includes('99999999'));
  }
});

test('머리글 불일치, 손상된 양식, 잘못된 담당자, 쓰기 오류 시 잠금 해제', () => {
  const state = fakeSheet([[]]);
  state.headers = ['잘못된 이름'];
  assert.throws(() => api.submitCandidate(full, 'WRITE'), /머리글/);
  state.headers = null;
  assert.throws(() => api.submitCandidate(full, 'WRITE'), /수식/);
  assert.equal(state.released, 2);
  assert.equal(state.writes.length, 0);
  const row = template();
  const second = fakeSheet([row]);
  row[3].dataValidation.condition = { type:'ONE_OF_LIST', values:[{userEnteredValue:'다른 담당자'}] };
  assert.ok(api.submitCandidate(full, 'WRITE').errors.owner);
  assert.equal(second.writes.length, 0);
  row[3].dataValidation.condition.type='ONE_OF_RANGE';
  api.Sheets.Spreadsheets.batchUpdate = () => {throw new Error('전송 실패')};
  assert.throws(() => api.submitCandidate(full, 'WRITE'), /전송 실패/);
  assert.equal(second.released, 2);
});

test('준비된 100행이 꽉 차고 끝에 미설정 행이 있어도 확장 기준을 유지', () => {
  const rows = Array.from({length:100}, () => template());
  const state = fakeSheet([...rows, []]);
  state.ids = rows.map((_,i) => [20000000+i]);
  assert.equal(api.submitCandidate(full,'WRITE').row,106);
  assert.equal(state.writes[0][0].insertDimension.range.startIndex,105);
});
