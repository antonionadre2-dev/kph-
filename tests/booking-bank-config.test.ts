import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { bookingBankTestNotices, bookingBankTransferReference, bookingInvoiceScorReference, captureBookingInvoiceBankSnapshot, normalizeBookingBankIban, parseBookingBankDetailsJson,
  readBookingBankConfiguration, validateBookingInvoiceBankSnapshot } from '../server/booking-bank-config.ts';
import { syntheticBookingBankConfiguration, syntheticBookingIban } from './helpers/booking-bank-fixture.ts';
import type { BookingBankConfigurationV2 } from '../src/invoicing/types.ts';
import { isExactBankMessage, isExactBankText } from '../src/invoicing/bank-message.ts';

test('private bank configuration is versioned, normalized and explicit about checksum versus ownership', () => {
  const input = syntheticBookingBankConfiguration();
  input.live!.bank.iban = input.live!.bank.iban.toLowerCase().match(/.{1,4}/g)!.join(' ');
  const parsed = parseBookingBankDetailsJson(JSON.stringify(input))!;
  assert.equal(parsed.version, 1); assert.equal(parsed.live!.bank.iban, syntheticBookingIban());
  assert.equal(Object.isFrozen(parsed.live!.bank), true); assert.equal(parsed.live!.bank.name, 'LOCAL TEST CREDITOR');
  assert.equal(parsed.live!.bank.bankName, 'SYNTHETIC TEST INSTITUTION');
  const snapshot = captureBookingInvoiceBankSnapshot(parsed, 'live', 'R-2026-0001')!;
  assert.equal(snapshot.source, 'owner_supplied'); assert.equal(snapshot.ibanChecksumValid, true); assert.equal(snapshot.ownershipVerified, false);
  assert.equal(snapshot.mode, 'live'); assert.equal(snapshot.paymentReferenceType, 'SCOR'); assert.equal(Object.isFrozen(snapshot.bank), true);
  assert.deepEqual(validateBookingInvoiceBankSnapshot(snapshot, 'R-2026-0001', 'live'), snapshot);
});

test('missing or invalid environment values disable only the optional bank configuration without leaking values in errors', () => {
  assert.deepEqual(readBookingBankConfiguration({}), { status: 'missing', configuration: null });
  assert.equal(parseBookingBankDetailsJson(''), null);
  const input = syntheticBookingBankConfiguration(), broken = JSON.stringify({ ...input, version: 2 });
  const result = readBookingBankConfiguration({ BOOKING_BANK_DETAILS_JSON: broken });
  assert.equal(result.status, 'invalid'); assert.equal(result.configuration, null);
  assert.equal(result.errorCode, 'BANK_CONFIGURATION_INVALID');
  for (const value of [broken, 'not-json', JSON.stringify({ version: 1 }), JSON.stringify({ ...input, ownershipVerified: true })]) {
    assert.throws(() => parseBookingBankDetailsJson(value), (error: any) => {
      assert.equal(String(error).includes(input.live!.bank.iban), false); assert.equal(String(error).includes(input.live!.bank.name), false); return true;
    });
  }
  assert.equal(readBookingBankConfiguration({ BOOKING_BANK_DETAILS_JSON: JSON.stringify(input) }).status, 'configured');
});

test('checksum and reference compatibility reject malformed, altered, non-domestic and QR-IBAN accounts', () => {
  for (const country of ['CH', 'LI'] as const) for (const seed of ['1', '123456789012', '777']) {
    assert.equal(normalizeBookingBankIban(syntheticBookingIban(seed, country)), syntheticBookingIban(seed, country));
  }
  const valid = syntheticBookingIban();
  for (const invalid of [valid.slice(0, -1) + (valid.endsWith('0') ? '1' : '0'), valid.slice(0, -1), valid + '0', 'DE' + valid.slice(2), valid + '<script>', null]) {
    assert.throws(() => normalizeBookingBankIban(invalid), { code: 'BANK_IBAN_INVALID' });
  }
  assert.throws(() => normalizeBookingBankIban(syntheticBookingIban('1', 'CH', '30000')), { code: 'BANK_IBAN_REFERENCE_UNSUPPORTED' });
});

