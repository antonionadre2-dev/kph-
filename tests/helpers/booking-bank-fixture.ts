import type { BookingBankConfigurationV1, BookingInvoiceBankAccount } from '../../src/invoicing/types.ts';

/** Synthetic checksum-valid accounts for isolated tests. Not bank/ownership data. */
export function syntheticBookingIban(seed = '1', country: 'CH' | 'LI' = 'CH', iid = '00000'): string {
  const body = iid + seed.padStart(12, '0');
  const expanded = (body + country + '00').replace(/[A-Z]/g, letter => String(letter.charCodeAt(0) - 55));
  return country + String(98n - BigInt(expanded) % 97n).padStart(2, '0') + body;
}
export function syntheticBookingBank(seed = '1'): BookingInvoiceBankAccount {
  return { name: 'LOCAL TEST CREDITOR', bankName: 'SYNTHETIC TEST INSTITUTION', street: 'Fixtureweg', houseNumber: '1',
    postalCode: '8203', city: 'Synthetic', country: 'CH', iban: syntheticBookingIban(seed) };
}
export function syntheticBookingBankConfiguration(seed = '1', testSeed = '2'): BookingBankConfigurationV1 {
  return { version: 1, live: { source: 'owner_supplied', bank: syntheticBookingBank(seed) },
    test: { source: 'test_fixture', bank: syntheticBookingBank(testSeed) } };
}
