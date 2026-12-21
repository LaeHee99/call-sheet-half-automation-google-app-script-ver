const test = require('node:test');
const assert = require('node:assert/strict');
const { JSDOM } = require('jsdom');
const fs = require('node:fs');
const vm = require('node:vm');

const read = name => fs.readFileSync('src/' + name, 'utf8');
const server = vm.createContext({});
for (const file of fs.readdirSync('src').filter(f => f.endsWith('.gs'))) {
  vm.runInContext(read(file), server);
}
const html = read('Index.html').replace(/<\?!= include_\('(\w+)'\); \?>/g, (_, name) => read(name + '.html'));

// 실제 구글 계정 없이 브라우저와 서버 사이의 지연 및 실패를 재현한다.
function page(t, previous = {}) {
  let elapsed = 0;
  const times = [], sent = [];
  const runner = {
    withSuccessHandler(ok) { this.ok = ok; return this; },
    withFailureHandler(fail) { this.fail = fail; return this; },
    getFormOptions() {
      this.ok({mode:'WRITE', serverTime:Date.parse('2026-12-20T14:59:59Z'), fields:server.getCandidateOptions_(),
        callFields:server.callOptions_()});
    },
    getCallTime() { times.push({ok:this.ok, fail:this.fail}); },
    submitCandidate(input, mode, id) { sent.push({input,mode,id,ok:this.ok,fail:this.fail}); }
  };
  const {window:w} = new JSDOM(html, {url:'https://example.org',runScripts:'dangerously',
    beforeParse(window) {
      window.google = {script:{run:runner}};
      window.Date.now = () => 1000 + elapsed;
      for (const [name,value] of Object.entries(previous)) window.sessionStorage.setItem('callSheet.'+name,value);
    }});
  t.after(() => w.close());
  const el = id => w.document.getElementById(id);
  const choose = (name,value) => w.document.querySelector('input[name="'+name+'"][value="'+value+'"]').click();
  const type = (id,value) => {
    el(id).value = value;
    el(id).dispatchEvent(new w.Event('input',{bubbles:true}));
  };
  type('candidate-id','01234567');
  type('owner','가상');
  choose('channel','유선');
  return {el,choose,type,times,sent, nextDay() {
    elapsed += 1000;
    w.dispatchEvent(new w.Event('focus'));
  }};
}

test('등록 잠금, 응답 유실 시 동일 ID 재시도, 새 후보자 정보 초기화', async t => {
  const {el,choose,type,sent} = page(t);
  type('date','2026-12-18');
  choose('outcome','매칭 희망');
  type('conditions','첫 후보자만');
  choose('consent','Y');
  el('submit').click();
  assert.ok(el('candidate-id').matches(':disabled'));
  assert.ok(el('owner').matches(':disabled'));
  el('submit').click();
  assert.equal(sent.length,1);
  sent[0].fail();
  assert.equal(el('discard').hidden,false);
  el('submit').click();
  assert.match(sent[0].id,/^[a-f0-9]{32}$/);
  assert.equal(sent[0].id,sent[1].id);
  assert.deepEqual(sent[0].input,sent[1].input);
  sent[1].ok({status:'created',replayed:true,callRow:851,row:86});
  await Promise.resolve();
  assert.equal(el('owner').value,'가상');
  assert.equal(el('date').value,'2026-12-18');
  assert.equal(el('conditions').value,'');
  assert.equal(el('candidate-id').value,'');
  assert.equal(el('registration').elements.namedItem('consent').value,'');
  type('candidate-id','01234567');
  choose('channel','유선');
  choose('contact','연결');
  choose('outcome','보류');
  el('submit').click();
  assert.notEqual(sent[2].id,sent[0].id);
  assert.equal(sent[2].input.consent,undefined);
});

test('수기 변경된 메모와 문자 체크는 해당 결과에서만 보존', t => {
  const {el,choose,type,times} = page(t);
  choose('outcome','재컨택');
  times.shift().ok('12:01');
  type('memo','12:05 통화, 재연락 요청 시간 : 내일 오전');
  choose('contact','부재');
  times.shift().ok('12:07');
  el('sms').click();
  assert.equal(el('memo').value,'12:07 부재, 문자 남김');
  choose('outcome','보류');
  assert.equal(el('memo').value,'');
  choose('outcome','거절');
  type('memo','거절 사유');
  choose('outcome','재컨택');
  assert.equal(el('memo').value,'12:05 통화, 재연락 요청 시간 : 내일 오전');
  choose('contact','부재');
  assert.equal(el('memo').value,'12:07 부재, 문자 남김');
  assert.equal(el('sms').checked,true);
});

test('수단 변경 시 시간과 직접 쓴 요청 내용을 유지하고 늦은 응답 무시', t => {
  const {el,choose,type,times} = page(t);
  choose('contact','부재');
  choose('contact','연락');
  choose('channel','카톡');
  type('memo','내일 오전');
  times[1].ok('12:01');
  times[0].ok('12:02');
  assert.equal(el('memo').value,'12:01 카톡, 재연락 요청 시간 : 내일 오전');
  choose('channel','문자');
  assert.equal(el('memo').value,'12:01 문자, 재연락 요청 시간 : 내일 오전');
  choose('channel','유선');
  assert.equal(el('memo').value,'12:01 통화, 재연락 요청 시간 : 내일 오전');
});

test('새로고침하면 같은 날에 선택한 과거 날짜도 한국 기준 오늘로 초기화', t => {
  assert.equal(page(t).el('date').value, '2026-12-20');
  assert.equal(page(t,{date:'2026-12-01'}).el('date').value, '2026-12-20');
  assert.equal(page(t,{date:'2026-12-01', dateDay:'2026-12-19'}).el('date').value, '2026-12-20');
  assert.equal(page(t,{date:'2026-12-01', dateDay:'2026-12-20'}).el('date').value, '2026-12-20');
});

