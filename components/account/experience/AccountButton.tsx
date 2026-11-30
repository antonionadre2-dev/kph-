import { useEffect, useId, useRef, useState } from 'react';
import { authCopy } from './auth.copy';
import type { AccountButtonProps } from './auth.types';
import {myKrakenName} from '../../../src/account/brand';

/** A disclosure with ordinary links. It does not grant or infer account access. */
export function AccountButton({ locale, status, name, loginHref, registerHref,
  dashboardHref, accountHref, onSignOut }: AccountButtonProps) {
  const copy = authCopy[locale];
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const operation = useRef(0);
  const busyRef = useRef(false);
  const contentId = `${useId()}-account`;
  const firstName = name?.trim().split(/\s+/)[0] ?? '';
  const label = status === 'loading' ? copy.loadingSession : myKrakenName(locale);
  const initials = name?.trim().split(/\s+/).filter(Boolean).slice(0, 2)
    .map(part => Array.from(part)[0]).join('').toLocaleUpperCase(locale);

  useEffect(() => {
    operation.current += 1;
    busyRef.current = false;
    setBusy(false); setOpen(false); setError('');
  }, [status, name]);
  useEffect(() => () => { operation.current += 1; }, []);
  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => {
      if (event.target instanceof Node && !rootRef.current?.contains(event.target)) setOpen(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault(); setOpen(false); triggerRef.current?.focus();
      }
    };
    document.addEventListener('pointerdown', outside);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('keydown', escape);
    };
  }, [open]);

  async function signOut() {
    if (!onSignOut || busyRef.current) return;
    const request = ++operation.current;
    busyRef.current = true; setBusy(true); setError('');
    try {
      await onSignOut();
      if (request !== operation.current) return;
      const restoreFocus = rootRef.current?.contains(document.activeElement);
      setOpen(false);
      if (restoreFocus) triggerRef.current?.focus();
    } catch {
      if (request === operation.current) setError(copy.signOutError);
    } finally {
      if (request === operation.current) { busyRef.current = false; setBusy(false); }
    }
  }

  return <div className="kraken-account" ref={rootRef} lang={locale} data-account-state={status}
    onBlur={event => {
      if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
    }}>
    <button className="ka-account-trigger" type="button" ref={triggerRef}
      aria-expanded={open} aria-controls={contentId}
      aria-label={status === 'loading' ? copy.loadingSession : undefined}
      aria-busy={status === 'loading' || busy}
      disabled={status === 'loading'} onClick={() => setOpen(value => !value)}>
      <span className="ka-account-avatar" aria-hidden="true">
        {status === 'authenticated' && initials ? initials : (
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7"><circle cx="12" cy="8" r="3.5"/><path d="M4.5 21v-2a7.5 7.5 0 0 1 15 0v2"/></svg>
        )}
      </span>
      <span className="ka-account-label">{label}</span>
      <svg className="ka-chevron" aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.7"><path d="m5 7.5 5 5 5-5"/></svg>
    </button>
    {open && <div className="ka-account-popover" id={contentId}>
      <p className="ka-account-title">{status === 'authenticated' && firstName ? copy.greeting.replace('{name}',firstName) : myKrakenName(locale)}</p>
      {status === 'guest' && <p className="ka-account-description">{copy.guestText}</p>}
      <nav aria-label={myKrakenName(locale)} className="ka-account-links">
        {status === 'unresolved' ? <>
          <a className="ka-account-primary" href={loginHref}>{copy.signIn}</a>
          <a href={registerHref}>{copy.register}</a>
          <a href={dashboardHref}>{myKrakenName(locale)}</a>
        </> : status === 'guest' ? <>
          <a className="ka-account-primary" href={loginHref}>{copy.signIn}</a>
          <a href={registerHref}>{copy.register}</a>
        </> : <>
          <a className="ka-account-primary" href={dashboardHref}>{myKrakenName(locale)}</a>
          {accountHref && <a href={accountHref}>{copy.profile}</a>}
          {onSignOut && <button type="button" disabled={busy} onClick={() => { void signOut(); }}>
            {busy ? copy.working : copy.signOut}
          </button>}
        </>}
      </nav>
      {error && <p className="ka-account-error" role="alert">{error}</p>}
    </div>}
  </div>;
}

export default AccountButton;
