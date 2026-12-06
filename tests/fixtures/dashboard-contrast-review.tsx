/** Local-only visual fixture. No account, provider, transport or server imports. */
import {useEffect} from 'react';
import {createRoot} from 'react-dom/client';
import '../../src/styles/fonts.css';
import '../../components/account/dashboard.css';
import InvoicePanel, {type InvoicePanelRecord, type InvoicePaymentPresentation} from '../../components/account/InvoicePanel';
import {loadAccountLocale} from '../../components/account/account-locale';
import type {Actor, InvoiceStatus, Locale} from '../../integrations/invoices-test/shared/invoice';
import type {BookingInvoiceCashSummary} from '../../src/invoicing/types';

if(location.hostname!=='127.0.0.1'||!(import.meta as ImportMeta & {env?:{DEV?:boolean}}).env?.DEV){
  throw Error('LOCAL_DEVELOPMENT_CONTRAST_FIXTURE_REQUIRED');
}

const params=new URLSearchParams(location.search);
const language:Locale=params.get('lang')==='es'?'es':'de';
const role=params.get('role')==='customer'?'customer':'owner';
const states=['list','open','overdue','paid','void','partially_refunded','refunded','review','empty','error','loading','manual'] as const;
type ReviewState=typeof states[number];
const requested=params.get('state');
const state:ReviewState=states.includes(requested as ReviewState)?requested as ReviewState:'list';
const customerUid='local-contrast-TEST-customer';
const actor:Actor={uid:role==='owner'?'local-contrast-TEST-owner':customerUid,role};
const translated=(de:string,es:string):Record<Locale,string>=>({de,es,en:'LOCAL SYNTHETIC TEST',fr:'TEST LOCAL FICTIF',it:'TEST LOCALE FITTIZIO',pt:'TESTE LOCAL FICTICIO'});
const address={name:'TEST Anna Muster',street:'Testweg',houseNumber:'99',postalCode:'8203',city:'Schaffhausen',country:'CH'};
const ids:Record<InvoiceStatus|'review',string>={open:'TEST-R-2026-9901',overdue:'TEST-R-2026-9902',paid:'TEST-R-2026-9903',void:'TEST-R-2026-9904',partially_refunded:'TEST-R-2026-9905',refunded:'TEST-R-2026-9906',review:'TEST-R-2026-9907'};
const invoice=(status:InvoiceStatus|'review'):InvoicePanelRecord=>{
  const paid=['paid','partially_refunded','refunded'].includes(status);
  return{
    id:ids[status],number:ids[status],bookingId:'TEST-LOCAL-'+status.toUpperCase(),customerId:customerUid,locale:language,
    customer:{...address},serviceAddress:{...address},serviceName:translated('TEST · Endreinigung','TEST · Limpieza de fin de alquiler'),
    serviceDate:'2026-12-20T09:00:00+01:00',issuedAt:'2026-12-01T09:00:00+01:00',dueAt:status==='overdue'?'2026-12-05T09:00:00+01:00':'2026-12-18T09:00:00+01:00',
    currency:'CHF',lines:[{description:translated('Fiktive TEST-Reinigung, keine Bestellung','Limpieza ficticia TEST, sin encargo'),quantity:1,unitCents:45000,totalCents:45000}],
    totalCents:45000,status:status==='review'?'open':status,refundedCents:status==='refunded'?45000:status==='partially_refunded'?22500:0,
    test:true,bookingRevision:1,documentReady:true,receiptReady:paid,
    ...(paid?{payment:{id:'LOCAL-TEST-RECEIPT-'+status,amountCents:45000,method:'cash' as const,paidAt:'2026-12-06',source:'owner_manual' as const,recordedBy:'Antonio TEST',recordedAt:'2026-12-06T10:00:00+01:00'}}:{}),
    ...(status==='review'?{paymentReviewCode:'LOCAL_SYNTHETIC_REVIEW'}:{}),
    ...(status==='void'?{replacementInvoiceId:ids.open,voidReason:'LOCAL SYNTHETIC TEST'}:{}),
  };
};
const invoices=(['open','overdue','paid','void','partially_refunded','refunded','review'] as const).map(invoice);
const cashSummary:BookingInvoiceCashSummary={version:1,month:'2026-12',basis:'issued_at',currency:'CHF',mode:'test',generatedAt:'2026-12-06T12:00:00Z',invoiceIds:invoices.filter(row=>!row.paymentReviewCode).map(row=>row.id),totals:{receivedCents:67500,pendingCents:90000,overdueCents:45000,refundedCents:67500},excludedTest:0,excludedReview:1};
// Deliberately invalid IBAN and plain text image: neither is a bank instruction
// or a scannable QR. These values only exercise the actual presentation.
const bankMessage='TEST - DO NOT USE FOR PAYMENT';
const visualSvg='<svg xmlns="http://www.w3.org/2000/svg" width="220" height="220" viewBox="0 0 220 220"><rect width="220" height="220" fill="white"/><rect x="8" y="8" width="204" height="204" rx="8" fill="#f0f8fc" stroke="#05294b"/><text x="110" y="92" text-anchor="middle" font-family="sans-serif" font-size="22" fill="#05294b">TEST</text><text x="110" y="122" text-anchor="middle" font-family="sans-serif" font-size="14" fill="#05294b">NO QR CODE</text><text x="110" y="148" text-anchor="middle" font-family="sans-serif" font-size="14" fill="#05294b">NOT FOR PAYMENT</text></svg>';
const paymentDetails:Record<string,InvoicePaymentPresentation>=Object.fromEntries(invoices.map(row=>[row.id,{
  onlineAvailable:true,bankDetailsAuthorized:true,manualRecordingAllowed:true,manualMethods:['bank_transfer','cash','twint_direct'],manualReference:bankMessage,manualReferenceType:'NON',
  bank:{holder:'TEST FICTITIOUS BENEFICIARY',bankName:'LOCAL TEST - NO BANK ACCOUNT',iban:'CH00 TEST 0000 0000 0000 0',reference:bankMessage,referenceType:'NON'},
  qr:{svg:visualSvg,mode:'preview',amountCents:0},
} satisfies InvoicePaymentPresentation]));
const noop=async()=>{};
const blocked=async()=>{throw Error('LOCAL_VISUAL_REVIEW_ACTION_DISABLED');};
await loadAccountLocale(language);
document.documentElement.lang=language;

