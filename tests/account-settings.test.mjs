import test from 'node:test';
import assert from 'node:assert/strict';
import { accountInput, displayName, passwordError } from '../lib/siteflow/account-input.ts';
import { browserAuthResponse } from '../lib/siteflow/integrated-api.ts';

test('表示名は前後の空白を取り、制御文字と追加フィールドを拒否する', () => {
  assert.deepEqual(accountInput('update-user', { name: '　森川 みどり ' }), { name: '森川 みどり' });
  for (const name of ['', '　 ', 'A\n', '\tA', '名\u007f', 'a'.repeat(51), null, {}]) assert.equal(displayName(name), null);
  assert.equal(displayName('𠮷'.repeat(50))?.length, 100);
  for (const key of ['id', 'userId', 'role', 'image', 'email']) {
    assert.equal(accountInput('update-user', { name: '森川', [key]: 'other' }), null);
  }
});

test('新パスワードは8〜128文字、空白を保持して全セッション失効をサーバーで指定する', () => {
  const currentPassword = 'test-only';
  const newPassword = ' 123456 ';
  const value = { currentPassword, newPassword };
  assert.deepEqual(accountInput('change-password', value), { ...value, revokeOtherSessions: true });
  assert.equal(passwordError(currentPassword, 'a'.repeat(128)), null);
  for (const next of ['1234567', 'a'.repeat(129), currentPassword, 'ｔest-only']) assert.ok(passwordError(currentPassword, next));
  for (const extra of [{ userId: 'other' }, { revokeOtherSessions: true }, { revokeOtherSessions: false }, { confirmation: 'x' }]) {
    assert.equal(accountInput('change-password', { ...value, ...extra }), null);
  }
});

test('更新応答はCookieを保持し、本文のトークン、ユーザー詳細、内部エラーを除外する', async () => {
  const headers = new Headers();
  headers.append('Set-Cookie', 'test=example; HttpOnly; Secure; Path=/api/siteflow; SameSite=Lax');
  headers.append('Set-Cookie', 'other=example; HttpOnly');
  const path = '/api/siteflow/auth/change-password';
  const result = await browserAuthResponse(Response.json({ token: 'private', user: { id: 'u' } }, { headers }), path);
  assert.deepEqual(await result.json(), { ok: true });
  assert.deepEqual(result.headers.getSetCookie(), headers.getSetCookie());
  const error = await browserAuthResponse(Response.json({ code: 'INVALID_PASSWORD', message: 'private' }, { status: 400 }), path);
  assert.deepEqual(await error.json(), { code: 'INVALID_PASSWORD' });
  assert.equal((await browserAuthResponse(Response.json({}), path)).status, 502);
});