test('mode-specific sources cannot inherit a LIVE account, collide or claim ownership verification', () => {
  const input = syntheticBookingBankConfiguration();
  const liveOnly = parseBookingBankDetailsJson(JSON.stringify({ version: 1, live: input.live }))!;
  assert.equal(captureBookingInvoiceBankSnapshot(liveOnly, 'test', 'TEST-R-2026-0001'), undefined);
  assert.throws(() => parseBookingBankDetailsJson(JSON.stringify({ version: 1, test: input.live })), { code: 'BANK_CONFIGURATION_SOURCE_INVALID' });
  const collision = structuredClone(input); collision.test!.bank.iban = collision.live!.bank.iban;
  assert.throws(() => parseBookingBankDetailsJson(JSON.stringify(collision)), { code: 'BANK_CONFIGURATION_MODE_COLLISION' });
  for (const patch of [{ ownershipVerified: true }, { unexpected: 'not accepted' }, { bank: { ...input.live!.bank, iban: 'invalid' } }]) {
    assert.throws(() => parseBookingBankDetailsJson(JSON.stringify({ version: 1, live: { ...input.live, ...patch } })));
  }
  assert.throws(() => captureBookingInvoiceBankSnapshot(liveOnly, 'live', 'TEST-R-2026-0001'), { code: 'BANK_REFERENCE_MODE_MISMATCH' });
});

test('SCOR references are uniquely invoice-bound, checksum valid and cannot be rebound to another invoice or mode', () => {
  const input = parseBookingBankDetailsJson(JSON.stringify(syntheticBookingBankConfiguration()))!;
  const references = new Set<string>();
  for (const number of ['R-2026-0001', 'R-2026-0002', 'TEST-R-2026-0001', 'R-2027-999999999']) {
    const reference = bookingInvoiceScorReference(number); references.add(reference);
    const expanded = (reference.slice(4) + reference.slice(0, 4)).replace(/[A-Z]/g, letter => String(letter.charCodeAt(0) - 55));
    assert.equal(BigInt(expanded) % 97n, 1n); assert.ok(reference.length <= 25);
  }
  assert.equal(references.size, 4);
  const snapshot = captureBookingInvoiceBankSnapshot(input, 'live', 'R-2026-0001')!;
  assert.throws(() => validateBookingInvoiceBankSnapshot(snapshot, 'R-2026-0002', 'live'), { code: 'BANK_SNAPSHOT_INVALID' });
  assert.throws(() => validateBookingInvoiceBankSnapshot({ ...snapshot, ownershipVerified: true }, 'R-2026-0001', 'live'), { code: 'BANK_SNAPSHOT_INVALID' });
  assert.throws(() => bookingInvoiceScorReference('../another'), { code: 'BANK_REFERENCE_INVALID' });
});

function syntheticMessageConfiguration(): BookingBankConfigurationV2 {
  const v1 = syntheticBookingBankConfiguration();
  return { version: 2,
    live: { source: 'owner_supplied', bank: { ...v1.live!.bank, name: 'SYNTHETIC ROUTING HOLDER',
      street: 'Fixture gatve', houseNumber: '1', postalCode: 'LT-00000', city: 'Synthetic', country: 'LT' },
      paymentReferenceType: 'NON', paymentMessage: 'SYNTHETIC LIVE BENEFICIARY, CH' },
    test: { source: 'test_fixture', bank: { ...v1.test!.bank }, paymentReferenceType: 'NON',
      paymentMessage: 'DO NOT USE FOR PAYMENT' } };
}

test('v1 serialized snapshot remains byte-for-byte stable and does not inherit NON fields', () => {
  const snapshot = captureBookingInvoiceBankSnapshot(syntheticBookingBankConfiguration(), 'live', 'R-2026-0001')!;
  // Legacy synthetic fixture only; no owner bank details or environment reads.
  const legacy = '{"version":1,"mode":"live","source":"owner_supplied","bank":{"name":"LOCAL TEST CREDITOR","bankName":"SYNTHETIC TEST INSTITUTION","street":"Fixtureweg","houseNumber":"1","postalCode":"8203","city":"Synthetic","country":"CH","iban":"CH0900000000000000001"},"ownershipVerified":false,"ibanChecksumValid":true,"paymentReference":"RF55R20260001","paymentReferenceType":"SCOR"}';
  assert.equal(JSON.stringify(snapshot), legacy);
  assert.equal(JSON.stringify(validateBookingInvoiceBankSnapshot(JSON.parse(legacy), 'R-2026-0001', 'live')), legacy);
  assert.equal(createHash('sha256').update(JSON.stringify(snapshot)).digest('hex'), 'c0dd9d88b1189b8bb0c128a23e77993bc5a14ef97851d9fdf93e03632d6cfcb9');
  for (const extra of [{ paymentMessage: 'unexpected' }, { invoiceNumber: 'R-2026-0001' }]) {
    assert.throws(() => validateBookingInvoiceBankSnapshot({ ...snapshot, ...extra }, 'R-2026-0001', 'live'));
  }
  const oldCountry = syntheticBookingBankConfiguration(); oldCountry.live!.bank.country = 'LT' as never;
  assert.throws(() => parseBookingBankDetailsJson(JSON.stringify(oldCountry)));
});

