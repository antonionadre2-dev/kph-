/** Local fixture only; this entry and its synthetic sessions never enter App.tsx. */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { I18nProvider, useTranslation } from '../../i18n';
import DashboardShell from '../../components/account/DashboardShell';
import InvoiceTestPanel from '../../components/account/InvoiceTestPanel';
import { createInvoiceTestClient } from '../../src/invoicing/test-client';
import type { Actor, Invoice, Locale } from '../../integrations/invoices-test/shared/invoice';
import type { DashboardData, Gateway } from '../../src/dashboard/types';
import '../../src/styles/fonts.css';
import './review.css';

const sessions = {
  customer: { uid: 'TEST-customer-a', token: 'TEST-review-customer', name: 'Alex TEST' },
  other: { uid: 'TEST-customer-b', token: 'TEST-review-other', name: 'Robin TEST' },
  owner: { uid: 'TEST-local-owner', token: 'TEST-review-owner', name: 'Kraken TEST' },
};
const unavailable = async () => { throw new Error('LOCAL_REVIEW_SERVICE_ACTION_DISABLED'); };
function InvoiceReview() {
  const { language, setLanguage } = useTranslation();
  const locale = language as Locale;
  const [selected, setSelected] = useState<keyof typeof sessions>('customer');
  const [actor, setActor] = useState<Actor | null>(null), [invoices, setInvoices] = useState<Invoice[]>([]);
  const [signedOut, setSignedOut] = useState(false), [loadedFor, setLoadedFor] = useState<object | null>(null);
  const [loading, setLoading] = useState(true), [error, setError] = useState(''), [notice, setNotice] = useState('');
  const [tab, setTab] = useState('invoices');
  const currentSession = useRef<keyof typeof sessions | null>(selected); currentSession.current = signedOut ? null : selected;
  const lifetime = useRef<object | null>(null);
  const generation = useRef(0);
  const session = sessions[selected];
  const client = useMemo(() => {
    const instance = createInvoiceTestClient({ uid: session.uid, origin: location.origin,
    identity: () => lifetime.current === instance && currentSession.current === selected ? { uid: session.uid, getIdToken: async () => session.token } : null,
    prepareMutation: async () => { if (currentSession.current !== selected) throw new Error('SESSION_CHANGED'); },
    });
    return instance;
  }, [selected, signedOut]);
  // Assign the retained instance after useMemo: React Strict Mode may evaluate
  // its factory twice and discard either result.
  lifetime.current = signedOut ? null : client;
  const visibleActor = loadedFor === client && !signedOut ? actor : null;
  const visibleInvoices = visibleActor ? invoices : [];
  async function refresh() {
    const ticket = ++generation.current;
    setLoading(true); setError('');
    try {
      const response = await fetch('/review/session', { cache: 'no-store', headers: { Authorization: 'Bearer ' + session.token } });
      if (!response.ok) throw new Error('LOCAL_SESSION_UNAVAILABLE');
      const identity = await response.json();
      const rows = await client.list();
      if (ticket !== generation.current || currentSession.current !== selected) return;
      setActor(identity.actor); setInvoices(rows); setLoadedFor(client);
    } catch (cause) { if (ticket === generation.current) setError(cause instanceof Error ? cause.message : 'LOCAL_REVIEW_UNAVAILABLE'); throw cause; }
    finally { if (ticket === generation.current) setLoading(false); }
  }
  useEffect(() => { setActor(null); setInvoices([]); setLoadedFor(null); setNotice(''); setTab(selected === 'owner' ? 'cash' : 'invoices'); if (!signedOut) void refresh().catch(() => {}); return () => { generation.current++; }; }, [selected, signedOut, client]);
  const data: DashboardData = { session: { uid: session.uid, role: visibleActor?.role === 'owner' ? 'admin' : 'customer', name: session.name, email: 'local-review@example.test', locale },
    customers: [{ id: session.uid, name: session.name, email: 'local-review@example.test', phone: '', locale, isTest: true }],
    properties: [], bookings: [], messages: [], audit: [] };
  const gateway = useMemo(() => ({ mode: 'demo', load: async () => data, saveProperty: unavailable, archiveProperty: unavailable,
    quote: unavailable, requestBooking: unavailable, checkout: unavailable, acceptProposal: unavailable, sendMessage: unavailable,
    updateProfile: unavailable, adminAction: unavailable, signOut: unavailable } as Gateway), [selected, locale]);
  const title = { de: 'Rechnungen', en: 'Invoices', es: 'Facturas', pt: 'Faturas', it: 'Fatture', fr: 'Factures' }[locale] || 'Rechnungen';
  const panel = <InvoiceTestPanel actor={visibleActor} invoices={visibleInvoices} locale={locale} loading={loading && !signedOut} error={error}
    allowManualPayment={visibleActor?.role === 'owner'} actions={{
      refresh,
      read: async id => { const fresh = await client.get(id); setInvoices(previous => previous.map(row => row.id === fresh.id ? fresh : row)); },
      download: async (id, kind, language) => {
        const blob = await client.download(id, kind, language);
        const url = URL.createObjectURL(blob), link = document.createElement('a');
        link.href = url; link.download = (invoices.find(row => row.id === id)?.number || 'TEST') + (kind === 'receipt' ? '-receipt' : '') + '.pdf';
        document.body.append(link); link.click(); link.remove(); setTimeout(() => URL.revokeObjectURL(url), 1000);
      },
      manualPayment: async (id, input) => {
        const paid = await client.manualPayment(id, input); setInvoices(previous => previous.map(row => row.id === paid.id ? paid : row)); await refresh();
        setNotice('Registro TEST guardado en el servidor local. No se ha realizado ninguna operación bancaria.');
      },
    }}/>;
  return <>
    <div className="invoice-review-controls"><strong>Kraken · revisión local TEST</strong>
      <label>Sesión simulada<select aria-label="Sesión de revisión" value={selected} onChange={event => { setSelected(event.target.value as keyof typeof sessions); setSignedOut(false); }}><option value="customer">Cliente A</option><option value="other">Cliente B</option><option value="owner">Propietario</option></select></label>
      <label>Idioma<select aria-label="Idioma de revisión" value={locale} onChange={event => setLanguage(event.target.value as Locale)}>{['de', 'en', 'es', 'pt', 'it', 'fr'].map(value => <option key={value}>{value}</option>)}</select></label>
    </div>
    <p className="invoice-review-warning">Datos ficticios. Sin Firebase, Payrexx ni correo reales. Banco de ejemplo: los PDF son TEST y el QR de CHF 0.00 no sirve para pagar.</p>
    {signedOut && <button type="button" onClick={() => setSignedOut(false)}>Volver a la sesión TEST</button>}
    {notice && <p className="invoice-review-notice" role="status">{notice}</p>}
    <div className="kr-account invoice-review-account"><DashboardShell data={data} gateway={gateway} tab={tab} admin={visibleActor?.role === 'owner'}
      onNavigate={path => setTab(new URL(path, location.origin).searchParams.get('tab') || (visibleActor?.role === 'owner' ? 'today' : 'home'))}
      onSignOut={async () => { generation.current++; currentSession.current = null; lifetime.current = null; setSignedOut(true); setLoadedFor(null); setActor(null); setInvoices([]); setNotice('Sesión TEST cerrada. No se ha cerrado ninguna cuenta real.'); }}
      refresh={refresh} notify={setNotice} invoiceSection={{ label: title, content: panel }}/></div>
  </>;
}
const initial = new URLSearchParams(location.search).get('lang') || location.pathname.split('/')[1];
const initialLanguage = ['de', 'en', 'es', 'pt', 'it', 'fr'].includes(initial || '') ? initial as Locale : undefined;
const root = createRoot(document.getElementById('invoice-review-root')!);
root.render(<React.StrictMode><I18nProvider initialLanguage={initialLanguage}><InvoiceReview/></I18nProvider></React.StrictMode>);
const hot = (import.meta as ImportMeta & { hot?: { dispose(callback: () => void): void } }).hot;
hot?.dispose(() => root.unmount());
