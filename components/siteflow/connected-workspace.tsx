'use client';

import Link from 'next/link';
import { CalendarDays, ListChecks, Settings } from 'lucide-react';
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import styles from './connected-workspace.module.css';
import { WorkspaceData, useWorkspaceData } from './workspace-data';
import { ApiError, invalidateRequests, message, request, type Page, type Resource } from './workspace-api';
import { clearDraftGuards, confirmNavigation } from './draft-guard';
import { ProjectList } from './project-list';
import { isUuid } from '@/lib/siteflow/domain';
import { changeWorkspaceLocation, useWorkspaceLocation } from './workspace-location';
import { MeetingWorkspace } from './meeting-workspace';
import { AccountMenu } from './account-menu';
import { AccountSettings } from './account-settings';
import { TeamCreate } from './team-create';
import { TeamInvitations } from './team-invitations';
import { TeamSettings } from './team-settings';

type User = { id: string; name: string; email: string };
type Team = { id: string; name: string; role: 'admin' | 'member' };
const navigation = [
  { view: 'projects', label: '案件一覧', icon: ListChecks },
  { view: 'meeting', label: '進捗会議', icon: CalendarDays },
  { view: 'team-settings', label: 'チーム設定', icon: Settings },
] as const;
// 画面内状態だけを管理。パスワードやセッションをブラウザー保存へ書き込まない。
export function ConnectedWorkspace({ connection = 'local', accountEnabled = false }: { accountEnabled?: boolean; connection?: 'local' | 'public' }) {
  const [session, setSession] = useState<Resource<User | null>>({ phase: 'loading' });
  const [reload, setReload] = useState(0);
  const [authNotice, setAuthNotice] = useState('');
  useEffect(() => {
    const expired = () => { clearDraftGuards(); setAuthNotice('ログインの有効期限が切れました。業務画面と下書きを破棄しました。もう一度ログインしてください。'); setSession({ phase: 'ready', value: null }); };
    const unknownLogout = () => setAuthNotice('ログアウトの結果とセッション状態を確認できません。安全のため業務画面を非表示にしました。通信復旧後にログイン状態を確認し、必要なら再度ログアウトしてください。');
    window.addEventListener('siteflow-session-expired', expired);
    window.addEventListener('siteflow-logout-unknown', unknownLogout);
    return () => { window.removeEventListener('siteflow-session-expired', expired); window.removeEventListener('siteflow-logout-unknown', unknownLogout); };
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    request<{ user: User } | null>('auth/get-session', controller.signal)
      .then(data => setSession({ phase: 'ready', value: data?.user ?? null }))
      .catch(error => { if (!controller.signal.aborted) setSession({ phase: 'error', message: message(error) }); });
    return () => controller.abort();
  }, [reload]);
  const retry = () => { setSession({ phase: 'loading' }); setReload(value => value + 1); };
  if (session.phase === 'ready' && session.value) {
    return <WorkspaceData.Provider value={{ request, demo: false }}>
      <TeamWorkspace key={session.value.id} user={session.value}
        updated={accountEnabled ? user => setSession({ phase: 'ready', value: user }) : undefined}
        signedOut={() => setSession({ phase: 'ready', value: null })} />
    </WorkspaceData.Provider>;
  }
  return <div className={styles.shell}>
      <header className={styles.header}><Link href="/workspace" className={styles.brand}>SiteFlow<span>チームの仕事を、ひとつの場所に。</span></Link><Link href="/" onClick={event => { if (!confirmNavigation()) event.preventDefault(); }}>トップページへ</Link></header>
    <main className={styles.main}>
      <p className={styles.eyebrow}>{connection === 'public' ? 'WORKSPACE PREVIEW' : 'LOCAL WORKSPACE'}</p><h1>案件ワークスペース</h1>
      <p className={styles.intro}>チームを選んで、保存されている案件を確認できます。</p>
      <p className={styles.notice}>{connection === 'public' ? '動作確認用のプレビュー · 架空のデータで操作をお試しください。' : 'ローカル接続版 · 案件の登録から完了・保管・復元まで利用できます。'}</p>
      {authNotice && <p role="alert" className={styles.notice}>{authNotice}</p>}
      {session.phase === 'loading' && <div className={styles.panel} role="status">ログイン状態を確認しています…</div>}
      {session.phase === 'error' && <div className={styles.panel}><p role="alert">{session.message}</p><button onClick={retry}>もう一度接続する</button></div>}
      {session.phase === 'ready' && <Login connection={connection} signedIn={user => { setAuthNotice(''); setSession({ phase: 'ready', value: user }); }} />}
    </main>
    <footer className={styles.footer}>SiteFlow · 架空のチーム・案件で試す学習用ポートフォリオ</footer>
  </div>;
}