test('explicit v2 accepts a structured LT creditor with ordinary CH IBAN and freezes exact NON instructions', () => {
  const input = syntheticMessageConfiguration();
  const parsed = parseBookingBankDetailsJson(JSON.stringify(input))!;
  assert.equal(parsed.version, 2); assert.equal(parsed.live!.bank.country, 'LT');
  const live = captureBookingInvoiceBankSnapshot(parsed, 'live', 'R-2026-0001')!;
  const fixture = captureBookingInvoiceBankSnapshot(parsed, 'test', 'TEST-R-2026-0001')!;
  assert.equal(live.version, 2); assert.equal(live.paymentReferenceType, 'NON'); assert.equal(live.paymentReference, '');
  if (live.version !== 2 || fixture.version !== 2) return assert.fail('explicit v2 snapshots required');
  assert.equal(live.paymentMessage, input.live!.paymentMessage); assert.equal(live.invoiceNumber, 'R-2026-0001');
  assert.equal(fixture.paymentMessage, input.test!.paymentMessage); assert.notEqual(fixture.bank.iban, live.bank.iban);
  assert.equal(live.ownershipVerified, false); assert.equal(live.ibanChecksumValid, true);
  for (const item of [parsed, parsed.live, parsed.live!.bank, live, live.bank]) assert.equal(Object.isFrozen(item), true);
  assert.deepEqual(validateBookingInvoiceBankSnapshot(live, 'R-2026-0001', 'live'), live);
  input.live!.paymentMessage = 'changed config'; input.live!.bank.name = 'changed holder';
  assert.equal(live.paymentMessage, 'SYNTHETIC LIVE BENEFICIARY, CH'); assert.equal(live.bank.name, 'SYNTHETIC ROUTING HOLDER');
});

test('mandatory NON message is preserved exactly, including supported SIX characters and boundary length', () => {
  const exact = '  Fixture École ŒœŠšŸŽž€, CH  ';
  for (const message of [exact, 'x'.repeat(140)]) {
    const input = syntheticMessageConfiguration(); input.live!.paymentMessage = message;
    const parsed = parseBookingBankDetailsJson(JSON.stringify(input))!;
    const snapshot = captureBookingInvoiceBankSnapshot(parsed, 'live', 'R-2026-0001')!;
    if (snapshot.version !== 2) return assert.fail('v2 required');
    assert.equal(snapshot.paymentMessage, message);
    const restored = validateBookingInvoiceBankSnapshot(JSON.parse(JSON.stringify(snapshot)), 'R-2026-0001', 'live');
    assert.equal(restored.version === 2 && restored.paymentMessage, message);
    assert.equal(snapshot.paymentMessage.includes(snapshot.invoiceNumber), false);
  }
});

test('v2 rejects blank, long, control, combining and unsupported routing messages without returning their values', () => {
  for (const message of ['', '  ', 'x'.repeat(141), 'fixture\rmessage', 'fixture\nmessage', 'fixture\tmessage',
    'fixture\u0000', 'fixture🙂', 'fixture\u200b', 'e\u0301', '“fixture”', 'fixture\u0180', 'ȘșȚț', 'Łódź', null, 100]) {
    const input = syntheticMessageConfiguration(); input.live!.paymentMessage = message as string;
    const result = readBookingBankConfiguration({ BOOKING_BANK_DETAILS_JSON: JSON.stringify(input) });
    assert.equal(result.status, 'invalid'); assert.equal(result.configuration, null); assert.equal(result.errorCode, 'BANK_PAYMENT_MESSAGE_INVALID');
    assert.deepEqual(Object.keys(result).sort(), ['configuration', 'errorCode', 'status']);
  }
});

