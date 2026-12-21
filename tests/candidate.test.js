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

const baseCall = { candidateId:'01234567', owner:'가상', date:'2026-12-19', channel:'유선', contact:'연결' };
const match = { ...baseCall, ...full, outcome:'매칭 희망' };

// 운영 시트의 머리글 표기가 다를 때를 격리된 서버 환경에서 재현한다.
function withHeader(header) {
  const context = vm.createContext({});
  for (const file of fs.readdirSync('src').filter(file => file.endsWith('.gs'))) {
    let source = fs.readFileSync('src/' + file, 'utf8');
    if (file === 'SheetService.gs') {
      source = source.replace("'후보자 ID', // A", JSON.stringify(header) + ', // A');
    }
    vm.runInContext(source, context, { filename: file });
  }
  context.requireAccess_ = () => 'PREVIEW';
  return context;
}

test('명부 머리글의 공백과 줄바꿈 차이는 검증 및 열 매핑에서 동일하게 허용한다', () => {
  for (const header of ['후보자ID', '후보자  ID', '후보자\nID']) {
    const context = withHeader(header);
    const preview = context.submitCandidate(match, 'PREVIEW', null, null);
    assert.equal(preview.status, 'preview');
    assert.equal(preview.cells.length, 17);
    assert.equal(preview.cells[0].column, 1);
    assert.equal(preview.cells[0].value, '01234567');
    assert.equal(preview.cells.find(c => c.letter === 'S').label, '연락 편한 시간');
    assert.equal(preview.cells.find(c => c.letter === 'T').label, '미팅 편한 시간');
  }
});

test('실제 머리글이 다르면 대상 열과 기대 항목을 화면에 반환한다', () => {
  const context = withHeader('이름');
  const preview = context.submitCandidate(match, 'PREVIEW', null, null);
  assert.equal(preview.status, 'invalid');
  assert.match(preview.errors.form, /A열 머리글 불일치.*이름.*후보자 ID/);
  context.requireAccess_ = () => 'WRITE';
  const write = context.submitCandidate(match, 'WRITE', 'a'.repeat(32), null);
  assert.equal(write.status, 'invalid'); // 시트 저장 진입 전 중단
});

function logTemplate() {
  const row = Array.from({length:21}, () => ({}));
  for (const c of [4,16,17,18,19,20,21]) row[c-1].userEnteredValue = {formulaValue:'=A6'};
  const lists = [['가상'], ...api.callOptions_().map(f => f.choices)];
  [2,5,6,7,9,10].forEach((c,i) => {
    row[c-1].dataValidation = {condition:{type:'ONE_OF_LIST',
      values: lists[i].map(userEnteredValue => ({userEnteredValue}))}};
  });
  return row;
}

const submit = (input, mode, id = 'a'.repeat(32)) => api.submitCandidate(input, mode, id);

