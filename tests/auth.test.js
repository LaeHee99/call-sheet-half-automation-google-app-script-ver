const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const crypto = require('node:crypto');
const { JSDOM } = require('jsdom');
const read = name => fs.readFileSync('src/' + name,'utf8');
const html = read('Index.html').replace(/<\?!= include_\('(\w+)'\); \?>/g, (_, name) => read(name + '.html'));

// 테스트용 비밀번호는 운영 정책인 4~30자 범위에서 만든다.
function testPassword() { return crypto.randomBytes(12).toString('hex'); }

function setup() {
  const props = {APP_PASSWORD:testPassword(), REGISTRATION_MODE:'PREVIEW'};
  const records = new Map();
  let now = 0;
  const cache = {
    getAll(keys) { return Object.fromEntries(keys.map(k=>[k,this.get(k)])); },
    putAll(values,ttl) { for(const [k,v] of Object.entries(values)) this.put(k,v,ttl); },
    get(key) { const v = records.get(key); return v && v.until > now ? v.value : null; },
    put(key,value,ttl) { records.set(key,{value,until:now+ttl}); },
    remove(key) { records.delete(key); }
  };
  const api = vm.createContext({
    PropertiesService:{getScriptProperties:()=>({getProperty:k=>props[k] ?? null})},
    LockService:{getScriptLock:()=>({tryLock:()=>true, releaseLock() {}})},
    Utilities:{getUuid:crypto.randomUUID, DigestAlgorithm:{}, Charset:{},
      computeDigest:(_,text)=>crypto.createHash('sha256').update(text).digest(),
      base64EncodeWebSafe:b=>b.toString('base64url')},
    CacheService:{getScriptCache:()=>cache}
  });
  for (const file of fs.readdirSync('src').filter(f=>f.endsWith('.gs'))) vm.runInContext(read(file),api);
  return {api,props,advance:seconds=>now+=seconds};
}

test('비밀번호 설정 시 모든 업무 함수가 인증 전 요청과 잘못된 토큰을 거절한다', () => {
  const {api,props} = setup();
  for (const token of [null,props.APP_PASSWORD,'a'.repeat(72),{}]) {
    for (const method of ['getFormOptions','getCallTime','checkSheetConnection','checkSession'])
      assert.throws(()=>api[method](token),/AUTH_REQUIRED/);
    assert.throws(()=>api.submitCandidate({},'WRITE','',token),/AUTH_REQUIRED/);
  }
});

test('공용 비밀번호는 앞뒤 공백 제외 최소 4자, 전체 최대 30자이며 선행 0을 유지한다', () => {
  const {api,props}=setup();
  for (const password of ['123',' 123 ', '    ', 'x'.repeat(31)]) {
    props.APP_PASSWORD=password;
    assert.ok(api.loginWithPassword(password).error);
  }
  for (const password of ['0123','가나다라','x'.repeat(30)]) {
    props.APP_PASSWORD=password;
    const {token}=api.loginWithPassword(password);
    assert.ok(token);
    assert.equal(api.getFormOptions(token).mode,'PREVIEW');
  }
});

test('비밀번호 변경, 로그아웃, 서버 캐시 만료 시 기존 토큰 거절', () => {
  const {api,props,advance} = setup();
  const login = () => api.loginWithPassword(props.APP_PASSWORD).token;
  const first = login(), second = login();
  assert.equal(api.getFormOptions(first).mode,'PREVIEW');
  api.logoutSession(first);
  assert.throws(()=>api.getFormOptions(first), /AUTH_REQUIRED/);
  assert.equal(api.getFormOptions(second).mode,'PREVIEW');
  props.APP_PASSWORD = testPassword();
  assert.throws(()=>api.getFormOptions(second), /AUTH_REQUIRED/);
  const third = login();
  advance(21600);
  assert.throws(()=>api.getFormOptions(third), /AUTH_REQUIRED/);
});

test('한 브라우저 5회 실패가 다른 직원의 접속과 기존 세션을 막지 않는다', () => {
  const {api,props,advance} = setup();
  const a='a'.repeat(32), b='b'.repeat(32);
  const token = api.loginWithPassword(props.APP_PASSWORD,a).token;
  for(let i=0;i<5;i++) assert.ok(api.loginWithPassword('wrong',a).error);
  assert.match(api.loginWithPassword(props.APP_PASSWORD,a).error,/브라우저/);
  assert.ok(api.loginWithPassword(props.APP_PASSWORD,b).token);
  assert.equal(api.getFormOptions(token).mode,'PREVIEW');
  advance(61);
  assert.ok(api.loginWithPassword(props.APP_PASSWORD,a).token);
});