test('v2 enforces reviewed creditor countries and SIX structured-address limits without widening IBAN support', () => {
  for (const country of ['CH', 'LI', 'LT'] as const) {
    const input = syntheticMessageConfiguration(); input.live!.bank.country = country;
    assert.equal(parseBookingBankDetailsJson(JSON.stringify(input))!.live!.bank.country, country);
  }
  for (const patch of [{ country: 'ZZ' }, { country: 'LTT' }, { country: 'US' }, { postalCode: '' }, { postalCode: 'x'.repeat(17) },
    { name: 'x'.repeat(71) }, { street: 'x'.repeat(71) }, { houseNumber: 'x'.repeat(17) }, { city: 'x'.repeat(36) },
    { city: 'Fixture\nCity' }, { name: 'Fixture🙂' }, { iban: 'LT' + syntheticBookingIban().slice(2) },
    { iban: syntheticBookingIban('1', 'CH', '30000') }, { ultimateCreditor: 'unsupported' }]) {
    const input = syntheticMessageConfiguration(); Object.assign(input.live!.bank, patch);
    assert.throws(() => parseBookingBankDetailsJson(JSON.stringify(input)));
  }
  const limits = syntheticMessageConfiguration();
  Object.assign(limits.live!.bank, { name: 'x'.repeat(70), street: 'x'.repeat(70), houseNumber: 'x'.repeat(16), postalCode: 'x'.repeat(16), city: 'x'.repeat(35) });
  assert.equal(parseBookingBankDetailsJson(JSON.stringify(limits))!.version, 2);
});

test('v2 NON remains invoice/mode-bound and rejects mixed-version, structured-reference and ownership claims', () => {
  const input = syntheticMessageConfiguration();
  const snapshot = captureBookingInvoiceBankSnapshot(input, 'live', 'R-2026-0001')!;
  assert.throws(() => validateBookingInvoiceBankSnapshot(snapshot, 'R-2026-0002', 'live'), { code: 'BANK_SNAPSHOT_INVALID' });
  for (const patch of [{ paymentReference: 'RF55R20260001' }, { paymentReferenceType: 'SCOR' }, { paymentReferenceType: 'QRR' },
    { invoiceNumber: 'R-2026-0002' }, { mode: 'test' }, { ownershipVerified: true }, { ibanChecksumValid: false }, { version: 3 }]) {
    assert.throws(() => validateBookingInvoiceBankSnapshot({ ...snapshot, ...patch }, 'R-2026-0001', 'live'));
  }
  for (const patch of [{ paymentReferenceType: 'SCOR' }, { paymentReferenceType: undefined }, { paymentMessage: undefined }, { paymentReference: '' }]) {
    assert.throws(() => parseBookingBankDetailsJson(JSON.stringify({ version: 2, live: { ...input.live, ...patch } })));
  }
  assert.throws(() => parseBookingBankDetailsJson(JSON.stringify({ version: 1, live: input.live })));
  assert.throws(() => parseBookingBankDetailsJson(JSON.stringify({ version: 2, test: input.live })), { code: 'BANK_CONFIGURATION_SOURCE_INVALID' });
  const collision = syntheticMessageConfiguration(); collision.test!.bank.iban = collision.live!.bank.iban;
  assert.throws(() => parseBookingBankDetailsJson(JSON.stringify(collision)), { code: 'BANK_CONFIGURATION_MODE_COLLISION' });
  const testOnly = parseBookingBankDetailsJson(JSON.stringify({ version: 2, test: input.test }))!;
  assert.equal(captureBookingInvoiceBankSnapshot(testOnly, 'live', 'R-2026-0001'), undefined);
  assert.throws(() => captureBookingInvoiceBankSnapshot(input, 'test', 'R-2026-0001'), { code: 'BANK_REFERENCE_MODE_MISMATCH' });
  assert.throws(() => captureBookingInvoiceBankSnapshot(input, 'live', '../another'), { code: 'BANK_REFERENCE_INVALID' });
});

