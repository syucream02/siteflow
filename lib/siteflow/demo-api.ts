import { ApiError, type request } from '../../components/siteflow/workspace-api.ts';
import {
  compareMeetingProgress, parseCreateProjectInput, parseEditProjectInput, parseMeetingAction,
  parseMeetingRecordAction, parseProjectSearchQuery, parseStartMeetingInput,
  parseUpdateProjectProgressInput, planProjectProgressUpdate,
} from './domain.ts';
import {
  actor, createDemoData, demoUser, members, newMeeting, newProject, now, team,
  type Entry, type Item, type Meeting, type Project,
} from './demo-data.ts';

const page = <T>(items: T[]) => ({ items, page: { hasMore: false, nextCursor: null } });
function invalid(): never { throw new ApiError('デモの入力内容を確認してください。', 400); }
function conflict(): never { throw new ApiError('状態が変わりました。最新の内容を確認してください。', 409); }
function unsupported(): never { throw new ApiError('公開デモでは利用できません。', 404); }
const person = (userId: string) => members.find(m => m.userId === userId) ?? invalid();
const projectView = (p: Project) => ({ ...p, primaryAssignee: person(p.primaryUserId) });

function search(projects: Project[], params: URLSearchParams) {
  const q = parseProjectSearchQuery(params) ?? invalid();
  const keyword = q.q?.normalize('NFKC').toLowerCase() ?? '';
  const items = projects.filter(p =>
    [p.name, p.code ?? ''].some(text => text.normalize('NFKC').toLowerCase().includes(keyword))
    && (!q.primaryUserId || p.primaryUserId === q.primaryUserId)
    && (!q.supportUserId || p.supportUserIds.includes(q.supportUserId))
    && (!q.status || p.status === q.status)
    && p.progress >= (q.progressMin ?? 0) && p.progress <= (q.progressMax ?? 100));
  return { ...page(items.map(projectView)), total: items.length, collectionTotal: projects.length };
}

function updateProgress(project: Project, body: object) {
  const input = parseUpdateProjectProgressInput(body) ?? invalid();
  if (project.version !== input.expectedVersion) conflict();
  const plan = planProjectProgressUpdate(project, input);
  if (!plan.ok) invalid();
  if (!plan.changed) return;
  project.updatedAt = now();
  project.history.unshift({ id: crypto.randomUUID(), changedAt: project.updatedAt, changedBy: actor,
    previousProgress: project.progress, nextProgress: input.progress, comment: input.comment,
    previousStatus: project.status, nextStatus: project.status });
  project.progress = input.progress;
  project.version++;
}

// 直近の記録だけを候補にする。完了後や引き継ぎ済みの古い版は再提示しない。
function candidates(older: Meeting[], entry: Entry) {
  const seen = new Set(entry.items.map(item => item.actionId));
  const items = [];
  for (const meeting of older) {
    const source = meeting.entries.find(e => e.projectId === entry.projectId);
    if (!source) continue;
    for (const item of source.items) {
      if (seen.has(item.actionId)) continue;
      seen.add(item.actionId);
      if (item.status === 'OPEN') items.push({ ...item, sourceSnapshotId: item.id,
        sourceMeetingId: meeting.id, sourceEntryId: source.id });
    }
  }
  return items;
}

function saveRecord(meeting: Meeting, older: Meeting[], body: object) {
  const input = parseMeetingRecordAction(body) ?? invalid();
  if (input.expectedVersion !== meeting.version) conflict();
  const entry = meeting.entries.find(e => e.id === input.entryId) ?? invalid();
  if (input.action === 'save_notes') {
    entry.note = { consultation: input.consultation, decision: input.decision,
      updatedAt: now(), updatedByNameSnapshot: demoUser.name };
    return;
  }
  if (input.action === 'refresh_action') unsupported();
  const stamp = { assigneeUserId: input.assigneeUserId, assigneeName: person(input.assigneeUserId).name,
    recordedAt: now(), recordedBy: demoUser.name };
  if (input.action === 'create_action') {
    entry.items.unshift({ ...stamp, id: crypto.randomUUID(), actionId: crypto.randomUUID(), itemVersion: 1,
      content: input.content, dueDate: input.dueDate, status: 'OPEN', sourceMeetingId: null, sourceEntryId: null });
  } else if (input.action === 'update_action') {
    const item = entry.items.find(i => i.actionId === input.actionId);
    if (!item || item.status !== 'OPEN' || item.itemVersion !== input.itemVersion) conflict();
    Object.assign(item, stamp, { content: input.content, dueDate: input.dueDate,
      status: input.status, itemVersion: item.itemVersion + 1 });
  } else {
    const source = candidates(older, entry).find(i => i.id === input.sourceSnapshotId
      && i.actionId === input.actionId && i.itemVersion === input.itemVersion);
    if (!source) conflict();
    const copy: Item = { ...source, ...stamp, id: crypto.randomUUID(), itemVersion: source.itemVersion + 1 };
    entry.items.unshift(copy);
  }
}

