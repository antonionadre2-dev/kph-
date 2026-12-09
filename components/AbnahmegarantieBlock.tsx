import React from 'react';
import { CURRENT_APPOINTMENT_POLICY } from '../src/booking/appointmentPolicy.ts';
import { publicHref, routeLanguage } from '../src/routing/site-paths.ts';
import { HANDOVER_GUARANTEE_COPY } from './handover-guarantee.copy';
import './handover-guarantee.css';

export default function AbnahmegarantieBlock({ language, compact = false }: { language: string; compact?: boolean }) {
  const locale = routeLanguage(language) || 'de';
  const copy = HANDOVER_GUARANTEE_COPY[locale];
  const conditions = copy.conditions
    .replace('{handover}', String(CURRENT_APPOINTMENT_POLICY.handoverHours))
    .replace('{report}', String(CURRENT_APPOINTMENT_POLICY.handoverReportHours));

  return <div className="kr-handover-guarantee" data-handover-guarantee="">
    <h2 className="kr-guarantee-title">{copy.title}</h2>
    <p className="kr-guarantee-remedy">{copy.remedy}</p>
    <a href={publicHref('/terms#agb-9-2', locale)}>{copy.link}</a>
    {!compact && <>
      <p className="kr-guarantee-conditions">{conditions}</p>
      <p className="kr-guarantee-exclusions">{copy.hourly} {copy.exclusions}</p>
    </>}
  </div>;
}