test('bank transfer instruction is the validated SCOR reference or exact NON message without treating it as a unique match', () => {
  const v1 = captureBookingInvoiceBankSnapshot(syntheticBookingBankConfiguration(), 'live', 'R-2026-0001')!;
  assert.equal(bookingBankTransferReference(validateBookingInvoiceBankSnapshot(v1, 'R-2026-0001', 'live')), 'RF55R20260001');
  const input = syntheticMessageConfiguration(); input.live!.paymentMessage = '  EXACT FIXTURE, CH  ';
  const messages = ['R-2026-0001', 'R-2026-0002'].map(number => {
    const snapshot = captureBookingInvoiceBankSnapshot(input, 'live', number)!;
    return bookingBankTransferReference(validateBookingInvoiceBankSnapshot(snapshot, number, 'live'));
  });
  assert.deepEqual(messages, ['  EXACT FIXTURE, CH  ', '  EXACT FIXTURE, CH  ']);
});

test('v2 TEST requires an exact official SIX zero-amount notice and never accepts a LIVE routing message', () => {
  assert.equal(Object.isFrozen(bookingBankTestNotices), true);
  for (const notice of Object.values(bookingBankTestNotices)) {
    const input = syntheticMessageConfiguration(); input.test!.paymentMessage = notice;
    const parsed = parseBookingBankDetailsJson(JSON.stringify(input))!;
    const snapshot = captureBookingInvoiceBankSnapshot(parsed, 'test', 'TEST-R-2026-0001')!;
    if (snapshot.version !== 2) return assert.fail('v2 required');
    assert.equal(snapshot.paymentMessage, notice);
    assert.equal(bookingBankTransferReference(validateBookingInvoiceBankSnapshot(snapshot, 'TEST-R-2026-0001', 'test')), notice);
    for (const changed of [notice.toLowerCase(), ' ' + notice, notice + ' ', notice + ' TEST-R-2026-0001']) {
      assert.throws(() => validateBookingInvoiceBankSnapshot({ ...snapshot, paymentMessage: changed }, 'TEST-R-2026-0001', 'test'), { code: 'BANK_TEST_MESSAGE_REQUIRED' });
    }
  }
  const input = syntheticMessageConfiguration(); input.test!.paymentMessage = input.live!.paymentMessage;
  const result = readBookingBankConfiguration({ BOOKING_BANK_DETAILS_JSON: JSON.stringify(input) });
  assert.deepEqual(result, { status: 'invalid', configuration: null, errorCode: 'BANK_TEST_MESSAGE_REQUIRED' });
  // Synthetic LIVE data can still exercise exact bank instructions locally.
  const liveOnly = parseBookingBankDetailsJson(JSON.stringify({ version: 2, live: input.live }))!;
  assert.equal(liveOnly.version, 2);
});

test('v2 rejects QR-only glyphs before invoicing when current PDF Helvetica cannot reproduce them exactly', () => {
  for (const supported of ['Exact Äéñà, CH', 'ŒœŠšŸŽž€', '\u00a0Fixture\u00a0']) {
    assert.equal(isExactBankText(supported), true); assert.equal(isExactBankMessage(supported), true);
    const input = syntheticMessageConfiguration(); input.live!.paymentMessage = supported;
    const snapshot = captureBookingInvoiceBankSnapshot(input, 'live', 'R-2026-0001')!;
    assert.equal(bookingBankTransferReference(validateBookingInvoiceBankSnapshot(snapshot, 'R-2026-0001', 'live')), supported);
  }
  const fields = ['name', 'bankName', 'street', 'houseNumber', 'postalCode', 'city'] as const;
  for (const unsupported of ['ȘșȚț', 'Łódź', 'Ā', 'e\u0301', '\u212b', '\u202f']) {
    assert.equal(isExactBankText(unsupported), false); assert.equal(isExactBankMessage(unsupported), false);
    const input = syntheticMessageConfiguration(); input.live!.paymentMessage = unsupported;
    assert.throws(() => parseBookingBankDetailsJson(JSON.stringify(input)), { code: 'BANK_PAYMENT_MESSAGE_INVALID' });
    for (const field of fields) {
      const accountInput = syntheticMessageConfiguration(); accountInput.live!.bank[field] = unsupported;
      assert.throws(() => parseBookingBankDetailsJson(JSON.stringify(accountInput)), { code: 'BANK_CONFIGURATION_INVALID' });
      const valid = captureBookingInvoiceBankSnapshot(syntheticMessageConfiguration(), 'live', 'R-2026-0001')!;
      assert.throws(() => validateBookingInvoiceBankSnapshot({ ...valid, bank: { ...valid.bank, [field]: unsupported } }, 'R-2026-0001', 'live'), { code: 'BANK_CONFIGURATION_INVALID' });
    }
  }
});
