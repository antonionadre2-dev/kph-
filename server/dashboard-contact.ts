import type { ContactEnquiry } from '../src/dashboard/types.ts';
import { CONTACT_CHANNELS, CONTACT_SERVICES, contactLanguage, validContactReference, validateContactFields } from '../src/contact/intake-contract.ts';

const text = (value: unknown, max: number) => typeof value === 'string' ? value.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').slice(0, max).trim() : '';
function instant(value: any): string | null {
  try {
    const millis = typeof value === 'number' ? value : typeof value?.toMillis === 'function' ? value.toMillis()
      : typeof value?._seconds === 'number' ? value._seconds * 1000 + (Number(value._nanoseconds) || 0) / 1e6
      : typeof value === 'string' ? Date.parse(value) : NaN;
    return Number.isFinite(millis) ? new Date(millis).toISOString() : null;
  } catch { return null; }
}

/** Never serialize raw Firestore contact documents, notes, tokens or provider envelopes. */
export function contactEnquiryDTO(row: any): ContactEnquiry | null {
  const id = text(row?.id, 1500);
  if (!id) return null;
  const email = text(row.email, 254), phone = text(row.phone, 40);
  const safeEmail = validateContactFields({ email }).email ? '' : email;
  const safePhone = validateContactFields({ phone }).phone ? '' : phone;
  const channel = (value: unknown) => (CONTACT_CHANNELS as readonly unknown[]).includes(value) ? value as ContactEnquiry['channel'] : null;
  return {
    id, reference: validContactReference(row.reference) ? row.reference : null,
    name: text(row.name, 100), email: safeEmail, phone: safePhone,
    service: (CONTACT_SERVICES as readonly unknown[]).includes(row.service) ? row.service : null,
    postalCode: typeof row.postalCode === 'string' && /^[1-9][0-9]{3}$/.test(row.postalCode) ? row.postalCode : '',
    message: text(row.message, 4000), subject: text(row.subject, 500),
    locale: contactLanguage(row.language) as ContactEnquiry['locale'],
    channel: channel(row.channel), effectiveChannel: channel(row.effectiveChannel),
    createdAt: instant(row.createdAt),
  };
}