test('한국 자정을 넘긴 탭은 오늘 날짜로 변경하고 담당자를 유지', t => {
  const {el,type,nextDay,choose,sent} = page(t);
  type('date','2026-12-18');
  nextDay();
  assert.equal(el('date').value,'2026-12-21');
  assert.equal(el('owner').value,'가상');
  choose('contact','연결');
  choose('outcome','보류');
  el('submit').click();
  assert.equal(sent[0].input.date,'2026-12-21');
});

test('자정에 등록 중이면 재시도는 원래 날짜를 쓰고 다음 콜부터 오늘 날짜를 쓴다', t => {
  const {el,nextDay,choose,sent} = page(t);
  choose('contact','연결');
  choose('outcome','보류');
  el('submit').click();
  nextDay();
  sent[0].fail();
  el('submit').click();
  assert.equal(sent[1].input.date,'2026-12-20');
  sent[1].ok({status:'created',callRow:6});
  assert.equal(el('date').value,'2026-12-21');
});

test('잠금 대기 중에는 입력을 막고 최초 요청을 최대 네 번 자동 재시도한다', t => {
  const {el,choose,sent} = page(t);
  const timers = [];
  choose('outcome','매칭 희망');
  choose('consent','Y');
  el('submit').click();
  el('submit').ownerDocument.defaultView.setTimeout = (fn, ms) => timers.push({fn, ms});
  for (let i=0; i<4; i++) {
    sent[i].ok({status:'busy'});
    assert.ok(el('submit').disabled);
    const {fn,ms} = timers.shift();
    assert.ok(ms >= 1000 * 2**i && ms <= 2000 * 2**i);
    fn();
    assert.equal(sent[i+1].id,sent[0].id);
    assert.deepEqual(sent[i+1].input,sent[0].input);
  }
  sent[4].ok({status:'busy'});
  assert.equal(timers.length,0);
  assert.equal(el('submit').disabled,false);
  el('submit').click();
  assert.equal(sent[5].id,sent[0].id);
  sent[5].ok({status:'created',callRow:10});
  assert.equal(el('candidate-id').value,'');
});

test('매칭 희망을 펼칠 때만 월수입 선택지가 보이는 최소 위치로 보정한다', t => {
  const {el,choose,type} = page(t);
  const w = el('matching').ownerDocument.defaultView;
  const frames = [], moves = [];
  w.requestAnimationFrame = callback => frames.push(callback);
  w.cancelAnimationFrame = () => {};
  w.innerHeight = 700;
  w.scrollY = 100;
  w.scrollTo = ({top}) => { moves.push(top); w.scrollY=top; };
  const earnings = el('matching').querySelector('[data-choice-field="earnings"]');
  let bottom = 780;
  earnings.getBoundingClientRect = () => ({top:bottom-w.scrollY-110,bottom:bottom-w.scrollY,height:110});
  choose('outcome','매칭 희망');
  frames.shift()();
  assert.deepEqual(moves,[]); // 이미 전부 보이는 화면
  w.scrollY = 1580;
  w.dispatchEvent(new w.Event('scroll'));
  assert.deepEqual(moves,[100]); // 첫 화면이 그려진 뒤 브라우저가 하단으로 이동
  w.dispatchEvent(new w.WheelEvent('wheel'));
  w.scrollY = 500;
  w.dispatchEvent(new w.Event('scroll'));
  assert.deepEqual(moves,[100]); // 사용자가 내린 경우에는 간섭하지 않는다.
  w.scrollY = 100;
  type('conditions','재택 희망');
  assert.equal(frames.length,0);
  choose('outcome','거절');
  bottom = 890;
  choose('outcome','매칭 희망');
  w.scrollY = 1600; // 브라우저가 하단으로 이동한 상황
  frames.shift()();
  assert.deepEqual(moves,[100,202]);
  choose('outcome','거절');
  choose('outcome','매칭 희망');
  choose('outcome','거절');
  frames.shift()();
  assert.deepEqual(moves,[100,202]); // 다음 프레임 전에 접은 경우
});

test('GA 매칭 추가 입력 없이 활동 시작 시점만 선택하면 미리보기와 전송값이 갱신된다', t => {
  const {el,choose,sent}=page(t);
  choose('outcome','매칭 희망');
  assert.equal(el('call-matching'),null);
  assert.match(el('record-text').value,/GA 매칭 : 확인 필요/);
  choose('start','1개월 안');
  assert.match(el('record-text').value,/참여의사 : 1개월 안/);
  assert.match(el('record-text').value,/GA 매칭 : 1개월 안/);
  choose('start','바로');
  assert.match(el('record-text').value,/GA 매칭 : 바로 가능/);
  choose('consent','Y');
  el('submit').click();
  assert.equal(sent.length,1);
  assert.equal(sent[0].input.start,'바로');
  assert.equal(Object.hasOwn(sent[0].input,'matching'),false);
});

test('기존 명부의 갱신 성공 메시지에 콜기록과 명부의 행 번호가 표시된다', t => {
  const {el,choose,sent}=page(t);
  choose('outcome','매칭 희망');
  choose('consent','Y');
  el('submit').click();
  sent[0].ok({status:'created',callRow:852,updatedRow:86});
  assert.match(el('result').textContent,/콜기록 852행 등록 완료/);
  assert.match(el('result').textContent,/고관여 명부 86행 상담 정보 수정 완료/);
});
