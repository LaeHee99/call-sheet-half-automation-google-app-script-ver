// 공용 비밀번호는 스크립트 속성에만 둔다. 캐시에는 무작위 세션과 결합한 해시만 저장한다.
function sessionKey_(password, token) {
  const bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,
    password + ':' + token, Utilities.Charset.UTF_8);
  return 'login.v1.' + Utilities.base64EncodeWebSafe(bytes);
}

function passwordValid_(password) {
  return typeof password === 'string' && password.trim().length >= 12 && password.length <= 128;
}

// 실패 횟수는 전체 직원이 공유한다. 성공한 세션의 등록은 로그인 제한과 무관하다.
function loginWithPassword(value) {
  const password = PropertiesService.getScriptProperties().getProperty('APP_PASSWORD');
  if (!passwordValid_(password)) return { error: '관리자에게 접속 설정 확인을 요청해 주세요.' };
  const cache = CacheService.getScriptCache();
  const key = 'login.failures.v1';
  const blocked = { error: '로그인 시도가 많습니다. 1분 후 다시 시도해 주세요.' };
  if (Number(cache.get(key)) >= 10) return blocked;
  if (typeof value !== 'string' || value !== password) {
    // 동시에 들어온 실패 요청이 같은 횟수를 덮어쓰지 않도록 짧게 잠근다.
    const lock = LockService.getScriptLock();
    if (!lock.tryLock(500)) return blocked;
    try {
      const count = Number(cache.get(key)) || 0;
      if (count >= 10) return blocked;
      cache.put(key, String(count + 1), 60);
    } finally {
      lock.releaseLock();
    }
    return { error: '공용 비밀번호를 확인해 주세요.' };
  }

  const token = Utilities.getUuid() + Utilities.getUuid();
  cache.put(sessionKey_(password, token), 'active', 21600);
  return { token };
}

function logoutSession(token) {
  const password = PropertiesService.getScriptProperties().getProperty('APP_PASSWORD');
  if (password && typeof token === 'string' && token.length === 72) {
    CacheService.getScriptCache().remove(sessionKey_(password, token));
  }
}

// 모든 공개 업무 함수는 시트 조회나 저장 전에 여기서 인증한다.
// APP_PASSWORD가 설정되면 기존 이메일 허용 목록으로 우회할 수 없다.
function requireAccess_(token) {
  const properties = PropertiesService.getScriptProperties();
  const password = properties.getProperty('APP_PASSWORD');
  if (password != null) {
    if (!passwordValid_(password) || typeof token !== 'string' || token.length !== 72 ||
        CacheService.getScriptCache().get(sessionKey_(password, token)) !== 'active') {
      throw new Error('AUTH_REQUIRED');
    }
  } else {
    // 기존 개인 개발 프로젝트에서만 사용하는 이메일 인증 방식.
    const allowed = (properties.getProperty('ALLOWED_EMAILS') || '')
      .toLowerCase().split(/[,;\s]+/).filter(Boolean);
    const email = (Session.getActiveUser().getEmail() || '').trim().toLowerCase();
    if (!email || !allowed.includes(email)) throw new Error('접근 권한이 없습니다.');
  }
  return properties.getProperty('REGISTRATION_MODE') === 'WRITE' ? 'WRITE' : 'PREVIEW';
}