test('로그인 성공 시 해당 브라우저만 초기화하고 전체 50회 제한은 유지한다', () => {
  const {api,props,advance} = setup();
  const id='b'.repeat(32);
  for(let i=0;i<4;i++) api.loginWithPassword('wrong',id);
  assert.ok(api.loginWithPassword(props.APP_PASSWORD,id).token);
  assert.doesNotMatch(api.loginWithPassword('wrong',id).error,/브라우저/);
  for(let i=0;i<45;i++) api.loginWithPassword('wrong',i.toString(16).padStart(32,'0'));
  assert.match(api.loginWithPassword(props.APP_PASSWORD,'c'.repeat(32)).error,/전체/);
  advance(61);
  assert.ok(api.loginWithPassword(props.APP_PASSWORD,id).token);
});

test('로그인 화면, 새로고침, 등록 직전 만료와 재인증, 로그아웃', t => {
  const {api,props,advance} = setup();
  props.REGISTRATION_MODE='WRITE';
  const calls = [];
  const runner = {
    withSuccessHandler(fn) {this.ok=fn;return this;},
    withFailureHandler(fn) {this.fail=fn;return this;}
  };
  for(const name of ['getFormOptions','loginWithPassword','logoutSession','submitCandidate']) {
    runner[name]=function(...args) {
      let result;
      if (name==='submitCandidate') calls.push(args);
      try {result=api[name](...args);} catch(e) {return this.fail(e);}
      if (name!=='logoutSession') this.ok(result);
    };
  }
  function open(token) {
    const {window:w}=new JSDOM(html,{runScripts:'dangerously',url:'https://example.org',beforeParse(win) {
      if(token) win.sessionStorage.setItem('callSheet.session.v1',token);
      win.google={script:{run:runner}};
      win.confirm=()=>true;
    }});
    t.after(()=>w.close());
    return w;
  }
  const w=open();
  const el=id=>w.document.getElementById(id);
  const login=pass=>{el('app-password').value=pass;el('login-button').click();};
  assert.ok(el('workspace').hidden);
  assert.equal(el('app-password').minLength,4);
  assert.equal(el('app-password').maxLength,30);
  login('wrong');
  assert.ok(el('workspace').hidden);
  login(props.APP_PASSWORD);
  assert.ok(!el('workspace').hidden);
  assert.equal(el('app-password').value,'');
  const token=w.sessionStorage.getItem('callSheet.session.v1');
  assert.ok(token && !JSON.stringify(w.sessionStorage).includes(props.APP_PASSWORD));
  assert.equal(open(token).document.getElementById('workspace').hidden,false);
  el('candidate-id').value='01234567';
  el('owner').value='가상';
  const date=w.document.querySelector('[name=date]');
  date.value='2024-01-03';
  date.dispatchEvent(new w.Event('input',{bubbles:true}));
  for(const [name,value] of [['channel','유선'],['outcome','매칭 희망'],['consent','Y']])
    w.document.querySelector('input[name="'+name+'"][value="'+value+'"]').click();
  advance(21600);
  el('submit').click();
  assert.ok(el('workspace').hidden);
  login(props.APP_PASSWORD);
  assert.equal(el('candidate-id').value,'01234567');
  assert.equal(date.value,'2024-01-03');
  assert.equal(calls.length,1);
  api.saveCandidate_=()=>({status:'created',callRow:7,row:9});
  el('submit').click();
  assert.equal(calls[0][2],calls[1][2]);
  assert.notEqual(calls[0][3],calls[1][3]);
  assert.equal(el('candidate-id').value,'');
  el('logout').click();
  assert.ok(el('workspace').hidden);
  assert.equal(w.sessionStorage.getItem('callSheet.session.v1'),null);
  assert.throws(()=>api.getFormOptions(calls[1][3]),/AUTH_REQUIRED/);
  const options=api.getFormOptions;
  const midnight=Date.parse('2026-12-21T15:01:00Z');
  api.getFormOptions=t=>({...options(t),serverTime:midnight,expiresAt:midnight+21600000});
  login(props.APP_PASSWORD);
  assert.equal(date.value,'2026-12-22');
  assert.equal(el('owner').value,'');
});

