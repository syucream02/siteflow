import type { CreateProjectInput, ProjectStatus } from './domain.ts';

const id = (n: number) => '10000000-0000-4000-8000-' + String(n).padStart(12, '0');
export const team = { id: id(1), name: 'まちづくり整備チーム', role: 'admin' };
export const members = ['森川 みどり', '早川 凪', '白石 澪'].map((name, i) => ({
  userId: id(i + 2), participantId: id(i + 5), name, isCurrentMember: true,
}));
export const demoUser = { id: members[0].userId, name: members[0].name, email: '' };
export const actor = { nameSnapshot: demoUser.name };
export const now = () => new Date().toISOString();

type History = {
  id: string; changedAt: string; previousProgress: number; nextProgress: number;
  previousStatus: ProjectStatus; nextStatus: ProjectStatus; comment: string | null; changedBy: typeof actor;
};

export function newProject(input: CreateProjectInput, progress = 0, status: ProjectStatus = 'NOT_STARTED') {
  const createdAt = now();
  return { ...input, id: crypto.randomUUID() as string, progress, status, createdAt, updatedAt: createdAt,
    createdBy: actor, version: 1, canArchive: false, history: [] as History[] };
}
export type Project = ReturnType<typeof newProject>;

type Confirmation = Pick<Project, 'progress' | 'status'> & { confirmedAt: string; confirmedByNameSnapshot: string };
type Note = { consultation: string; decision: string; updatedAt: string; updatedByNameSnapshot: string };
export type Item = {
  id: string; actionId: string; itemVersion: number; content: string; dueDate: string | null;
  assigneeUserId: string; assigneeName: string; status: 'OPEN' | 'DONE' | 'CANCELLED';
  sourceMeetingId: string | null; sourceEntryId: string | null; recordedAt: string; recordedBy: string;
};

export function newMeeting(projects: Project[], startedAt = now()) {
  return { id: crypto.randomUUID() as string, startedAt, endedAt: null as string | null, version: 1,
    entries: projects.map(project => ({
      id: crypto.randomUUID() as string, projectId: project.id, nameAtStart: project.name, auditCount: 0,
      confirmation: null as Confirmation | null, note: null as Note | null, items: [] as Item[],
    })) };
}
export type Meeting = ReturnType<typeof newMeeting>;
export type Entry = Meeting['entries'][number];

export function createDemoData() {
  const rows: [number, string, number, string, ProjectStatus, number, number, string][] = [
    [21, '歩道補修の現地確認', 1, '2026-12-23', 'REVIEW', 40, 60, '駅前の段差を調査し、補修が必要な区間と歩行者の動線を確認する。'],
    [24, '歩道の段差調査', 2, '2026-12-25', 'IN_PROGRESS', 20, 35, '通学路の高低差を計測し、写真と位置図にまとめる。'],
    [27, '歩道標識の配置確認', 0, '2026-12-28', 'IN_PROGRESS', 0, 10, '交差点からの見通しと標識の位置を確認する。'],
    [28, '雨水ますの点検', 2, '2027-01-06', 'NOT_STARTED', 0, 0, '商店街沿いの排水設備を点検する。'],
    [30, '公園照明の交換準備', 1, '2027-01-08', 'ON_HOLD', 25, 25, '交換用の照明器具の納期を確認する。'],
    [31, '駅前広場のベンチ点検', 0, '2027-01-12', 'DONE', 90, 100, '脚部の固定と座面の破損を確認する。'],
  ];
  const projects = rows.map(([code, name, owner, dueDate, status, previousProgress, progress, summary]) => {
    const project = newProject({ code: 'SF-0' + code, name, primaryUserId: members[owner].userId,
      supportUserIds: [members[(owner + 1) % members.length].userId], summary, dueDate,
      clientName: '都市整備課', notes: null }, progress, status);
    project.id = id(code);
    project.createdAt = '2026-12-01T01:00:00Z';
    project.updatedAt = '2026-12-14T00:00:00Z';
    if (previousProgress !== progress) project.history.push({ id: crypto.randomUUID(), previousProgress,
      nextProgress: progress, previousStatus: previousProgress ? 'IN_PROGRESS' : 'NOT_STARTED', nextStatus: status,
      changedAt: project.updatedAt, changedBy: { nameSnapshot: members[owner].name },
      comment: code === 21 ? '駅側の2区間を確認。写真を整理しました。' : null });
    return project;
  });
  const previous = newMeeting(projects, '2026-12-07T01:00:00Z');
  previous.endedAt = '2026-12-07T02:00:00Z';
  previous.entries.forEach((entry, index) => {
    const project = projects[index];
    entry.auditCount = 1;
    entry.confirmation = { progress: rows[index][5], status: project.history[0]?.previousStatus ?? project.status,
      confirmedAt: '2026-12-07T01:30:00Z', confirmedByNameSnapshot: demoUser.name };
  });
  previous.entries[0].items.push({ id: crypto.randomUUID(), actionId: crypto.randomUUID(), itemVersion: 1,
    content: '補修候補区間の寸法表を提出する', status: 'OPEN', dueDate: '2026-12-18',
    assigneeUserId: members[1].userId, assigneeName: members[1].name, recordedAt: previous.endedAt,
    recordedBy: demoUser.name, sourceMeetingId: null, sourceEntryId: null });
  const current = newMeeting(projects, '2026-12-14T01:00:00Z');
  current.entries[0].note = { consultation: '歩道の段差と工事中の歩行者動線を確認する。',
    decision: '駅側の2区間を優先する。', updatedAt: current.startedAt, updatedByNameSnapshot: demoUser.name };
  return { projects, meetings: [current, previous] };
}
