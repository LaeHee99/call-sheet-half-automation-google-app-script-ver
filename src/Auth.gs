const SESSION_SECONDS = 6 * 60 * 60;

// 공용 비밀번호는 스크립트 속성에만 둔다. 캐시에는 무작위 세션과 결합한 해시만 저장한다.
function sessionKey_(password, token) {
  const bytes = Utilities.computeDigest(
    Utilities.DigestAlgorithm.SHA_256,
    password + ':' + token,
    Utilities.Charset.UTF_8
  );
  return 'login.v1.' + Utilities.base64EncodeWebSafe(bytes);
}

function passwordValid_(password) {
  return typeof password === 'string' && password.trim().length >= 4 && password.length <= 30;
}

// 익명 웹 앱에는 검증된 직원 식별자가 없다. 브라우저별 제한은 편의 기능이며
// 저장소 초기화나 여러 브라우저에 대비해 프로젝트 전체에도 별도 상한을 둔다.
function loginWithPassword(value, browserId) {
  const password = PropertiesService.getScriptProperties().getProperty('APP_PASSWORD');
  if (!passwordValid_(password)) return { error: '관리자에게 접속 설정 확인을 요청해 주세요.' };
  const cache = CacheService.getScriptCache();
  const browser =
    typeof browserId === 'string' && /^[a-f0-9]{32}$/.test(browserId) ? browserId : 'unknown';
  const local = 'login.browser.v2.' + browser;
  const global = 'login.total.v2';

  function limit(counts) {
    if (Number(counts[global]) >= 50)
      return { error: '전체 로그인 시도가 많습니다. 1분 후 다시 시도해 주세요.' };
    if (Number(counts[local]) >= 5)
      return { error: '이 브라우저에서 5회 실패했습니다. 1분 후 다시 시도해 주세요.' };
    return null;
  }

  const blocked = limit(cache.getAll([local, global]));
  if (blocked) return blocked;
  if (typeof value !== 'string' || value !== password) {
    // 같은 실패를 동시에 집계할 때만 등록과 공유하는 잠금을 짧게 사용한다.
    const lock = LockService.getScriptLock();
    if (!lock.tryLock(500)) return { error: '잠시 후 다시 시도해 주세요.' };
    try {
      const counts = cache.getAll([local, global]);
      const waiting = limit(counts);
      if (waiting) return waiting;
      const next = {};
      next[local] = String(Number(counts[local] || 0) + 1);
      next[global] = String(Number(counts[global] || 0) + 1);
      cache.putAll(next, 60);
      return limit(next) || { error: '공용 비밀번호를 확인해 주세요.' };
    } finally {
      lock.releaseLock();
    }
  }

  // 한 브라우저의 로그인 성공이 전체 실패 집계를 해제하면 안 된다.
  cache.remove(local);
  const token = Utilities.getUuid() + Utilities.getUuid();
  cache.put(
    sessionKey_(password, token),
    String(Date.now() + SESSION_SECONDS * 1000),
    SESSION_SECONDS
  );
  return { token };
}

function logoutSession(token) {
  const password = PropertiesService.getScriptProperties().getProperty('APP_PASSWORD');
  if (password && typeof token === 'string' && token.length === 72) {
    const cache = CacheService.getScriptCache();
    const key = sessionKey_(password, token);
    // 진행 중이던 연장 요청이 늦게 도착해도 로그아웃한 토큰으로 다시 접근할 수 없게 한다.
    cache.put(key + '.revoked', '1', SESSION_SECONDS);
    cache.remove(key);
  }
}

// 모든 공개 업무 함수는 시트 조회나 저장 전에 여기서 인증한다.
// APP_PASSWORD가 설정되면 기존 이메일 허용 목록으로 우회할 수 없다.
function requireAccess_(token) {
  return checkSession(token).mode;
}

function checkSession(token, idleMs) {
  let expiresAt = null;
  const properties = PropertiesService.getScriptProperties();
  const password = properties.getProperty('APP_PASSWORD');
  if (password != null) {
    if (!passwordValid_(password) || typeof token !== 'string' || token.length !== 72) {
      throw new Error('AUTH_REQUIRED');
    }
    const key = sessionKey_(password, token);
    const cache = CacheService.getScriptCache();
    const state = cache.getAll([key, key + '.revoked']);
    expiresAt = Number(state[key]);
    const now = Date.now();
    if (state[key + '.revoked'] || !Number.isFinite(expiresAt) || expiresAt <= now) {
      throw new Error('AUTH_REQUIRED');
    }
    // 단순 조회에는 idleMs가 없다. 연장 시에도 서버 시계 기준 최대 6시간을 넘기지 않는다.
    if (Number.isFinite(idleMs) && idleMs >= 0 && idleMs < SESSION_SECONDS * 1000) {
      const next = now + SESSION_SECONDS * 1000 - Math.floor(idleMs);
      if (next > expiresAt) {
        expiresAt = next;
        cache.put(key, String(next), Math.ceil((next - now) / 1000));
      }
    }
  } else {
    // 기존 개인 개발 프로젝트에서만 사용하는 이메일 인증 방식.
    const allowed = (properties.getProperty('ALLOWED_EMAILS') || '')
      .toLowerCase()
      .split(/[,;\s]+/)
      .filter(Boolean);
    const email = (Session.getActiveUser().getEmail() || '').trim().toLowerCase();
    if (!email || !allowed.includes(email)) throw new Error('접근 권한이 없습니다.');
  }
  const mode = properties.getProperty('REGISTRATION_MODE') === 'WRITE' ? 'WRITE' : 'PREVIEW';
  return { mode, expiresAt, serverTime: Date.now() };
}
