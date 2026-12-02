import {randomInt} from 'node:crypto';
import {BOOKING_REFERENCE_ALPHABET as alphabet} from '../src/booking/reference.ts';

// Customer references are independent of private booking IDs and old references.
export function createBookingReference(): string {
  return 'K' + Array.from({length:12}, () => alphabet[randomInt(alphabet.length)]).join('');
}