function Login({ signedIn, connection }: { signedIn: (user: User) => void; connection: 'local' | 'public' }) {
  const [email, setEmail] = useState(''); const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false); const [error, setError] = useState('');
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (busy) return; setBusy(true); setError('');
    try {
      await request('auth/sign-in/email', undefined, { email: email.trim(), password });
      const data = await request<{ user: User } | null>('auth/get-session');
      if (!data?.user) throw new Error('ログインを確認できませんでした。もう一度お試しください。');
      setPassword(''); signedIn(data.user);
    } catch (error) { setError(message(error)); }
    finally { setBusy(false); }
  }
  return <section className={styles.login} aria-labelledby="login-title"><div><p className={styles.eyebrow}>WELCOME BACK</p><h2 id="login-title">ログインして始める</h2><p>あなたが所属するチームの案件を表示します。</p><p className={styles.help}>{connection === 'public' ? '案内されたプレビュー用アカウントでログインしてください。新規登録・招待は準備中です。' : '現在は準備済みのローカル用アカウントを使います。新規登録・招待は準備中です。'}</p></div>
    <form onSubmit={submit} aria-busy={busy}>
      <label htmlFor="login-email">メールアドレス</label><input id="login-email" type="email" autoComplete="username" required maxLength={254} value={email} onChange={e => setEmail(e.target.value)} disabled={busy} />
      <label htmlFor="login-password">パスワード</label><input id="login-password" type="password" autoComplete="current-password" required maxLength={128} value={password} onChange={e => setPassword(e.target.value)} disabled={busy} />
      {error && <p className={styles.error} role="alert">{error}</p>}
      <button className={styles.primary} disabled={busy}>{busy ? 'ログインしています…' : 'ログイン'}</button>
      <p className={styles.help}>失敗しても入力は残ります。パスワードはこの画面を離れると消えます。</p>
    </form></section>;
}

