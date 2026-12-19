/**
 * 화면의 required와 maxlength는 우회할 수 있으므로 서버에서도 다시 검사한다.
 * 브라우저는 이름과 값만 보낸다. 열 번호와 선택지는 서버에서 결정한다.
 */
function validateCandidate_(input) {
  const fields = getCandidateOptions_().concat([
    { key: 'candidateId', label: '후보자 ID', required: true, type: 'text', maxLength: 8 },
    { key: 'conditions', label: '희망 조건', type: 'textarea', maxLength: 100 },
  ]);

  return validateFields_(input, fields);
}

function validateFields_(input, fields) {
  const values = {};
  const errors = {};
  if (!input || typeof input !== 'object' || Array.isArray(input) ||
      Object.keys(input).some(key => !fields.some(field => field.key === key))) {
    return { errors: { form: '지원하지 않는 입력입니다. 새로고침 후 다시 시도해 주세요.' } };
  }

  for (const field of fields) {
    const { key, label } = field;
    const raw = Object.prototype.hasOwnProperty.call(input, key) ? input[key] : '';
    if (typeof raw !== 'string') {
      errors[key] = label + ' 형식을 확인해 주세요.';
      continue;
    }

    const value = raw.trim();
    if (!value) {
      if (field.required) errors[key] = label + ' 항목은 필수입니다.';
      continue;
    }

    // 숫자로 변환하면 01234567의 첫 자리가 사라진다.
    if (key === 'candidateId' && !/^[0-9]{8}$/.test(value)) {
      errors[key] = '후보자 ID는 숫자 8자리로 입력해 주세요.';
    } else if (field.type === 'choice' && !field.choices.includes(value)) {
      errors[key] = label + ' 선택값을 확인해 주세요.';
    } else if (field.type === 'text' && /[\r\n]/.test(raw)) {
      errors[key] = label + ' 항목은 한 줄로 입력해 주세요.';
    } else if (field.maxLength && value.length > field.maxLength) {
      errors[key] = label + ' 항목은 ' + field.maxLength + '자 이내로 입력해 주세요.';
    } else {
      values[key] = value;
    }
  }

  return Object.keys(errors).length ? { errors } : { values };
}
