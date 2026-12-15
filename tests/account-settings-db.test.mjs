import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';

test('検証専用MySQLとBetter Authで本人の更新、履歴、セッションを確認', {
  skip: process.env.SITEFLOW_ACCOUNT_CHECK !== '1',
}, async t => {
  const { readSchemaCheckConnectionOptions } = await import('../examples/mysql/schema-check-settings.mjs');
  const { PrismaMariaDb } = await import('@prisma/adapter-mariadb');
  const { PrismaClient } = await import('../examples/mysql/generated/integrated/client.ts');
  const { createIntegratedHandler } = await import('../lib/siteflow/integrated-handler.ts');
  const { createLocalWorkspaceData, removeLocalWorkspaceData } = await import('../examples/mysql/local-workspace-data.ts');
  const options = readSchemaCheckConnectionOptions();
  assert.equal(options.host, '127.0.0.1');
  const db = new PrismaClient({ adapter: new PrismaMariaDb({ ...options, connectionLimit: 3 }) });
  const fixtures = [];
  t.after(async () => {
    try { for (const data of fixtures) await removeLocalWorkspaceData(db, data); }
    finally { await db.$disconnect(); }
  });
  const [target] = await db.$queryRawUnsafe('SELECT DATABASE() AS db, CURRENT_USER() AS principal');
  assert.ok(target.db === options.database && target.principal.split('@')[0] === options.user);
  for (let i = 0; i < 3; i++) fixtures.push(await createLocalWorkspaceData(db));
  const [owner, member, solo] = fixtures;
  await db.teamMembership.updateMany({ where: { userId: member.userId }, data: { role: 'member' } });
  await db.teamMembership.deleteMany({ where: { userId: solo.userId } });
  const origin = 'https://localhost:5184';
  const handler = createIntegratedHandler(db, origin, randomBytes(32).toString('hex'), true);
  const update = 'auth/update-user', change = 'auth/change-password';
  let cookie = '';
  const call = (path, body, method = body ? 'POST' : 'GET', headers = {}) => handler(new Request(origin + '/api/siteflow/' + path, {
    method, headers: { host: 'localhost:5184', origin, 'content-type': 'application/json', cookie, ...headers },
    body: body ? JSON.stringify(body) : undefined,
  }));
  function sessionCookie(response) {
    const token = response.headers.getSetCookie().find(value => value.includes('session_token='));
    assert.ok(token && /HttpOnly/i.test(token) && /Secure/i.test(token) && /Path=\/api\/siteflow/i.test(token));
    return token.split(';')[0];
  }
  async function login(data, password = data.password) {
    const r = await call('auth/sign-in/email', { email: data.email, password }, 'POST', { cookie: '' });
    assert.equal(r.status, 200);
    cookie = sessionCookie(r);
  }
  async function json(path, body, method) {
    const response = await call(path, body, method);
    assert.ok(response.ok, path + ' ' + response.status);
    return response.json();
  }
  const pass = { currentPassword: owner.password, newPassword: ' ' + randomBytes(18).toString('hex') + ' ' };
  for (const [path, body] of [[update, { name: '変更' }], [change, pass]]) {
    assert.equal((await call(path, body)).status, 401);
    assert.equal((await call(path)).status, 405);
    assert.equal((await call(path, body, 'POST', { origin: 'https://other.invalid' })).status, 403);
    assert.equal((await call(path, body, 'POST', { host: 'other.invalid' })).status, 403);
    assert.equal((await call(path, body, 'POST', { 'content-type': 'text/plain' })).status, 415);
    assert.equal((await call(path, { name: 'x'.repeat(4097) })).status, 413);
  }
  assert.equal((await call('auth/change-email', {})).status, 404);
  await login(owner);
  const otherSession = cookie;
  await login(owner);
  assert.ok(cookie !== otherSession);
  for (const body of [{ name: ' ' }, { name: 'x\t' }, { name: '名'.repeat(51) },
    { name: '変更', userId: solo.userId }, { name: '変更', role: 'admin' }]) assert.equal((await call(update, body)).status, 400);
  for (const body of [{ ...pass, userId: member.userId }, { ...pass, revokeOtherSessions: false },
    { ...pass, newPassword: '123' }, { ...pass, newPassword: owner.password }]) assert.equal((await call(change, body)).status, 400);
  const wrong = await call(change, { ...pass, currentPassword: randomBytes(12).toString('hex') });
  assert.equal(wrong.status, 400);
  assert.ok(JSON.stringify(await wrong.json()) === '{"code":"INVALID_PASSWORD"}');
  const teamId = owner.teamIds[0], projectId = owner.projectIds[0], base = 'teams/' + teamId;
  await json(base + '/projects/' + projectId + '/progress', { expectedVersion: 1, progress: 40, comment: '現地確認' }, 'PATCH');
  const meetings = base + '/meetings';
  const meeting = (await json(meetings, { facilitatorUserId: null })).meeting;
  const path = meetings + '/' + meeting.id;
  const entryId = (await json(path)).meeting.entries[0].id;
  await json(path, { action: 'save_notes', expectedVersion: 1, entryId, consultation: '確認', decision: '決定' }, 'PATCH');
  await json(path, { action: 'create_action', expectedVersion: 2, entryId, content: '点検', dueDate: null, assigneeUserId: owner.userId }, 'PATCH');
  await json(path, { action: 'confirm', expectedVersion: 3, entryId }, 'PATCH');
  await json(path, { action: 'finish', expectedVersion: 4, allowUnconfirmed: true }, 'PATCH');
  const history = async () => Promise.all(['projectAssignmentHistory', 'projectProgressHistory', 'meetingProjectNote',
    'meetingActionSnapshot', 'meetingConfirmation'].map(model => db[model].findMany({ where: { teamId }, orderBy: { id: 'asc' } })));
  const before = await history();
  assert.ok(before.every(rows => rows.length > 0));
  const membership = userId => db.teamMembership.findMany({ where: { userId }, orderBy: { id: 'asc' } });
  const project = () => db.project.findUnique({ where: { id: projectId } });
  const original = await project();
  async function rename(data, name) {
    const roles = await membership(data.userId);
    const result = await call(update, { name: '　' + name + ' ' });
    assert.equal(result.status, 200);
    assert.ok(JSON.stringify(await result.json()) === '{"ok":true}');
    cookie = sessionCookie(result);
    const { user } = await json('auth/get-session');
    assert.ok(user.name === name && user.email === data.email && user.id === data.userId);
    assert.deepEqual(await membership(data.userId), roles);
  }
  await rename(owner, '管理者 変更後');
  assert.deepEqual(await project(), original);
  assert.deepEqual(await history(), before);
  assert.equal((await json(base + '/projects/' + projectId)).project.primaryAssignee.name, '管理者 変更後');
  const oldCookie = cookie;
  const changed = await call(change, pass);
  assert.equal(changed.status, 200);
  assert.ok(JSON.stringify(await changed.json()) === '{"ok":true}');
  cookie = sessionCookie(changed);
  assert.ok(cookie !== oldCookie);
  assert.equal((await json('auth/get-session')).user.id, owner.userId);
  for (const previous of [oldCookie, otherSession]) assert.equal((await call('teams', undefined, 'GET', { cookie: previous })).status, 401);
  assert.equal((await call('auth/sign-in/email', { email: owner.email, password: owner.password }, 'POST', { cookie: '' })).status, 401);
  await login(owner, pass.newPassword);
  await json('auth/sign-out', {});
  for (const [data, name] of [[member, '一般 メンバー'], [solo, '未所属 ユーザー']]) {
    await login(data);
    assert.equal((await json('auth/get-session')).user.name, 'ローカル体験ユーザー');
    await rename(data, name);
    const result = await call(change, { currentPassword: data.password, newPassword: randomBytes(18).toString('hex') });
    assert.equal(result.status, 200);
    cookie = sessionCookie(result);
    assert.equal((await json('auth/get-session')).user.id, data.userId);
    await json('auth/sign-out', {});
  }
});