export function TeamWorkspace({ user, signedOut, updated }: { user: User; updated?: (user: User) => void; signedOut: () => void }) {
  const { request, demo } = useWorkspaceData();
  const [saving, setSaving] = useState(false);
  const [projectLocation, setProjectLocation] = useState<string | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const menuToggle = useRef<HTMLButtonElement>(null);
  const content = useRef<HTMLElement>(null);
  const location = useWorkspaceLocation();
  const params = new URLSearchParams(location);
  const requested = params.get('view');
  const account = !demo && updated && requested === 'account';
  const requestedTeam = demo ? '' : (params.get('team') ?? '').toLowerCase();
  const screen = demo && requested !== 'meeting' ? 'projects' : requested ?? 'projects';
  const [teams, setTeams] = useState<Resource<Page<Team>>>({ phase: 'loading' });
  const [teamId, setTeamId] = useState(''); const [reload, setReload] = useState(0);
  const [busy, setBusy] = useState(false); const [error, setError] = useState('');
  const [moreError, setMoreError] = useState(''); const active = useRef(true);
  const reloadTeams = useCallback(() => setReload(n => n + 1), []);
  const enterTeam = (id: string) => { setSaving(false); changeWorkspaceLocation(new URLSearchParams({ team: id, view: 'projects' })); reloadTeams(); };
  const leaveTeam = useCallback(() => { clearDraftGuards(); setSaving(false); setTeamId(''); setTeams({ phase: 'loading' }); changeWorkspaceLocation(new URLSearchParams({ view: 'projects' }), true); setReload(n => n + 1); }, []);
  useEffect(() => {
    const denied = (e: Event) => { if ((e as CustomEvent<string>).detail === teamId) leaveTeam(); };
    window.addEventListener('siteflow-team-access-denied', denied);
    return () => window.removeEventListener('siteflow-team-access-denied', denied);
  }, [teamId, leaveTeam]);
  useEffect(() => { active.current = true; return () => { active.current = false; }; }, []);
  const failure = useCallback((error: unknown) => {
    if (error instanceof ApiError && error.status === 401) signedOut();
    else if (error instanceof ApiError && error.code === 'TEAM_ACCESS_DENIED') leaveTeam();
    else setTeams({ phase: 'error', message: message(error) });
  }, [signedOut, leaveTeam]);
  // signedOutをeffectの依存にしないよう、この画面にいる間の呼び出し先を保持する。
  const onFailure = useRef(failure); useEffect(() => { onFailure.current = failure; }, [failure]);
  useEffect(() => {
    const controller = new AbortController();
    request<Page<Team>>('teams', controller.signal).then(async page => {
      if (requestedTeam) {
        if (!isUuid(requestedTeam)) throw new Error('URLのチーム指定が不正です。');
        if (!page.items.some(team => team.id === requestedTeam)) {
          const access = await request<{ team: { id: string; name: string }; role: 'admin' | 'member' }>('teams/' + requestedTeam + '/access', controller.signal);
          page = { ...page, items: [{ ...access.team, role: access.role }, ...page.items] };
        }
      }
      if (controller.signal.aborted) return;
      setTeams({ phase: 'ready', value: page }); setTeamId(requestedTeam || page.items[0]?.id || '');
    }).catch(error => { if (!controller.signal.aborted) onFailure.current(error); });
    return () => controller.abort();
  }, [request, reload, requestedTeam]);
  async function moreTeams() {
    if (busy || teams.phase !== 'ready' || !teams.value.page.nextCursor) return;
    const previous = teams.value; setBusy(true); setMoreError('');
    try { const next = await request<Page<Team>>('teams?cursor=' + encodeURIComponent(previous.page.nextCursor!)); if (active.current) setTeams({ phase: 'ready', value: { items: [...previous.items, ...next.items], page: next.page } }); }
    catch (error) { if (active.current) { if (error instanceof ApiError && error.status === 401) signedOut(); else setMoreError(message(error)); } }
    finally { if (active.current) setBusy(false); }
  }
  async function logout() {
    if (busy || !confirmNavigation()) return; setBusy(true); setError('');
    try { await request('auth/sign-out', undefined, {}); invalidateRequests(); clearDraftGuards(); signedOut(); }
    catch {
      try {
        const latest = await request<{ user: User } | null>('auth/get-session');
        if (!latest?.user || latest.user.id !== user.id) { invalidateRequests(); clearDraftGuards(); signedOut(); }
        else { setError('ログアウトを確認できません。セッションは有効です。もう一度ログアウトしてください。'); setBusy(false); }
      } catch { invalidateRequests(); clearDraftGuards(); window.dispatchEvent(new Event('siteflow-logout-unknown')); signedOut(); }
    }
  }
  const currentTeam = teams.phase === 'ready' ? teams.value.items.find(team => team.id === teamId) : undefined;
  const teamUtility = screen === 'create-team' || screen === 'invitations';
  const activeView = screen === 'archived' ? 'projects' : screen;
  const currentLabel = account ? 'アカウント設定' : (screen === 'projects' || screen === 'archived') && projectLocation ? projectLocation : screen === 'archived' ? '保管一覧'
    : screen === 'create-team' ? 'チームを作成'
    : screen === 'invitations' ? '自分宛ての招待'
    : navigation.find(item => item.view === activeView)?.label ?? '案件一覧';

  function navigate(view: string, nextTeam = teamId) {
    const previous = window.location.search;
    changeWorkspaceLocation(new URLSearchParams({ ...(nextTeam ? { team: nextTeam } : {}), view }));
    if (menuOpen && window.location.search !== previous) {
      setMenuOpen(false);
      content.current?.focus();
    }
  }

  return (
    <div className={`${styles.shell} ${styles.appShell}`}>
      <a className={styles.skipLink} href="#workspace-main">本文へ移動</a>
      <header className={styles.appHeader}>
        <button type="button" ref={menuToggle} className={styles.menuToggle} aria-expanded={menuOpen} aria-controls="workspace-sidebar"
          onClick={() => setMenuOpen(open => !open)}
          onKeyDown={event => { if (event.key === 'Escape' && menuOpen) setMenuOpen(false); }}>
          {menuOpen ? '閉じる' : 'メニュー'}
        </button>
        <Link href="/" className={styles.appBrand}>SiteFlow<span aria-hidden="true">.</span></Link>
        <p className={styles.currentScreen}>{currentLabel}</p>
        <div className={styles.appAccount}>
          {demo ? <>
            <strong className={styles.demoLabel}>公開デモ</strong>
            <Link href="/workspace" prefetch={false}>ログイン</Link>
          </> : <AccountMenu user={user} disabled={busy || saving} logout={logout}
            settings={updated ? () => {
              setMenuOpen(false);
              if (!account) changeWorkspaceLocation(new URLSearchParams({ view: 'account', ...(requestedTeam ? { team: requestedTeam } : {}) }));
            } : undefined} />}
        </div>
        {!account && currentTeam && <p className={styles.mobileTeam}><span>チーム</span>{currentTeam.name}{projectLocation && currentLabel === projectLocation && <span className={styles.mobileLocation}>{projectLocation}</span>}</p>}
      </header>

      <div className={styles.appLayout}>
        <aside id="workspace-sidebar" className={styles.appSidebar} data-open={menuOpen}
          onKeyDown={event => {
            if (event.key === 'Escape' && menuOpen) {
              setMenuOpen(false);
              menuToggle.current?.focus();
            }
          }}>
          {teams.phase === 'ready' && <>
            {teams.value.items.length > 0 && <>
              <div className={styles.sidebarTeam}>
                <label htmlFor="team-select">チーム</label>
                <select id="team-select" disabled={saving} value={teamId} onChange={event => navigate('projects', event.target.value)}>
                  {teams.value.items.map(team => <option key={team.id} value={team.id}>{team.name}</option>)}
                </select>
                {currentTeam && <p>{currentTeam.role === 'admin' ? '管理者' : '一般メンバー'}</p>}
                {teams.value.page.hasMore && <button type="button" onClick={moreTeams} disabled={busy || saving}>ほかのチームを読み込む</button>}
                {moreError && <p className={styles.error} role="alert">{moreError}</p>}
              </div>
              <nav className={styles.sidebarNav} aria-label="ワークスペース">
                {navigation.filter(item => !demo || item.view !== 'team-settings').map(item => <button type="button" key={item.view} disabled={saving}
                  aria-current={activeView === item.view ? 'page' : undefined} onClick={() => navigate(item.view)}>
                  <item.icon className={styles.controlIcon} aria-hidden="true" />{item.label}
                </button>)}
              </nav>
            </>}
            {!demo && <div className={styles.sidebarTools} role="group" aria-label="所属チームの操作">
              <button type="button" disabled={saving} aria-current={screen === 'create-team' ? 'page' : undefined} onClick={() => navigate('create-team')}>チームを作成</button>
              <button type="button" disabled={saving} aria-current={screen === 'invitations' ? 'page' : undefined} onClick={() => navigate('invitations')}>自分宛ての招待</button>
              {teamUtility && <button type="button" disabled={saving} onClick={() => navigate('projects')}>所属チームへ戻る</button>}
            </div>}
          </>}
        </aside>

        <main id="workspace-main" ref={content} tabIndex={-1} className={`${styles.main} ${styles.appMain}`}>
          {demo && <div className={styles.demoNotice}>
            <p>架空データで操作できます。変更は本番DBに保存されず、再読み込みで元に戻ります。</p>
            <Link href="/">トップへ</Link>
            <button type="button" disabled={saving} onClick={() => { if (confirmNavigation()) window.location.replace('/demo'); }}>初期化</button>
          </div>}
          <h1 className={styles.visuallyHidden}>案件ワークスペース</h1>
          {error && <p role="alert" className={styles.error}>{error}</p>}
          {account ? <AccountSettings user={user} updated={updated} savingChanged={setSaving}
            expired={() => { invalidateRequests(); clearDraftGuards(); signedOut(); }} /> : <>
            {teams.phase === 'loading' && <div className={styles.panel} role="status">所属チームを読み込んでいます…</div>}
            {teams.phase === 'error' && <div className={styles.panel}><p role="alert">{teams.message}</p><button onClick={() => { setTeams({ phase: 'loading' }); setTeamId(''); setReload(n => n + 1); }}>チームを再取得する</button></div>}
            {teams.phase === 'ready' && (screen === 'create-team'
              ? <TeamCreate created={enterTeam} blockedChanged={setSaving} signedOut={signedOut} checkTeams={() => { setSaving(false); changeWorkspaceLocation(new URLSearchParams({ view: 'projects' })); reloadTeams(); }} />
              : screen === 'invitations' ? <TeamInvitations joined={enterTeam} signedOut={signedOut} blockedChanged={setSaving} />
              : teams.value.items.length === 0
              ? <div className={styles.panel}><h2>所属チームはまだありません</h2><p>「チームを作成」または「自分宛ての招待」から始められます。</p></div>
              : <ProjectBrowser key={teamId} userId={user.id} teamId={teamId} signedOut={signedOut} savingChanged={setSaving}
                  locationChanged={setProjectLocation} teamChanged={reloadTeams} exited={leaveTeam} saving={saving} onViewChange={navigate} />)}
          </>}
        </main>
      </div>
    </div>
  );
}

