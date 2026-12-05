import React from 'react';
import type { DashboardPreview } from '../../src/dashboard/preview-cache';
import {accountCompactLogoUrl} from './ui';
import { serviceName } from '../../src/booking/serviceNames';
import { accountLocale, accountText } from './copy';
import { shellText } from './dashboard-shell-copy';
import './dashboard.css';
import './dashboard-shell-updates.css';
import './mobile-shell.css';

/** A read-only preview is never a DashboardData object or a mutation authority. */
export default function DashboardSkeleton({language,preview=null}:{language:string;preview?:DashboardPreview|null}){
  const next=preview?.nextService,home=preview?.homes[0],start=next?.confirmedStart||next?.requestedStart;
  const validStart=start&&Number.isFinite(Date.parse(start));
  const date=validStart?new Intl.DateTimeFormat(accountLocale(language),{timeZone:'Europe/Zurich',day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'}).format(new Date(start!)):null;
  const loading=accountText(language,'loading');
  return <div className="kr-account" lang={accountLocale(language)}>
    <div className="customer-shell customer-area-shell account-skeleton with-invoices" data-dashboard-preview={preview?'cached':'empty'}>
      <header className="customer-header" aria-hidden="true">
        <div className="brand brand-light"><span className="account-brand-logo"><img src={accountCompactLogoUrl} alt="" width="160" height="160"/></span></div>
        <div className="customer-skeleton-header-nav">{Array.from({length:5},(_,index)=><span key={index}/>)}</div>
      </header>
      <main id="account-main" className="customer-content" aria-busy="true" tabIndex={-1}>
        <p className="sr-only" role="status" aria-live="polite">{preview?shellText(language,'updating'):loading}</p>
        <section className="customer-skeleton-hero">
          {preview?<><h1>{preview.name||loading}</h1><p>{shellText(language,'updating')}</p></>:<><h1 className="sr-only">{loading}</h1><span className="customer-skeleton-line short" aria-hidden="true"/><span className="customer-skeleton-line title" aria-hidden="true"/><span className="customer-skeleton-line" aria-hidden="true"/></>}
          <span className="customer-skeleton-cta" aria-hidden="true"/>
        </section>
        <div className="customer-skeleton-overview">
          <section className="customer-skeleton-card customer-skeleton-next">
            <h2>{shellText(language,'nextService')}</h2>
            {next?<><strong>{serviceName(language,next.service==='moveout'?'end':next.service)}</strong>{date&&<p>{date}</p>}</>:<><span className="customer-skeleton-line" aria-hidden="true"/><span className="customer-skeleton-line short" aria-hidden="true"/></>}
          </section>
          <div className="customer-skeleton-card customer-skeleton-steps" aria-hidden="true"><span className="customer-skeleton-line"/><span className="customer-skeleton-line short"/></div>
        </div>
        <h2 className="customer-skeleton-homes-title">{accountText(language,'properties')}</h2>
        <div className="customer-skeleton-homes">
          <section className="customer-skeleton-card customer-skeleton-home">{home?<><strong>{home.name}</strong><p>{home.city}</p></>:<><span className="customer-skeleton-line" aria-hidden="true"/><span className="customer-skeleton-line short" aria-hidden="true"/></>}</section>
          <div className="customer-skeleton-card customer-skeleton-add" aria-hidden="true"><span className="customer-skeleton-line short"/></div>
        </div>
      </main>
      <div className="customer-skeleton-bottom" aria-hidden="true"/>
    </div>
  </div>;
}
