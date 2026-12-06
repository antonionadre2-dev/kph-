import test from 'node:test';
import assert from 'node:assert/strict';
import { createInvoicePaymentCodeSender, type InvoicePaymentCodeMessage } from '../server/invoice-payment-code-email.ts';

const now = Date.parse('2026-12-06T12:00:00Z');
const code: InvoicePaymentCodeMessage = { email: 'customer@example.test', code: '123456', challengeId: 'a'.repeat(48), expiresAt: now + 600_000, invoiceId: 'TEST-R-2026-0001', mode: 'test' };
function fixture(extra: any = {}) {
  const sent: any[] = [], resolved: any[] = [];
  const settings = { mode: 'test' as const, sender: 'Kraken PFM <kai@krakenpfm.ch>', origin: 'https://kraken-preview.example.test', allowedTestRecipients: [code.email], clock: () => now,
    resolveLanguage: async input => { resolved.push(input); return 'es'; }, sendEmail: async message => { sent.push(message); return { id: 'provider-fixture' }; }, ...extra };
  return { send: createInvoicePaymentCodeSender(settings), sent, resolved, settings };
}

test('security codes render the persisted communication language, Kraken identity and Zurich expiry in all six locales', async () => {
  const titles = { de: 'Ihre Rechnung sicher öffnen.', en: 'Open your invoice securely.', es: 'Abra su factura con seguridad.', pt: 'Abra a sua fatura em segurança.', it: 'Apra la sua fattura in sicurezza.', fr: 'Ouvrez votre facture en toute sécurité.' };
  for (const [language, title] of Object.entries(titles)) {
    const f = fixture({ resolveLanguage: async () => language }); await f.send(code);
    assert.equal(f.sent.length, 1); const message = f.sent[0];
    assert.equal(message.from, f.settings.sender); assert.equal(message.to, code.email); assert.equal(message.replyTo, 'kai@krakenpfm.ch');
    assert.equal(message.headers['Content-Language'], language); assert.ok(message.text.includes(title)); assert.ok(message.html.includes(title));
    assert.ok(message.text.includes(code.code)); assert.ok(message.text.includes('13:10')); assert.match(message.html, /https:\/\/krakenpfm\.ch\/kraken-emails\/assets\/kraken-logo\.png/);
    assert.ok(message.subject.startsWith('Kraken · ')); assert.ok(!message.subject.includes(code.code));
    assert.ok(!message.html.includes(code.challengeId)); assert.ok(!message.text.includes(code.invoiceId)); assert.doesNotMatch(message.html, /firebaseapp|vivid-kite|<svg|<script|https:\/\/attacker/);
  }
});

test('one challenge uses one deterministic provider idempotency key and never leaks its code in headers', async () => {
  const f = fixture(); await f.send(code); await f.send(code);
  assert.equal(f.sent.length, 2, 'transport adapter gets explicit calls only; provider key deduplicates a repeated callback');
  assert.equal(f.sent[0].idempotencyKey, f.sent[1].idempotencyKey); assert.match(f.sent[0].idempotencyKey, /^kraken-invoice-code:test:[a-f0-9]{64}$/);
  assert.ok(!JSON.stringify(f.sent[0].headers).includes(code.code));
  assert.deepEqual(f.resolved[0], { invoiceId: code.invoiceId, email: code.email, mode: 'test' });
});

test('TEST cannot send to an unlisted real recipient or use a LIVE invoice, mode or invalid code', async () => {
  const f = fixture();
  for (const change of [{ email: 'other@example.test' }, { invoiceId: 'R-2026-0001' }, { mode: 'live' }, { code: '12345' }, { code: '123456\rBcc:x' }, { expiresAt: now }, { expiresAt: now + 600_001 }, { challengeId: '../secret' }])
    await assert.rejects(f.send({ ...code, ...change } as any));
  assert.equal(f.sent.length, 0); assert.equal(f.resolved.length, 0);
  assert.throws(() => fixture({ allowedTestRecipients: [] }), { code: 'INVOICE_PAYMENT_CODE_TEST_RECIPIENTS_REQUIRED' });
  assert.throws(() => fixture({ allowedTestRecipients: ['invalid'] }), { code: 'INVOICE_PAYMENT_CODE_TEST_RECIPIENTS_REQUIRED' });
});

test('server language/eligibility failures and a code that expires during preparation never reach the provider', async () => {
  for (const resolveLanguage of [async () => { throw Error('Changed canonical invoice'); }, async () => 'unknown']) {
    const f = fixture({ resolveLanguage }); await assert.rejects(f.send(code), { code: 'INVOICE_PAYMENT_CODE_LANGUAGE_REQUIRED' }); assert.equal(f.sent.length, 0);
  }
  let time = now; const f = fixture({ clock: () => time, resolveLanguage: async () => { time = code.expiresAt; return 'de'; } });
  await assert.rejects(f.send(code), { code: 'INVOICE_PAYMENT_CODE_EXPIRED' }); assert.equal(f.sent.length, 0);
});

test('provider uncertainty and rejection are not retried or reported as successful delivery', async () => {
  for (const failure of [new Error('Synthetic timeout'), Object.assign(new Error('Rejected'), { definitelyNotSent: true })]) {
    let calls = 0; const f = fixture({ sendEmail: async () => { calls++; throw failure; } });
    await assert.rejects(f.send(code), error => error === failure); assert.equal(calls, 1);
  }
  const f = fixture({ sendEmail: async () => ({}) });
  await assert.rejects(f.send(code), { code: 'INVOICE_PAYMENT_CODE_DELIVERY_UNKNOWN', definitelyNotSent: false });
});

test('configuration requires a branded sender and safe configured origin; LIVE never borrows TEST mode', async () => {
  for (const change of [{ sender: 'Attacker <x@other.test>' }, { sender: 'Kraken <kai@krakenpfm.ch>\r\nBcc:x' }, { origin: 'http://krakenpfm.ch' }, { origin: 'https://user:pass@krakenpfm.ch/' }, { origin: 'https://krakenpfm.ch/extra' }])
    assert.throws(() => fixture(change), { code: 'INVOICE_PAYMENT_CODE_NOT_CONFIGURED' });
  const f = fixture({ mode: 'live', allowedTestRecipients: [] });
  await assert.rejects(f.send(code)); assert.equal(f.sent.length, 0);
  await f.send({ ...code, mode: 'live', invoiceId: 'R-2026-0001' }); assert.equal(f.sent.length, 1);
});

test('only TEST permits plain HTTP on loopback, with the same mandatory recipient allowlist',async()=>{
  for(const origin of ['http://127.0.0.1:4327','http://localhost:4327','http://[::1]:4327']){
    const f=fixture({origin});await f.send(code);assert.equal(f.sent.length,1);
    assert.throws(()=>fixture({origin,mode:'live'}),{code:'INVOICE_PAYMENT_CODE_NOT_CONFIGURED'});
  }
  assert.throws(()=>fixture({origin:'http://preview.example.test:4327'}),{code:'INVOICE_PAYMENT_CODE_NOT_CONFIGURED'});
  const duplicates=fixture({allowedTestRecipients:[code.email,code.email.toUpperCase()]});await duplicates.send(code);assert.equal(duplicates.sent.length,1);
});