function fakeSheet(rows) {
  const properties = { ALLOWED_EMAILS: 'owner@example.com', REGISTRATION_MODE: 'WRITE', SPREADSHEET_ID: 'fake' };
  const state = { properties, email: 'owner@example.com', writes: [], released: 0, locked: false, ids: [] };
  state.metadata = [];
  state.reads = [];
  state.width = 22;
  api.Session = { getActiveUser: () => ({ getEmail: () => state.email }) };
  api.PropertiesService = { getScriptProperties: () => ({ getProperty: k => properties[k] }) };
  api.LockService = { getScriptLock: () => ({
    tryLock: () => !state.locked, releaseLock: () => state.released++,
  }) };
  const sheet = { getSheetId: () => 0, getMaxColumns: () => state.width, getMaxRows: () => 5 + rows.length,
    getParent: () => ({ getId: () => 'fake' }),
    getRange: () => ({ getDisplayValues: () => [state.headers || vm.runInContext('SHEET_HEADERS', api)] }) };
  state.log = [logTemplate()];
  const log = {getSheetId: () => 12, getMaxColumns: () => 31, getMaxRows: () => 5 + state.log.length,
    getRange: () => ({getDisplayValues: () => [state.logHeaders || vm.runInContext('CALL_HEADERS',api)]})};
  api.SpreadsheetApp = { openById: () => ({ getSheetByName: name => name.startsWith('1.') ? log : sheet }) };
  api.Sheets = { Spreadsheets: {
    get: (_, opt) => {
      state.reads.push(opt.ranges);
      const requestedSheets = Array.from(opt.ranges, range => {
        const history = range.startsWith("'1.");
        const tab = history ? log : sheet;
        const properties = {sheetId:tab.getSheetId(),gridProperties:{
          rowCount:tab.getMaxRows(), columnCount:tab.getMaxColumns()}};
        const block = range.match(/A(\d+):[UV](\d+)/);
        const data = history ? state.log : rows;
        const ids = history ? state.logIds || [] : state.ids;
        const rowData = block
          ? data.slice(block[1]-6,block[2]-5).map((values,index)=>{
              // 실제 Sheets 응답은 상세 범위에서도 A열의 계산 결과를 반환한다.
              const current=values[0]?.userEnteredValue;
              const id=current?.stringValue ?? current?.numberValue ?? ids[Number(block[1])-6+index]?.[0];
              const detailed=values.slice();
              if(!history && id!=null) detailed[0]={...detailed[0],effectiveValue:
                typeof id==='number'?{numberValue:id}:{stringValue:id}};
              return {values:detailed};
            })
          : ids.map(([v]) => v == null ? {} : {values:[{effectiveValue:
              typeof v === 'number' ? {numberValue:v} : {stringValue:v}}]});
        const startRow=block?Number(block[1])-1:5;
        const startColumn=block||!history?0:2;
        return {properties,data:[{startRow,startColumn,rowData}]};
      }).reverse();
      // Sheets API는 하나의 탭에서 요청한 여러 범위를 data 배열에 묶어서 반환한다.
      const sheets=[];
      for(const requested of requestedSheets){
        const found=sheets.find(s=>s.properties.sheetId===requested.properties.sheetId);
        if(found) found.data.push(...requested.data);
        else sheets.push(requested);
      }
      return {sheets,developerMetadata:state.metadata};
    },
    batchUpdate: ({requests}) => {
      state.writes.push(requests);
      for (const request of requests) {
        if (request.createDeveloperMetadata) state.metadata.push(request.createDeveloperMetadata.developerMetadata);
        if (request.deleteDeveloperMetadata) {
          const lookup = request.deleteDeveloperMetadata.dataFilter.developerMetadataLookup;
          state.metadata = state.metadata.filter(m => m.metadataId !== lookup.metadataId);
        }
      }
    },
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
  assert.equal(submit(match, 'PREVIEW').cells.length, 17);
  assert.equal(submit(match, 'WRITE').status, 'changed');
  for (const email of ['', 'stranger@example.com']) {
    state.email = email;
    assert.throws(() => submit(match, 'PREVIEW'), /접근 권한/);
    assert.throws(() => api.checkSheetConnection(), /접근 권한/);
    assert.throws(() => api.getFormOptions(), /접근 권한/);
  }
});

test('중복 ID가 빈 행 뒤에 있는 경우와 잠금 경합', () => {
  const state = fakeSheet([template(), template()]);
  state.ids = [[], [1234567]];
  assert.equal(submit(match, 'WRITE').updatedRow, 7);
  state.locked = true;
  assert.equal(submit(match, 'WRITE').status, 'busy');
  assert.equal(state.released, 1);
  assert.equal(state.writes.length, 1);
  const writes = state.writes[0].filter(r => r.updateCells).map(r => r.updateCells);
  assert.ok(writes.some(w => w.start.sheetId === 12));
  assert.ok(writes.filter(w => w.start.sheetId === 0).every(w => w.start.rowIndex === 6));
  assert.ok(writes.some(w => w.start.sheetId === 0));
});

test('수동 입력된 N열과 작성 중인 행을 건너뛰고 문자열만 저장', () => {
  const rows = [template(), template(), template()];
  rows[0][13].userEnteredValue = { stringValue: '미정' };
  rows[1][3].userEnteredValue = { stringValue: '가상' };
  const state = fakeSheet(rows);
  const response = submit({ ...baseCall, ...minimum, outcome:'매칭 희망', conditions: '=1+1' }, 'WRITE');
  assert.equal(response.row, 8);
  const writes = state.writes[0].filter(r=>r.updateCells).map(r => r.updateCells).filter(w => w.start.sheetId === 0);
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
    assert.equal(submit(match, 'WRITE').row, 7);
    assert.equal(state.writes.length, 1);
    const ops = state.writes[0].filter(r => r.updateCells?.start.sheetId !== 12);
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
  assert.throws(() => submit(match, 'WRITE'), /머리글/);
  state.headers = null;
  assert.throws(() => submit(match, 'WRITE'), /수식/);
  assert.equal(state.released, 1); // 머리글 오류는 잠금 전에 중단
  assert.equal(state.writes.length, 0);
  const row = template();
  const second = fakeSheet([row]);
  row[3].dataValidation.condition = { type:'ONE_OF_LIST', values:[{userEnteredValue:'다른 담당자'}] };
  assert.ok(submit(match, 'WRITE').errors.owner);
  assert.equal(second.writes.length, 0);
  row[3].dataValidation.condition.type='ONE_OF_RANGE';
  api.Sheets.Spreadsheets.batchUpdate = () => {throw new Error('전송 실패')};
  assert.throws(() => submit(match, 'WRITE'), /전송 실패/);
  assert.equal(second.released, 2);
});

test('준비된 100행이 꽉 차고 끝에 미설정 행이 있어도 확장 기준을 유지', () => {
  const rows = Array.from({length:100}, () => template());
  const state = fakeSheet([...rows, []]);
  state.ids = rows.map((_,i) => [20000000+i]);
  assert.equal(submit(match,'WRITE').row,106);
  assert.equal(state.writes[0].find(r=>r.insertDimension).insertDimension.range.startIndex,105);
});

test('부재, 재컨택, 거절과 기타 결과별 기록 열 검증', () => {
  for (const [outcome,contact,memo,extra] of [
    ['재컨택','부재','14:35 부재, 문자 남김',{}],
    ['재컨택','연락','15:20 통화, 재연락 요청 시간 : 내일 3시',{}],
    ['거절','연결','시간 부족',{scope:'활동 전체 거절',reason:'TM 시간 부족'}],
    ['보류','연결','검토',{}], ['확인 미완료','무응답','',{}]
  ]) {
    const state = fakeSheet([]);
    const call = {...baseCall, outcome, contact, memo, ...extra, channel:'카톡'};
    assert.equal(submit(call,'WRITE').callRow,6);
    const cells = Object.fromEntries(state.writes[0].filter(r=>r.updateCells).map(({updateCells:w}) =>
      [String.fromCharCode(65+w.start.columnIndex),w.rows[0].values[0].userEnteredValue.stringValue]));
    assert.deepEqual(cells,{A:call.date,B:'가상',C:'01234567',E:'카톡',F:contact,G:outcome,
      ...(memo ? {H:memo} : {}), ...(extra.scope ? {I:extra.scope,J:extra.reason} : {})});
  }
});

test('두 탭을 단일 요청으로 기록하고 H열의 열 가지 항목을 서버에서 계산', () => {
  const state = fakeSheet([template()]);
  submit(match,'WRITE');
  assert.equal(state.writes.length,1);
  const ops = state.writes[0].filter(o=>o.updateCells).map(o=>o.updateCells);
  assert.ok(ops.some(o=>o.start.sheetId===0));
  const h = ops.find(o=>o.start.sheetId===12 && o.start.columnIndex===7).rows[0].values[0].userEnteredValue.stringValue;
  assert.equal(h.split('\n').length,10);
  assert.match(h,/GA 매칭 : 바로 가능/);
  assert.match(h,/특이사항 : 본업 병행/);
});

test('거절 필수값, 허용 범위, 날짜 및 요청 시각 누락 검증', () => {
  const state = fakeSheet([]);
  for (const diff of [{outcome:'거절'}, {date:'2026-02-29'}, {channel:'이메일'},
    {scope:'특정 GA만 거절'}, {outcome:'재컨택',contact:'연락',memo:'13:12 통화, 재연락 요청 시간 : '}]) {
    assert.equal(submit({...baseCall,outcome:'보류',...diff},'WRITE').status,'invalid');
  }
  assert.equal(state.writes.length,0);
});

test('콜기록은 동일 ID 재등록 가능, K열이 있는 행 보존, 확장 시 수식만 복사', () => {
  const state = fakeSheet([]);
  state.logIds = [['01234567']];
  state.log[0][2].userEnteredValue = {stringValue:'01234567'};
  state.log.push(logTemplate());
  state.log[1][10].userEnteredValue = {stringValue:'가상'};
  const res = submit({...baseCall,outcome:'보류'},'WRITE');
  assert.equal(res.callRow,8);
  const ops = state.writes[0];
  assert.equal(ops[0].appendDimension.length,20);
  assert.deepEqual(Array.from(ops.filter(o=>o.copyPaste?.pasteType==='PASTE_FORMULA'),
    o=>o.copyPaste.source.startColumnIndex),[3,15,16,17,18,19,20]);
});

test('한국 서버 시각 조회에도 계정 제한 적용', () => {
  const state = fakeSheet([]);
  api.Utilities = {formatDate: (_,tz,fmt) => tz + ' ' + fmt};
  assert.equal(api.getCallTime(),'Asia/Seoul HH:mm');
  state.email='';
  assert.throws(()=>api.getCallTime(),/접근 권한/);
});

test('화면의 H열 미리보기와 서버 저장용 메모 형식 일치', () => {
  const client = vm.createContext({});
  const html = fs.readFileSync('src/CallRecord.html', 'utf8');
  vm.runInContext(html.slice(html.indexOf('>') + 1, html.lastIndexOf('</script>')), client);
  for (const data of [minimum, full, {...full, conditions:'원격\n저녁'}]) {
    assert.equal(client.buildCallRecord(data), api.buildCallRecord_(data));
  }
});

test('콜기록 머리글이 다르거나 양식이 손상되면 두 탭 모두 쓰지 않는다', () => {
  const state = fakeSheet([template()]);
  state.logHeaders = ['변경'];
  assert.throws(()=>submit(match,'WRITE'),/머리글/);
  state.logHeaders = null;
  state.log[0][3] = {};
  assert.throws(()=>submit(match,'WRITE'),/수식/);
  assert.equal(state.writes.length,0);
  assert.equal(state.released,1);
});

test('응답만 유실된 경우 같은 요청은 한 번만 저장하고 새 통화는 허용', () => {
  const state = fakeSheet([template()]);
  const original = api.Sheets.Spreadsheets.batchUpdate;
  api.Sheets.Spreadsheets.batchUpdate = req => { original(req); throw Error('응답 유실'); };
  assert.throws(() => submit(match, 'WRITE'), /응답 유실/);
  api.Sheets.Spreadsheets.batchUpdate = original;
  const retry = submit(match, 'WRITE');
  assert.equal(retry.replayed, true);
  assert.equal(retry.callRow, 6);
  assert.equal(retry.row, 6);
  assert.equal(state.writes.length, 1);
  assert.ok(!state.metadata[0].metadataValue.includes(match.candidateId));
  state.logIds = [[match.candidateId]];
  state.log.push(logTemplate());
  state.ids = [[match.candidateId]];
  const next = submit(match, 'WRITE', 'b'.repeat(32));
  assert.equal(next.callRow, 7);
  assert.equal(next.updatedRow, 6);
  assert.equal(state.writes.length, 2);
  assert.equal(api.submitCandidate(match, 'WRITE').status, 'invalid');
});

test('최근 100건만 유지하고 다른 메타데이터는 보존', () => {
  const state = fakeSheet([]);
  state.metadata.push({metadataKey:'other',metadataId:1});
  for (let i=0; i<102; i++) {
    submit({...baseCall,outcome:'보류'}, 'WRITE', i.toString(16).padStart(32,'0'));
  }
  assert.equal(state.metadata.length, 101);
  assert.equal(state.metadata[0].metadataKey, 'other');
  assert.equal(submit({...baseCall,outcome:'보류'},'WRITE','65'.padStart(32,'0')).replayed, true);
});

for (const width of [22,26,27]) {
  for (const logFull of [true,false]) for (const rosterFull of [true,false]) {
    test('850행과 85행 독립 처리 · 명부 ' + width + '열 · 확장 ' + logFull + '/' + rosterFull, () => {
      const rows = Array.from({length:rosterFull ? 80 : 81}, template);
      const state = fakeSheet(rows);
      state.width = width;
      state.log = Array.from({length:logFull ? 845 : 846}, logTemplate);
      state.logIds = state.log.slice(0,845).map((r,i) => {
        r[2].userEnteredValue={stringValue:String(30000000+i)};
        return [30000000+i];
      });
      state.ids = rows.slice(0,80).map((r,i) => {
        r[0].userEnteredValue={stringValue:String(40000000+i)};
        return [40000000+i];
      });
      const result = submit(match,'WRITE');
      assert.equal(result.callRow,851);
      assert.equal(result.row,86);
      assert.equal(state.writes.length,1);
      const ops = state.writes[0];
      assert.deepEqual(Array.from(ops.filter(op=>op.appendDimension), op=>op.appendDimension.sheetId),
        [...(logFull ? [12] : []), ...(rosterFull ? [0] : [])]);
      for (const op of ops) {
        if (op.updateCells) {
          const p = op.updateCells.start;
          assert.equal(p.rowIndex, p.sheetId===12 ? 850 : 85);
          assert.ok(p.columnIndex < (p.sheetId===12 ? 21 : 22));
        }
        if (op.copyPaste) {
          const {source, destination} = op.copyPaste;
          assert.equal(source.sheetId,destination.sheetId);
          assert.equal(source.startRowIndex,source.sheetId===12 ? 849 : 84);
          assert.equal(destination.startRowIndex,source.startRowIndex+1);
          assert.equal(destination.endRowIndex-destination.startRowIndex,20);
          assert.ok(destination.endColumnIndex <= (source.sheetId===12 ? 21 : 22));
        }
      }
    });
  }
}

test('추가 열이 있고 마지막에 양식 없는 행이 있어도 그 위치를 옮기지 않는다', () => {
  const row = template();
  row[0].userEnteredValue = {stringValue:'98765432'};
  const state = fakeSheet([row,[],[]]);
  state.width = 27;
  assert.equal(submit(match,'WRITE').row,9);
  const ops = state.writes[0];
  assert.ok(!ops.some(o=>o.insertDimension));
  const copy = ops.find(o=>o.copyPaste).copyPaste;
  assert.equal(copy.source.startRowIndex,5);
  assert.equal(copy.destination.startRowIndex,8);
  assert.equal(copy.destination.endColumnIndex,22);
});

test('두 탭의 조회와 저장 직전 검증을 묶고 재전송은 이력만 확인한다', () => {
  const state = fakeSheet(Array.from({length:20}, template));
  assert.equal(submit(match,'WRITE').row,6);
  assert.equal(state.reads.length,3);
  assert.equal(state.reads[0].length,2);
  assert.match(state.reads[1][1],/A6:V15$/);
  assert.equal(submit(match,'WRITE').replayed,true);
  assert.equal(state.reads.length,4);
  assert.equal(state.writes.length,1);
});

test('첫 구간에 빈 양식이 없으면 해당 탭만 추가 조회한다', () => {
  const rows = Array.from({length:11}, template);
  for (const row of rows.slice(0,10)) row[3].userEnteredValue = {stringValue:'수기'};
  const state = fakeSheet(rows);
  assert.equal(submit(match,'WRITE').row,16);
  assert.equal(state.reads[2].length,1);
  assert.match(state.reads[2][0],/A16:V16$/);
});

test('활동 시작 시점으로 명부 N열과 콜기록 참여의사 및 GA 매칭을 함께 생성한다', () => {
  for (const start of ['바로','1개월 안','3개월 안','미정','']) {
    const checked=api.validateCall_({...match,start});
    assert.equal(checked.errors,undefined);
    const memo=checked.history.find(c=>c.letter==='H').value;
    const expected=start||'확인 필요';
    assert.ok(memo.includes('- 참여의사 : '+expected+'\n'));
    assert.ok(memo.includes('- GA 매칭 : '+(start==='바로'?'바로 가능':expected)+'\n'));
    assert.equal(checked.roster.find(c=>c.letter==='N')?.value,start||undefined);
  }
  assert.ok(api.validateCall_({...match,matching:'시험 후'}).errors.form);
});

test('재상담은 새 콜기록과 기존 명부를 한 번에 저장하고 기본 상태를 초기화한다', () => {
  const row=template();
  for(const [column,value] of [[1,'01234567'],[4,'기존 담당자'],[5,'면담 예정'],[6,'면담 일정 확인'],
    [8,'본업 없음'],[12,'기존 자격증'],[14,'3개월 안'],[17,'기존 조건'],[18,'기존 메모'],[22,'N']]) {
    row[column-1].userEnteredValue={stringValue:value};
  }
  row[10].dataValidation={condition:{type:'ONE_OF_LIST',values:[{userEnteredValue:'무경력'}]}};
  row[10].userEnteredValue={stringValue:'무경력'};
  const state=fakeSheet([template(),row]);
  state.ids=[[],[1234567]];
  state.logIds=[['01234567']];
  state.log.push(logTemplate());
  const input={...baseCall,outcome:'매칭 희망',consent:'Y',conditions:'변경된 조건',start:'바로'};
  const response=submit(input,'WRITE');
  assert.equal(response.callRow,7);
  assert.equal(response.updatedRow,7);
  assert.equal(response.row,undefined);
  assert.equal(state.writes.length,1);
  const ops=state.writes[0].filter(r=>r.updateCells).map(r=>r.updateCells);
  const roster=ops.filter(w=>w.start.sheetId===0);
  assert.ok(roster.every(w=>w.start.rowIndex===6 && w.fields==='userEnteredValue'));
  const changes=Object.fromEntries(roster.map(w=>[
    String.fromCharCode(65+w.start.columnIndex),w.rows[0].values[0].userEnteredValue?.stringValue??null
  ]));
  assert.deepEqual(changes,{D:'가상',E:'매칭 대기',F:'GA 탐색',H:null,K:null,L:null,N:'바로',
    Q:'변경된 조건',R:null,V:'Y'});
  assert.ok(ops.some(w=>w.start.sheetId===12&&w.start.rowIndex===6&&w.start.columnIndex===7));
  assert.equal(state.writes[0].some(r=>r.appendDimension||r.insertDimension),false);
  const replay=submit(input,'WRITE');
  assert.equal(replay.replayed,true);
  assert.equal(replay.updatedRow,7);
  assert.equal(state.writes.length,1);
});

test('기존 명부의 N열 수식은 활동 시작 시점을 선택하지 않으면 보존한다', () => {
  const row=template();
  row[0].userEnteredValue={stringValue:'01234567'};
  row[16].userEnteredValue={stringValue:'기존 조건'};
  const state=fakeSheet([row]);
  state.ids=[['01234567']];
  const response=submit({...baseCall,outcome:'매칭 희망',consent:'N'},'WRITE');
  assert.equal(response.updatedRow,6);
  const ops=state.writes[0].filter(r=>r.updateCells && r.updateCells.start.sheetId===0).map(r=>r.updateCells);
  assert.equal(ops.some(w=>w.start.columnIndex===13),false);
  assert.equal(ops.find(w=>w.start.columnIndex===16).rows[0].values[0].userEnteredValue,undefined);
});

test('명부에서 동일 ID가 여러 행에 있거나 기존 행 드롭다운이 다르면 두 탭 모두 저장하지 않는다', () => {
  const duplicate=fakeSheet([template(),template()]);
  duplicate.ids=[['01234567'],[1234567]];
  const conflict=submit(match,'WRITE');
  assert.equal(conflict.status,'invalid');
  assert.match(conflict.errors.form,/여러 행/);
  assert.equal(duplicate.writes.length,0);
  const row=template();
  row[4].dataValidation={condition:{type:'ONE_OF_LIST',values:[{userEnteredValue:'면담 예정'}]}};
  const invalid=fakeSheet([row]);
  invalid.ids=[['01234567']];
  assert.equal(submit(match,'WRITE').status,'invalid');
  assert.equal(invalid.writes.length,0);
});

test('ID 목록과 상세 행의 후보자가 다르면 다른 후보자에 덮어쓰지 않는다', () => {
  const row=template();
  row[0].userEnteredValue={stringValue:'99999999'};
  const state=fakeSheet([row]);
  state.ids=[['01234567']];
  const result=submit(match,'WRITE');
  assert.equal(result.status,'invalid');
  assert.match(result.errors.form,/후보자 행 위치/);
  assert.equal(state.writes.length,0);
  assert.equal(state.released,1);
});

test('저장 직전 명부에서 후보자가 이동하면 새 행을 다시 탐색해 정확한 행을 갱신한다', () => {
  const a=template(), b=template();
  a[0].userEnteredValue={stringValue:'01234567'};
  b[0].userEnteredValue={stringValue:'99999999'};
  const rows=[a,b], state=fakeSheet(rows);
  state.ids=[['01234567'],['99999999']];
  const get=api.Sheets.Spreadsheets.get;
  let moved=false;
  api.Sheets.Spreadsheets.get=(_,opt)=>{
    // 첫 번째 상세 조회 이후 저장 직전 전체 A열 확인 때 행을 직접 정렬한 상황.
    if(!moved && opt.fields.includes('startRow') && opt.ranges.some(r=>r.endsWith('A6:A'))){
      moved=true;
      rows.reverse();
      state.ids.reverse();
    }
    return get(_,opt);
  };
  const result=submit(match,'WRITE');
  assert.ok(moved);
  assert.equal(result.updatedRow,7);
  assert.equal(result.callRow,6);
  assert.equal(state.writes.length,1);
  assert.equal(state.released,1);
  assert.ok(state.writes[0].filter(r=>r.updateCells?.start.sheetId===0)
    .every(r=>r.updateCells.start.rowIndex===6));
});

test('저장 직전 후보자 ID가 중복되거나 사라지면 명부와 콜기록 모두 저장하지 않는다', () => {
  for(const changed of [[['01234567'],['01234567']],[['99999999'],[]]]){
    const a=template(),b=template();
    a[0].userEnteredValue={stringValue:'01234567'};
    const state=fakeSheet([a,b]);
    state.ids=[['01234567'],[]];
    const get=api.Sheets.Spreadsheets.get;
    api.Sheets.Spreadsheets.get=(_,opt)=>{
      if(opt.fields.includes('startRow') && opt.ranges.some(r=>r.endsWith('A6:A'))) state.ids=changed;
      return get(_,opt);
    };
    assert.equal(submit(match,'WRITE').status,'invalid');
    assert.equal(state.writes.length,0);
  }
});

test('저장 직전 콜기록 대상 행이 채워졌으면 다음 빈 행으로 다시 계획한다', () => {
  const state=fakeSheet([template()]);
  state.ids=[['01234567']];
  state.log.push(logTemplate());
  const get=api.Sheets.Spreadsheets.get;
  let changed=false;
  api.Sheets.Spreadsheets.get=(_,opt)=>{
    if(!changed && opt.fields.includes('startRow')){
      changed=true;
      state.log[0][2].userEnteredValue={stringValue:'99999999'};
      state.logIds=[['99999999']];
    }
    return get(_,opt);
  };
  const result=submit(match,'WRITE');
  assert.equal(result.callRow,7);
  assert.equal(result.updatedRow,6);
  assert.equal(state.writes.length,1);
  const logWrites=state.writes[0].filter(r=>r.updateCells?.start.sheetId===12);
  assert.ok(logWrites.every(r=>r.updateCells.start.rowIndex===6));
  assert.equal(state.log[0][2].userEnteredValue.stringValue,'99999999');
  assert.equal(state.released,1);
});

test('콜기록 C열이 비어 있어도 K열 수기 입력이 생기면 기존 행을 건너뛴다', () => {
  const state=fakeSheet([]);
  state.log.push(logTemplate());
  const get=api.Sheets.Spreadsheets.get;
  let changed=false;
  api.Sheets.Spreadsheets.get=(_,opt)=>{
    if(!changed && opt.fields.includes('startRow')){
      changed=true;
      state.log[0][10].userEnteredValue={stringValue:'수기 업무 메모'};
    }
    return get(_,opt);
  };
  const result=submit({...baseCall,outcome:'보류'},'WRITE');
  assert.equal(result.callRow,7);
  assert.ok(state.writes[0].filter(r=>r.updateCells).every(r=>r.updateCells.start.rowIndex===6));
});

test('콜기록 확장 직전 다른 직원이 새 빈 양식 행을 추가하면 기존 새 행을 사용한다', () => {
  const state=fakeSheet([]);
  state.logIds=[['99999999']];
  state.log[0][2].userEnteredValue={stringValue:'99999999'};
  const get=api.Sheets.Spreadsheets.get;
  let changed=false;
  api.Sheets.Spreadsheets.get=(_,opt)=>{
    if(!changed && opt.fields.includes('startRow')){
      changed=true;
      state.log.push(logTemplate());
    }
    return get(_,opt);
  };
  const result=submit({...baseCall,outcome:'보류'},'WRITE');
  assert.equal(result.callRow,7);
  assert.equal(state.writes.length,1);
  assert.equal(state.writes[0].some(r=>r.appendDimension||r.insertDimension),false);
});

test('콜기록 대상 행이 반복해 채워지면 두 탭 모두 저장하지 않고 오류로 종료한다', () => {
  const state=fakeSheet([template()]);
  state.log.push(logTemplate(),logTemplate());
  const get=api.Sheets.Spreadsheets.get;
  let changed=0;
  api.Sheets.Spreadsheets.get=(_,opt)=>{
    if(opt.fields.includes('startRow')){
      const index=changed++;
      const id=String(99999990+index);
      state.log[index][2].userEnteredValue={stringValue:id};
      state.logIds=(state.logIds||[]).concat([[id]]);
    }
    return get(_,opt);
  };
  const result=submit(match,'WRITE');
  assert.equal(changed,2);
  assert.equal(result.status,'invalid');
  assert.match(result.errors.form,/콜기록 또는 명부/);
  assert.equal(state.writes.length,0);
  assert.equal(state.released,1);
});
