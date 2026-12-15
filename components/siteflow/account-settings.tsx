'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import { displayName, passwordError } from '@/lib/siteflow/account-input';
import { Initials, type AccountUser } from './account-menu';
import { useDraftGuard } from './draft-guard';
import { ApiError, resultUnknown } from './workspace-api';
import { useWorkspaceData } from './workspace-data';
import styles from './connected-workspace.module.css';
import team from './team-settings.module.css';
import account from './account.module.css';

type Form = 'profile' | 'password';
type Notice = { text: string; error: boolean };
const blank = { current: '', next: '', confirmation: '' };

export function AccountSettings({ user, updated, expired, savingChanged }: {
  user: AccountUser; updated: (user: AccountUser) => void; expired: () => void; savingChanged: (saving: boolean) => void;
}) {
  const { request, demo } = useWorkspaceData();
  const [name, setName] = useState(user.name);
  const [password, setPassword] = useState(blank);
  const [saving, setSaving] = useState<Form | null>(null);
  const [notices, setNotices] = useState<Partial<Record<Form, Notice>>>({});
  const sending = useRef(false);
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => { heading.current?.focus(); }, []);
  const dirty = name !== user.name || Object.values(password).some(Boolean);
  useDraftGuard(dirty, !!saving, () => { setName(user.name); setPassword(blank); });

  function notify(form: Form, text: string, error = true) {
    setNotices(previous => ({ ...previous, [form]: { text, error } }));
  }
  function feedback(form: Form) {
    const notice = notices[form];
    return notice?.text && <p role={notice.error ? 'alert' : 'status'} className={notice.error ? styles.error : styles.success}>{notice.text}</p>;
  }
  function onPassword(key: keyof typeof blank, value: string) {
    setPassword(previous => ({ ...previous, [key]: value }));
    notify('password', '');
  }
  async function submit(event: FormEvent, form: Form) {
    event.preventDefault();
    if (demo || sending.current) return;
    const profile = form === 'profile';
    const cleaned = displayName(name);
    if (profile && !cleaned) return notify(form, '表示名は空白だけを避け、制御文字を含めず1〜50文字で入力してください。');
    if (!profile) {
      const issue = passwordError(password.current, password.next);
      if (issue) return notify(form, issue);
      if (password.next !== password.confirmation) return notify(form, '新しいパスワードと確認用の入力が一致しません。');
    }
    const session = () => request<{ user: AccountUser } | null>('auth/get-session');
    sending.current = true;
    setSaving(form);
    savingChanged(true);
    notify(form, '');
    let sent = false;
    let saved = false;
    try {
      // 別タブでログイン先が変わっていたら、古い画面から更新しない。
      if ((await session())?.user.id !== user.id) return expired();
      sent = true;
      const result = profile
        ? await request<{ ok: boolean }>('auth/update-user', undefined, { name: cleaned })
        : await request<{ ok: boolean }>('auth/change-password', undefined,
          { currentPassword: password.current, newPassword: password.next });
      if (result.ok !== true) throw new Error();
      saved = true;
      const latest = await session();
      if (!latest || latest.user.id !== user.id) return expired();
      if (profile) {
        setName(latest.user.name);
        updated(latest.user);
        notify(form, '表示名を保存しました。', false);
      } else notify(form, 'パスワードを変更しました。他の端末からはログアウトしました。', false);
    } catch (error) {
      if (saved) {
        notify(form, '変更は完了しました。ログイン状態を確認できないため、再送せず画面を再読み込みしてください。');
        return;
      }
      if (error instanceof ApiError && error.status === 401) return expired();
      if (sent && resultUnknown(error)) {
        notify(form, profile ? '保存結果を確認できません。再読み込みして表示名を確認してください。'
          : '変更結果を確認できません。再送せず、新しいパスワードでログインできるか確認してください。');
      } else if (error instanceof ApiError && error.status === 429) notify(form, '操作が続いています。少し待ってから再度お試しください。');
      else if (error instanceof ApiError && error.code === 'INVALID_PASSWORD') notify(form, '現在のパスワードが正しくありません。');
      else notify(form, '変更できませんでした。通信状態と入力内容を確認してください。');
    } finally {
      if (!profile) setPassword(blank);
      sending.current = false;
      setSaving(null);
      savingChanged(false);
    }
  }

  return <section className={team.page} aria-labelledby="account-title">
    <div className={team.heading}><div className={account.title}>
      <h2 id="account-title" ref={heading} tabIndex={-1}>アカウント設定</h2>
      <p>表示名とパスワードを管理できます。</p>
    </div></div>
    <section className={team.section} aria-labelledby="profile-title">
      <h3 id="profile-title">プロフィール</h3>
      <form className={account.profile} onSubmit={event => submit(event, 'profile')}>
        <Initials name={user.name} />
        <div className={styles.editField}>
          <label htmlFor="account-name">表示名</label>
          <input id="account-name" autoComplete="name" required value={name} disabled={!!saving}
            onChange={event => { setName(event.target.value); notify('profile', ''); }} />
        </div>
        <button className={styles.primary} disabled={!!saving || name === user.name}>{saving === 'profile' ? '保存中…' : '変更を保存'}</button>
      </form>
      {feedback('profile')}
    </section>
    <section className={team.section} aria-labelledby="info-title">
      <h3 id="info-title">アカウント情報</h3>
      <div className={account.email}><span className={team.help}>メールアドレス</span><p>{user.email}</p></div>
    </section>
    <section className={team.section} aria-labelledby="security-title">
      <h3 id="security-title">セキュリティ</h3>
      <form className={account.security} onSubmit={event => submit(event, 'password')}>
        <div className={styles.editField}>
          <label htmlFor="current-password">現在のパスワード</label>
          <input id="current-password" type="password" autoComplete="current-password" required disabled={!!saving}
            value={password.current} onChange={event => onPassword('current', event.target.value)} />
        </div>
        <div className={styles.editField}>
          <label htmlFor="new-password">新しいパスワード（8〜128文字）</label>
          <input id="new-password" type="password" autoComplete="new-password" required disabled={!!saving}
            value={password.next} onChange={event => onPassword('next', event.target.value)} />
        </div>
        <div className={styles.editField}>
          <label htmlFor="confirm-password">新しいパスワードの確認</label>
          <input id="confirm-password" type="password" autoComplete="new-password" required disabled={!!saving}
            value={password.confirmation} onChange={event => onPassword('confirmation', event.target.value)} />
        </div>
        <p className={team.help}>変更すると、他の端末からはログアウトします。</p>
        <button className={styles.primary} disabled={!!saving}>{saving === 'password' ? '変更中…' : 'パスワードを変更'}</button>
        {feedback('password')}
      </form>
    </section>
  </section>;
}