export function createDemoRequest(): typeof request {
  const { projects, meetings } = createDemoData();
  const projectById = (id: string) => projects.find(p => p.id === id) ?? unsupported();
  const sortProjects = () => projects.sort((a, b) => a.dueDate.localeCompare(b.dueDate));

  function readMeeting(meeting: Meeting, older: Meeting[]) {
    const entries = meeting.entries.map(entry => {
      const p = projectById(entry.projectId);
      const prior = older.find(m => m.entries.some(e => e.projectId === p.id && e.confirmation));
      const last = prior?.entries.find(e => e.projectId === p.id)?.confirmation;
      const previousConfirmation = last && prior ? { ...last, meetingId: prior.id } : null;
      const comparison = compareMeetingProgress(previousConfirmation, { progress: p.progress, status: p.status },
        entry.confirmation, Boolean(meeting.endedAt));
      return { ...entry, previousConfirmation, comparison,
        project: { ...p, primaryName: person(p.primaryUserId).name, archived: false } };
    });
    const confirmed = entries.filter(e => e.confirmation).length;
    return { meeting: { ...meeting, entries, facilitator: null, canOperate: !meeting.endedAt,
      counts: { total: entries.length, confirmed, unconfirmed: entries.length - confirmed },
      comparisonCounts: {
        changed: entries.filter(e => e.comparison.progressChanged || e.comparison.statusChanged).length,
        noPrevious: entries.filter(e => !e.previousConfirmation).length,
        unconfirmed: entries.filter(e => !e.comparison.value).length,
      } } };
  }

  function dispatch(path: string, body: object | undefined, method: string) {
    const [route, query] = path.split('?');
    const get = body === undefined;
    if (get && route === 'teams') return page([team]);
    if (route.includes('//') || route.endsWith('/')) unsupported();
    const [root, teamId, collection, id, sub, entryId, kind, extra] = route.split('/');
    if (root !== 'teams' || teamId !== team.id || extra !== undefined) unsupported();
    if (get && collection === 'members' && !id) return page(members.map((m, i) => ({ ...m, role: i ? 'member' : 'admin' })));
    if (collection === 'projects' && !entryId) {
      if (!id && get) return search(projects, new URLSearchParams(query));
      if (!id && method === 'POST') {
        const input = parseCreateProjectInput(body) ?? invalid();
        person(input.primaryUserId);
        input.supportUserIds.forEach(person);
        const project = newProject(input);
        projects.push(project);
        sortProjects();
        return { project: projectView(project) };
      }
      const project = projectById(id);
      if (get) {
        if (!sub) return { project: projectView(project) };
        if (sub === 'support-members') return page(project.supportUserIds.map(person));
        if (sub === 'progress-history') return page(project.history);
        if (sub === 'assignment-history') return page([]);
      } else if (method === 'PATCH') {
        if (sub === 'progress') updateProgress(project, body);
        else if (!sub) {
          const input = parseEditProjectInput(body) ?? invalid();
          if (input.expectedVersion !== project.version) conflict();
          Object.assign(project, input.changes, { updatedAt: now(), version: project.version + 1 });
          sortProjects();
        } else unsupported();
        return { project: projectView(project) };
      }
    }
    if (collection !== 'meetings') unsupported();
    if (!id && get) return page(meetings.map(({ id, startedAt, endedAt }) => ({ id, startedAt, endedAt })));
    if (!id && method === 'POST') {
      const input = parseStartMeetingInput(body) ?? invalid();
      if (input.facilitatorUserId || meetings.some(m => !m.endedAt)) conflict();
      const meeting = newMeeting(projects);
      meetings.unshift(meeting);
      return { meeting: { id: meeting.id } };
    }
    const meeting = meetings.find(m => m.id === id) ?? unsupported();
    const older = meetings.slice(meetings.indexOf(meeting) + 1);
    if (get && !sub) return readMeeting(meeting, older);
    if (get && sub === 'entries' && (kind === 'records' || kind === 'carry-candidates')) {
      const entry = meeting.entries.find(e => e.id === entryId) ?? unsupported();
      const items = kind === 'records' ? entry.items : candidates(older, entry);
      return { ...page(items), note: entry.note, meetingVersion: meeting.version,
        ended: !!meeting.endedAt, canOperate: !meeting.endedAt };
    }
    if (get || method !== 'PATCH' || sub || meeting.endedAt) unsupported();
    const action = parseMeetingAction(body);
    if (action && action.expectedVersion !== meeting.version) conflict();
    if (!action) saveRecord(meeting, older, body);
    else if (action.action === 'finish') {
      if (!action.allowUnconfirmed && meeting.entries.some(e => !e.confirmation)) conflict();
      meeting.endedAt = now();
    } else if (action.action === 'facilitator') unsupported();
    else {
      const entry = meeting.entries.find(e => e.id === action.entryId) ?? invalid();
      const { progress, status } = projectById(entry.projectId);
      if (action.action === 'confirm') {
        if (entry.confirmation) conflict();
        entry.confirmation = { progress, status, confirmedAt: now(), confirmedByNameSnapshot: demoUser.name };
        entry.auditCount++;
      } else entry.confirmation = null;
    }
    meeting.version++;
    return { ok: true };
  }

  // 更新は同期的に完了させ、呼び出し元には独立した読み取り結果を渡す。
  return async function demoRequest<T>(path: string, signal?: AbortSignal, body?: object, method = 'POST') {
    signal?.throwIfAborted();
    return structuredClone(dispatch(path, body, method)) as T;
  };
}