test('새로고침은 남은 시간만 사용하고 절전 복귀와 타이머 만료 후 재인증으로 상담을 복구한다', t => {
  const {api,props}=setup();
  let now=Date.parse('2026-12-20T02:00:00Z');
  api.Date={now:()=>now};
  const token=api.loginWithPassword(props.APP_PASSWORD).token;
  now+=21600000-1000;
  const timers=new Map();
  let poll;
  let checks=0;
  const runner={
    withSuccessHandler(fn){this.ok=fn;return this;},
    withFailureHandler(fn){this.fail=fn;return this;}
  };
  for(const method of ['getFormOptions','loginWithPassword','checkSession']) {
    runner[method]=function(...args) {
      let response;
      if (method==='checkSession') checks++;
      try { response=api[method](...args); } catch(e) {return this.fail(e);}
      this.ok(response);
    };
  }
  const {window:w}=new JSDOM(html,{url:'https://example.org',runScripts:'dangerously',pretendToBeVisual:true,
    beforeParse(win){
      win.Date.now=()=>now;
      win.google={script:{run:runner}};
      win.sessionStorage.setItem('callSheet.session.v1',token);
      win.setTimeout=(fn,ms)=>{timers.set(ms,fn);return ms;};
      win.clearTimeout=key=>timers.delete(key);
      win.setInterval=fn=>{poll=fn;return 1;};
    }});
  t.after(()=>w.close());
  const el=id=>w.document.getElementById(id);
  const unlock=()=>{
    el('app-password').value=props.APP_PASSWORD;
    el('login-button').click();
    assert.equal(el('workspace').hidden,false);
    assert.equal(el('candidate-id').value,'01234567');
    assert.equal(el('conditions').value,'재택 희망');
  };
  el('candidate-id').value='01234567';
  el('conditions').value='재택 희망';
  assert.ok(timers.has(1000));
  now+=1000;
  timers.get(1000)();
  assert.ok(el('workspace').hidden);
  assert.equal(w.sessionStorage.getItem('callSheet.session.v1'),null);
  unlock();
  now+=21600001;
  w.dispatchEvent(new w.Event('focus'));
  assert.ok(el('workspace').hidden);
  unlock();
  // 타이핑 100회에도 기존 5분 점검 한 번에 마지막 입력만 반영한다.
  const typed=()=>el('conditions').dispatchEvent(new w.Event('input',{bubbles:true}));
  const before=checks;
  now+=120000;
  for(let i=0;i<100;i++) typed();
  const lastInput=now;
  assert.equal(checks,before);
  now+=180000;
  poll();
  assert.equal(checks,before+1);
  assert.ok(timers.has(21600000-180000));
  now+=300000;
  poll();
  assert.ok(timers.has(lastInput+21600000-now));
  now=lastInput+21600000-5000;
  typed();
  assert.ok(timers.has(21600000));
  now+=6000;
  w.dispatchEvent(new w.Event('focus'));
  assert.equal(el('workspace').hidden,false);
  props.APP_PASSWORD=testPassword();
  poll();
  assert.ok(el('workspace').hidden);
  unlock();
});

test('유효한 세션만 최근 입력 기준으로 연장하고 단순 조회와 만료 토큰은 연장하지 않는다', () => {
  const {api,props,advance}=setup();
  let now=Date.parse('2026-12-20T00:00:00Z');
  api.Date={now:()=>now};
  const tick=seconds=>{advance(seconds);now+=seconds*1000;};
  const token=api.loginWithPassword(props.APP_PASSWORD).token;
  const original=api.checkSession(token).expiresAt;
  tick(18000);
  for(const idle of [null,undefined,-1,Infinity,'0',21600000]) {
    assert.equal(api.checkSession(token,idle).expiresAt,original);
  }
  const renewed=api.checkSession(token,120000).expiresAt;
  assert.equal(renewed,now+21600000-120000);
  tick(3600);
  assert.equal(api.getFormOptions(token).expiresAt,renewed);
  tick(17880);
  assert.throws(()=>api.checkSession(token,0),/AUTH_REQUIRED/);
  const another=api.loginWithPassword(props.APP_PASSWORD).token;
  api.logoutSession(another);
  assert.throws(()=>api.checkSession(another,0),/AUTH_REQUIRED/);
});

test('배포 매니페스트는 스프레드시트 읽기 및 쓰기 권한만 명시한다', () => {
  const manifest=JSON.parse(read('appsscript.json'));
  assert.deepEqual(manifest.oauthScopes,['https://www.googleapis.com/auth/spreadsheets']);
  assert.deepEqual(manifest.dependencies.enabledAdvancedServices,[{userSymbol:'Sheets',serviceId:'sheets',version:'v4'}]);
});
