import React from 'react';
import { publicHref } from '../../src/routing/site-paths';
import { homeText, normalizeHomeLanguage } from '../home/homeTranslations';
import './account-entry.css';

/** Public navigation stays independent of the authenticated dashboard bundle. */
export default function AccountEntryLink({language, iconOnly=false, className=''}:{language:string;iconOnly?:boolean;className?:string}) {
  const label=homeText(normalizeHomeLanguage(language),'Mein Konto');
  return <a className={`kr-account-entry ${iconOnly?'kr-account-entry--icon':''} ${className}`} href={publicHref('/dashboard',language)} aria-label={label}>
    <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true"><circle cx="12" cy="12" r="9"/><circle cx="12" cy="9" r="3"/><path d="M5.5 18c.7-2.8 3-4 6.5-4s5.8 1.2 6.5 4"/></svg>
    {!iconOnly&&<span>{label}</span>}
  </a>;
}