function Review(){
  useEffect(()=>{document.body.dataset.contrastReview='ready';document.body.dataset.contrastState=state;},[]);
  const detail=state==='manual'?'open':state;
  const selected=Object.hasOwn(ids,detail)?ids[detail as keyof typeof ids]:undefined;
  const text=language==='de'?{
    title:'LOKALER TEST · Fiktive Rechnungen · Keine Zahlungen',
    body:'Nur die echte Rechnungsoberfläche wird dargestellt. Bankdaten, Bild, Konten und Summen sind fiktiv. Alle Zahlungs- und Downloadaktionen sind deaktiviert.',
  }:{
    title:'TEST LOCAL · Facturas ficticias · Sin pagos',
    body:'Se muestra la interfaz real de facturas. Los datos bancarios, la imagen, las cuentas y los totales son ficticios. Las acciones de pago y descarga están desactivadas.',
  };
  return <>
    <aside className="contrast-fixture-note" aria-label={text.title}>
      <p><strong>{text.title}</strong></p><p>{text.body}</p>
      <nav aria-label={language==='de'?'Lokale Testzustände':'Estados de prueba locales'}>{states.map(value=><a key={value} href={'?lang='+language+'&role='+role+'&state='+value} aria-current={state===value?'page':undefined}>{value}</a>)}</nav>
    </aside>
    <main className="kr-account contrast-fixture-main" data-contrast-review="ready" data-contrast-state={state} data-contrast-role={role} lang={language}>
      <InvoicePanel actor={actor} environment="account" locale={language} invoices={state==='empty'?[]:invoices} initialInvoiceId={selected}
        cashSummary={state==='empty'?{...cashSummary,invoiceIds:[],totals:{receivedCents:0,pendingCents:0,overdueCents:0,refundedCents:0},excludedReview:0}:cashSummary} loading={state==='loading'} error={state==='error'} paymentDetails={paymentDetails} allowManualPayment={role==='owner'}
        actions={{read:noop,refresh:noop,download:blocked,checkout:blocked,manualPayment:blocked}}/>
    </main>
  </>;
}
createRoot(document.getElementById('root')!).render(<Review/>);
