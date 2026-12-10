import {bookingText} from '../src/booking/uiCopy';
import {publicHref} from '../src/routing/site-paths';
import './calculator-payment-summary.css';
export interface SummaryPaymentBooking {confirmedAt?:number;payment:{model?:string;outstandingCents?:number;paymentDueAt?:string;amountPaidCents:number}}
/** AGB 4.1: before confirmation there is no deadline timestamp. Afterward the
 * server-owned paymentDueAt is displayed verbatim, never recalculated on read. */
export default function CalculatorPaymentSummary({language,amount,money,booking,amountLabel}:{language:string;amount:number|null;amountLabel?:string;money(cents:number):string;booking?:SummaryPaymentBooking|null}){
 const t=(key:string)=>bookingText(language,key),confirmed=!!booking?.confirmedAt;
 const deadline=booking?.payment.paymentDueAt,validDeadline=typeof deadline==='string'&&Number.isFinite(Date.parse(deadline));
 const outstanding=booking?.payment.outstandingCents;
 return <section className="kr-calc-payment-overview" aria-label={t('payTerms')}>
  <dl className="kr-calc-payment-details"><div><dt>{t(confirmed?'serviceAmount':'payToday')}</dt><dd>{confirmed?(amount===null?t('individual'):money(amount)):money(0)}</dd></div>
   <div><dt>{t(confirmed?'outstandingAmount':'payWhenConfirmed')}</dt><dd>{confirmed?(typeof outstanding==='number'?money(outstanding):'—'):(amountLabel||(amount===null?t('individual'):money(amount)))}</dd></div></dl>
  {!confirmed&&<p className="kr-calc-price-note">{t('payLinkAfter')}</p>}
  {confirmed&&validDeadline?<p className="kr-calc-price-note">{t('payBy')}: <time dateTime={deadline}>{new Intl.DateTimeFormat(language==='de'?'de-CH':language,{timeZone:'Europe/Zurich',dateStyle:'medium',timeStyle:'short'}).format(new Date(deadline))}</time> · Europe/Zurich</p>:<p className="kr-calc-price-note">{t('payRulePending')}</p>}
  <a className="kr-calc-contact-link" href={publicHref('/terms#agb-4-1',language)} target="_blank" rel="noopener noreferrer">{t('payTerms')}</a>
 </section>;
}
