/**
 * 스크립트 속성에 등록한 계정만 허용한다. 브라우저에서 전달한 이메일은 신뢰하지 않는다.
 * 사용자 이메일이 제공되지 않는 배포 설정에서도 접근은 기본 차단한다.
 */
function requireAccess_() {
  const properties = PropertiesService.getScriptProperties();
  const allowed = (properties.getProperty('ALLOWED_EMAILS') || '')
    .toLowerCase().split(/[,;\s]+/).filter(Boolean);
  const email = (Session.getActiveUser().getEmail() || '').trim().toLowerCase();
  if (!email || !allowed.includes(email)) {
    throw new Error('접근 권한이 없습니다. 로그인 계정과 ALLOWED_EMAILS 설정을 확인해 주세요.');
  }
  return properties.getProperty('REGISTRATION_MODE') === 'WRITE' ? 'WRITE' : 'PREVIEW';
}
