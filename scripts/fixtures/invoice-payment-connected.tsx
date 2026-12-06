/** Browser-only controls for the dedicated loopback integration fixture. */
import { Fragment, useMemo, useState } from 'react';
import { createRoot } from 'react-dom/client';
import InvoicePaymentRouteView from '../../components/InvoicePaymentRouteView';
import { createInvoicePaymentClient } from '../../src/invoicing/payment-page-client';
import type { Locale } from '../../integrations/invoices-test/shared/invoice';

function ConnectedFixture() {
  const client = useMemo(() => createInvoicePaymentClient({ origin: window.location.origin, identity: () => null }), []);
  const [location, setLocation] = useState({ pathname: window.location.pathname, search: window.location.search, key: 0 });
  const [state, setState] = useState<any>(null), [providerUrl, setProviderUrl] = useState(''), [error, setError] = useState(''), [language, setLanguage] = useState<Locale>((window.location.pathname.split('/')[1] || 'es') as Locale);
  async function readAdapter() { const response = await fetch('/__test/state', { cache: 'no-store' }); setState(await response.json()); }
  async function simulate(status: string) {
    try { const response = await fetch('/__test/provider', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ status }) }); if (!response.ok) throw Error(); await readAdapter(); }
    catch { setError('No se pudo actualizar el proveedor ficticio.'); }
  }
  async function reset() {
    const response = await fetch('/__test/reset', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ language }) });
    if (!response.ok) return setError('No se pudo reiniciar la prueba local.');
    const next = await response.json(); window.location.assign(next.path);
  }
  function navigate(url: string) {
    setProviderUrl(url);
    // Simulates a return hint, not payment. The actual route must still query the server.
    window.history.replaceState(null, '', location.pathname + '?payment=success');
    setLocation(current => ({ ...current, search: '?payment=success', key: current.key + 1 }));
    void readAdapter();
  }
  return <>
    <style>{`@font-face{font-family:Manrope;src:url(/fonts/manrope-latin.8bd97e6bbbc1.woff2) format('woff2');font-weight:200 800;font-display:swap}.connected-test-controls{font:14px/1.5 system-ui,sans-serif;background:#fff0bd;color:#483300;padding:14px 18px;border-bottom:1px solid #bda253}.connected-test-controls strong{display:block}.connected-test-controls button,.connected-test-controls select{min-height:44px;padding:8px 12px;margin:6px 6px 0 0;border:1px solid #8b754c;border-radius:8px;background:white;color:#483300;font:600 13px system-ui;max-width:100%}.connected-test-controls p{margin:6px 0 0;overflow-wrap:anywhere}.connected-test-controls output{font-weight:800;letter-spacing:4px}.connected-test-controls summary{min-height:44px;cursor:pointer;display:flex;align-items:center}.connected-test-controls pre{white-space:pre-wrap;overflow-wrap:anywhere;max-width:100%}.connected-test-controls :focus-visible{outline:3px solid #08745d;outline-offset:3px}`}</style>
    <aside className="connected-test-controls" aria-label="Controles de prueba local">
      <strong>PRUEBA LOCAL · DATOS FICTICIOS · SIN CORREOS NI COBROS REALES</strong>
      <p>Se utilizan la página, el cliente y la API reales con adaptadores locales de correo y proveedor.</p>
      <details><summary>Controles de la prueba</summary>
        <button type="button" onClick={() => void readAdapter()}>Leer código TEST del adaptador</button>
        {state?.code && <p>Código TEST del adaptador: <output aria-label="Código TEST del adaptador">{state.code}</output> · correo {state.codeLocale}</p>}
        <div><button type="button" onClick={() => void simulate('confirmed')}>Simular confirmación del proveedor</button><button type="button" onClick={() => void simulate('declined')}>Simular rechazo del proveedor</button><button type="button" onClick={() => void simulate('cancelled')}>Simular cancelación del proveedor</button></div>
        {state && <p>Proveedor ficticio: {state.provider}. Factura canónica: {state.canonicalStatus}. Creaciones: {state.checkoutCount}. Verificaciones: {state.reconcileCount}.</p>}
        {providerUrl && <p>Destino de pago validado: {providerUrl}. Solo se ha simulado el regreso; confirme el proveedor ficticio y pulse «Reintentar» en la página.</p>}
        <label>Idioma de la factura TEST <select value={language} onChange={event => setLanguage(event.target.value as Locale)}>{['de', 'en', 'es', 'pt', 'it', 'fr'].map(value => <option key={value} value={value}>{value.toUpperCase()}</option>)}</select></label><button type="button" onClick={() => void reset()}>Nueva factura TEST en este idioma</button>
        {state?.mailText && <details><summary>Correo preparado por el adaptador local</summary><pre>{state.mailText}</pre></details>}
        {error && <p role="alert">{error}</p>}
      </details>
    </aside>
    <Fragment key={location.key}><InvoicePaymentRouteView client={client} session={{ uid: null, loading: false, resolved: true }} pathname={location.pathname} search={location.search} navigate={navigate}/></Fragment>
  </>;
}
createRoot(document.getElementById('root')!).render(<ConnectedFixture/>);
