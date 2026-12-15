import test from 'node:test';
import assert from 'node:assert/strict';
import { createDemoRequest } from '../lib/siteflow/demo-api.ts';
import { team, members } from '../lib/siteflow/demo-data.ts';

const base = 'teams/' + team.id;
const projects = base + '/projects';
const meetings = base + '/meetings';
const patch = (api, path, body) => api(path, undefined, body, 'PATCH');

test('検索と更新が同じデモ内だけで会議の比較・履歴に反映される', async () => {
  const api = createDemoRequest();
  const { items } = await api(projects + '?q=歩道');
  assert.equal(items.length, 3);
  const [p] = items;
  assert.equal(p.name, '歩道補修の現地確認');
  assert.equal((await api(projects + '?q=sf-021&status=REVIEW&progressMin=60&primaryUserId=' + members[1].userId)).total, 1);
  assert.equal((await api(projects + '?q=歩道&progressMax=35')).total, 2);
  const url = projects + '/' + p.id;
  const { items: [current, previous] } = await api(meetings);
  const first = async m => (await api(meetings + '/' + m.id)).meeting.entries[0];
  assert.equal((await first(current)).comparison.deltaPoints, 20);
  const update = { expectedVersion: p.version, progress: 75, comment: '現地確認' };
  await patch(api, url + '/progress', update);
  await assert.rejects(patch(api, url + '/progress', update), { status: 409 });
  assert.equal((await api(url)).project.progress, 75);
  assert.equal((await api(url + '/progress-history')).items[0].nextProgress, 75);
  assert.equal((await first(current)).comparison.deltaPoints, 35);
  assert.equal((await first(previous)).comparison.value.progress, 40);
  assert.equal((await createDemoRequest()(url)).project.progress, 60);
  assert.equal(p.progress, 60);
});

test('会議記録と引き継ぎを保存し、重複を拒否して過去の記録を保つ', async () => {
  const api = createDemoRequest();
  const { items: [current, previous] } = await api(meetings);
  const path = meetings + '/' + current.id;
  const { meeting } = await api(path);
  const entryId = meeting.entries[0].id;
  const records = path + '/entries/' + entryId;
  const candidates = () => api(records + '/carry-candidates');
  const save = async input => patch(api, path, { entryId, expectedVersion: (await api(path)).meeting.version, ...input });
  await save({ action: 'save_notes', consultation: '現地で確認', decision: '駅側から着手' });
  const { items: [item] } = await candidates();
  const { actionId, itemVersion, sourceSnapshotId, assigneeUserId } = item;
  const carry = { action: 'carry_action', actionId, itemVersion, sourceSnapshotId, assigneeUserId };
  await save(carry);
  await assert.rejects(save(carry), { status: 409 });
  assert.equal((await candidates()).items.length, 0);
  await save({ action: 'create_action', content: '写真を共有', assigneeUserId, dueDate: null });
  const data = await api(records + '/records');
  assert.equal(data.note.decision, '駅側から着手');
  assert.equal(data.items.length, 2);
  assert.equal(data.items[1].sourceMeetingId, previous.id);
  const created = data.items[0];
  await save({ action: 'update_action', actionId: created.actionId, itemVersion: created.itemVersion,
    assigneeUserId, content: '写真を共有済み', status: 'DONE', dueDate: null });
  assert.equal((await api(records + '/records')).items[0].status, 'DONE');
  await save({ action: 'confirm' });
  await patch(api, path, { action: 'finish', expectedVersion: (await api(path)).meeting.version, allowUnconfirmed: true });
  await assert.rejects(save(carry));
  const next = (await api(meetings, undefined, { facilitatorUserId: null })).meeting;
  const nextPath = meetings + '/' + next.id;
  const entry = (await api(nextPath)).meeting.entries[0];
  assert.equal(entry.previousConfirmation.progress, 60);
  const choices = await api(nextPath + '/entries/' + entry.id + '/carry-candidates');
  assert.deepEqual(choices.items.map(i => i.actionId), [actionId]);
});

test('案件作成と基本情報の変更を検証する', async () => {
  const api = createDemoRequest();
  const { project } = await api(projects, undefined, { name: '街灯の点検', dueDate: '2027-01-22',
    primaryUserId: members[0].userId, supportUserIds: [] });
  await patch(api, projects + '/' + project.id, { name: '街灯の確認', expectedVersion: project.version });
  assert.equal((await api(projects + '?q=街灯')).items[0].name, '街灯の確認');
});

test('未対応の要求は通信せず拒否し、中断した更新は反映しない', async t => {
  const fetch = t.mock.method(globalThis, 'fetch', () => assert.fail('実通信は禁止'));
  const api = createDemoRequest();
  for (const path of ['auth/get-session', 'auth/sign-out', 'teams/other/projects', base + '/settings']) {
    await assert.rejects(api(path), { status: 404 });
  }
  const { items: [p] } = await api(projects);
  await assert.rejects(api(projects + '/' + p.id + '/progress', AbortSignal.abort(),
    { expectedVersion: 1, progress: 80, comment: '' }, 'PATCH'));
  assert.equal((await api(projects)).items[0].progress, 60);
  assert.equal(fetch.mock.callCount(), 0);
});
