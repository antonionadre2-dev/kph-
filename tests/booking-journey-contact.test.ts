import test from 'node:test';
import assert from 'node:assert/strict';
import {bookingContactLinks, bookingContactReference, journeyContactLanguage, journeyContactText} from '../src/booking/journeyContact.ts';

test('guest contact preserves the job reference in six languages without creating a message or another inbox', () => {
  const seen = new Set<string>();
  for (const language of ['de','en','es','pt','it','fr']) {
    const links = bookingContactLinks(language, 'K-2026-REVIEW');
    const url = new URL(links.whatsappHref);
    assert.equal(url.origin,'https://wa.me'); assert.equal(url.pathname,'/41774505705');
    assert.equal(links.telHref,'tel:+41774505705'); assert.equal(links.reference,'K-2026-REVIEW');
    assert.ok(url.searchParams.get('text')?.includes('K-2026-REVIEW'));
    assert.deepEqual([...url.searchParams.keys()],['text']);
    seen.add(url.searchParams.get('text')!);
  }
  assert.equal(seen.size,6);
});

test('an unsubmitted enquiry has personal contact without an invented booking reference', () => {
  const links = bookingContactLinks('es');
  assert.equal(links.reference,null);
  assert.equal(new URL(links.whatsappHref).searchParams.get('text'),'Hola Antonio, tengo una pregunta sobre mi solicitud.');
});

test('contact reference validation excludes capability URLs, control characters and arbitrary customer details', () => {
  for(const value of ['https://krakenpfm.ch/private?token=secret','K-2026\nprivate','Customer address 3',{},null,'x','A'.repeat(81)]) {
    assert.equal(bookingContactReference(value),null);
    assert.equal(bookingContactLinks('en',value).reference,null);
  }
  assert.equal(bookingContactReference(' K2026ABC123 '),'K2026ABC123');
});

test('contact copy follows the active locale and uses German only as the missing-language fallback', () => {
  assert.equal(journeyContactLanguage('pt-PT'),'pt');
  assert.equal(journeyContactLanguage('de-CH'),'de');
  assert.equal(journeyContactLanguage('unknown'),'de');
  assert.equal(journeyContactText('en','messages'),'Message about this job');
  assert.equal(journeyContactText('es','call'),'Llamar a Antonio');
  assert.equal(journeyContactText('unknown','title'),'Persönlicher Kontakt');
});
