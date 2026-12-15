'use client';

import { ChevronDown } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import styles from './connected-workspace.module.css';
import account from './account.module.css';

export type AccountUser = { id: string; name: string; email: string };

export function Initials({ name }: { name: string }) {
  const initials = name.trim().split(/\s+/).slice(0, 2).map(part => Array.from(part)[0]).join('') || 'S';
  return <span className={styles.avatar} aria-hidden="true">{initials}</span>;
}

export function AccountMenu({ user, disabled, settings, logout }: {
  user: AccountUser; disabled: boolean; settings?: () => void; logout: () => void;
}) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  function close() {
    setOpen(false);
    trigger.current?.focus();
  }
  useEffect(() => {
    if (!open) return;
    panel.current?.querySelector('button')?.focus();
    function outside(event: PointerEvent) {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    }
    document.addEventListener('pointerdown', outside);
    return () => document.removeEventListener('pointerdown', outside);
  }, [open]);

  return <div className={account.menu} ref={root}
    onBlur={event => { if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) setOpen(false); }}
    onKeyDown={event => { if (open && event.key === 'Escape') { event.preventDefault(); close(); } }}>
    <button ref={trigger} id="account-toggle" type="button" className={account.trigger} aria-expanded={open}
      aria-label={`アカウントメニュー、${user.name}`} aria-controls={open ? 'account-options' : undefined}
      disabled={disabled} onClick={() => setOpen(!open)}>
      <Initials name={user.name} /><span className={styles.accountName}>{user.name}</span>
      <ChevronDown size={16} aria-hidden="true" />
    </button>
    {open && <div className={account.options} id="account-options" ref={panel} role="group" aria-label="アカウント">
      <div><strong>{user.name}</strong><span>{user.email}</span></div>
      {settings && <button type="button" onClick={() => { close(); settings(); }}>アカウント設定</button>}
      <button type="button" onClick={() => { close(); logout(); }}>ログアウト</button>
    </div>}
  </div>;
}