function ProjectBrowser({ teamId, userId, signedOut, savingChanged, teamChanged, exited, saving, onViewChange, locationChanged }: {
  teamId: string; userId: string; signedOut: () => void; savingChanged: (busy: boolean) => void;
  locationChanged: (label: string | null) => void; teamChanged: () => void; exited: () => void; saving: boolean; onViewChange: (view: string) => void;
}) {
  const { demo } = useWorkspaceData();
  const params = new URLSearchParams(useWorkspaceLocation());
  const view = params.get('view');
  if (!demo && view === 'team-settings') {
    return <TeamSettings teamId={teamId} userId={userId} blockedChanged={savingChanged} changed={teamChanged} exited={exited}
      signedOut={signedOut} navigate={next => changeWorkspaceLocation(new URLSearchParams(next))} />;
  }
  if (view === 'meeting') {
    const meetingId = demo ? undefined : params.get('meeting') ?? undefined;
    return <MeetingWorkspace key={meetingId ?? ''} teamId={teamId} initialMeetingId={meetingId}
      initialEntryId={demo ? undefined : params.get('entry') ?? undefined} signedOut={signedOut} savingChanged={savingChanged} />;
  }
  const archived = !demo && view === 'archived';
  return <ProjectList key={String(archived)} archived={archived} teamId={teamId} signedOut={signedOut} savingChanged={savingChanged}
    locationChanged={locationChanged} saving={saving} onCollectionChange={onViewChange} />;
}
