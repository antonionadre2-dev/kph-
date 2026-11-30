import test from 'node:test';
import assert from 'node:assert/strict';
import { bookingInvoiceScorReference, captureBookingInvoiceBankSnapshot, normalizeBookingBankIban, parseBookingBankDetailsJson,
  readBookingBankConfiguration, validateBookingInvoiceBankSnapshot } from '../server/booking-bank-config.ts';
import { syntheticBookingBankConfiguration, syntheticBookingIban } from './helpers/booking-bank-fixture.ts';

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
