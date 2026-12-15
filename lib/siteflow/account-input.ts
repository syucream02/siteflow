// 画面と統合APIで同じ規則を使う。本人の識別情報は本文に含めない。
export function displayName(value: unknown): string | null {
  if (typeof value !== 'string' || /[\p{Cc}\p{Cs}]/u.test(value)) return null;
  const name = value.trim();
  return name && Array.from(name).length <= 50 ? name : null;
}

export function passwordError(current: string, next: string) {
  if (!current || current.length > 128) return '現在のパスワードを入力してください。';
  if (next.length < 8 || next.length > 128) return '新しいパスワードは8〜128文字で入力してください。';
  // Better Authの文字正規化に合わせ、同じ入力の再利用だけを防止する。照合はBetter Authが行う。
  if (current.normalize('NFKC') === next.normalize('NFKC')) return '現在と異なるパスワードを入力してください。';
  return null;
}

export function accountInput(action: 'update-user' | 'change-password', value: unknown) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const body = value as Record<string, unknown>;
  const keys = Object.keys(body);
  if (action === 'update-user') {
    const name = displayName(body.name);
    return keys.length === 1 && keys[0] === 'name' && name ? { name } : null;
  }
  const { currentPassword, newPassword } = body;
  if (keys.length !== 2 || !keys.includes('currentPassword') || !keys.includes('newPassword')
    || typeof currentPassword !== 'string' || typeof newPassword !== 'string'
    || passwordError(currentPassword, newPassword)) return null;
  return { currentPassword, newPassword, revokeOtherSessions: true };
}
