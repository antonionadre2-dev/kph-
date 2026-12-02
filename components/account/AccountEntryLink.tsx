import React, { useEffect, useState } from 'react';
import { useOptionalAuth } from '../Auth';
import {normalizeAccountLocale} from './account-locale';
import { publicHref } from '../../src/routing/site-paths';
import { AccountButton } from './experience/AccountButton';
import './experience/auth.css';
import './account-entry.css';
import {myKrakenName} from '../../src/account/brand';
import {AccountLocaleBoundary} from './AccountLocaleBoundary';
import { homeText } from '../home/homeTranslations';

const greetings = { de: 'Hallo', en: 'Hello', es: 'Hola', pt: 'Olá', it: 'Ciao', fr: 'Bonjour' };

/** A neutral account entry works before session resolution without loading Firebase on public pages. */
export default function AccountEntryLink({ language, plain = false }: { language: string; plain?: boolean }) {
  const session = useOptionalAuth();
  const [enhanced, setEnhanced] = useState(false);
  useEffect(() => { setEnhanced(true); }, []);
  const locale = normalizeAccountLocale(language), account = myKrakenName(locale);
  const candidate = session?.user?.name.trim().split(/\s+/)[0];
  const firstName = candidate && !candidate.includes('@') ? candidate : '';
  const label = plain && !session?.user ? homeText(locale, 'Anmelden') : !plain && firstName ? `${greetings[locale]}, ${firstName}` : account;
  // The existing protected route resolves sign-in, verification and the visitor's own dashboard.
  const anchor=<a className={`kr-account-entry${plain ? ' kr-account-entry--plain' : ''}`} href={publicHref(plain && !session?.user ? '/login' : '/dashboard', locale)} aria-label={label === account ? account : `${label} · ${account}`} aria-busy={session?.loading || undefined}>
    <span className="kr-account-entry-icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7"><circle cx="12" cy="8" r="3.5"/><path d="M4.5 21v-2a7.5 7.5 0 0 1 15 0v2"/></svg></span>
    <span className="kr-account-entry-label">{label}</span>
  </a>;
  // The server has preloaded catalogues; a fresh browser has not. Hydration must
  // start from this exact same neutral link before either selects a boundary.
  if(plain || !enhanced)return anchor;
  const status=session?.loading?'loading':session?.user?'authenticated':session?.resolved===true?'guest':'unresolved';
  return <AccountLocaleBoundary language={locale} fallback={anchor}><div className="kr-account-entry-menu"><AccountButton locale={locale} status={status} name={firstName ? session?.user?.name : undefined}
    loginHref={publicHref('/login', locale)} registerHref={publicHref('/register', locale)}
    dashboardHref={publicHref('/dashboard', locale)} accountHref={publicHref('/dashboard?tab=account', locale)}
    onSignOut={session?.user ? session.logout : undefined}/></div></AccountLocaleBoundary>;
}
