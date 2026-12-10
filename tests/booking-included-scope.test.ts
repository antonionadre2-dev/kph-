import test from 'node:test';
import assert from 'node:assert/strict';
import {publishedIncludedScope, INCLUDED_SCOPE_VERSION} from '../src/booking/includedScope.ts';
import {calculatePrice, defaultSelection} from '../src/booking/pricing.ts';
import {CURRENT_TERMS_VERSION} from '../src/legal/terms-version.ts';
import {notificationForBooking, prepareCustomerEnvelope, selectedEmailSnapshot} from '../server/customer-notifications.ts';

const languages = ['de','en','es','fr','it','pt'] as const;
const origin = 'https://kraken.example';
const links = {primary: origin + '/quote?lang=es', secondary: origin + '/kontakt?lang=es'};
function booking(language: string, confirmed = false): any {
  const selection = defaultSelection('endOfTenancy'), quote = calculatePrice(selection);
  return {bookingId:'synthetic-included-scope', reference:'K-TEST-SCOPE', mode:'test', selection, quote,
    termsVersion:CURRENT_TERMS_VERSION, language, languageSnapshot:selectedEmailSnapshot(language),
    customer:{name:'TEST Scope',email:'scope@example.test',city:'Schaffhausen',postalCode:'8203',address:'Testweg 1'},
    scheduling:{status:confirmed?'confirmed':'requested',date:'2027-01-12',time:'10:00',timeZone:'Europe/Zurich'},
    payment:{model:'full_prepayment',status:confirmed?'awaiting_payment':'not_started',amountDueNowCents:quote.totalCents,
      totalDueCents:quote.totalCents,amountPaidCents:0,outstandingCents:quote.totalCents}};
}

test('only the published fixed-price move-out base package receives a four-item immutable snapshot', () => {
  for (const language of languages) {
    const selection = defaultSelection('endOfTenancy'), before = structuredClone(selection);
    const snapshot = publishedIncludedScope(selection, language)!;
    assert.equal(snapshot.version, INCLUDED_SCOPE_VERSION); assert.equal(snapshot.language, language);
    assert.equal(snapshot.items.length,4); assert.ok(snapshot.standardWindow.length > 20);
    assert.ok(Object.isFrozen(snapshot)); assert.ok(Object.isFrozen(snapshot.items));
    assert.throws(() => { (snapshot.items as string[])[0] = 'changed'; }, TypeError);
    assert.notEqual(publishedIncludedScope(selection,language)!.items,snapshot.items);
    assert.deepEqual(selection,before); assert.deepEqual(calculatePrice(selection),calculatePrice(before));
  }
  assert.deepEqual(publishedIncludedScope(defaultSelection('endOfTenancy'),'en')!.items,['Full kitchen','1 bathroom','Standard windows','Floors']);
  assert.match(publishedIncludedScope(defaultSelection('endOfTenancy'),'de-CH')!.standardWindow,/von innen ohne Hilfsmittel/);
});

test('hourly or unrelated services never acquire unapproved base inclusions', () => {
  for (const selection of [null,{},[],{service:'endOfTenancy'}, {...defaultSelection('endOfTenancy'),mode:'hourly'},
    defaultSelection('regular'),defaultSelection('construction'),defaultSelection('windows'),defaultSelection('moving')]) {
    assert.equal(publishedIncludedScope(selection,'de'),null);
  }
  assert.throws(()=>publishedIncludedScope(defaultSelection('endOfTenancy'),'unknown'));
});

test('request and confirmation emails render all four saved inclusions in HTML and text in six languages', () => {
  for (const language of languages) for (const template of ['request_received','booking_confirmed']) {
    const record = booking(language, template === 'booking_confirmed');
    record.includedScope = publishedIncludedScope(record.selection,language);
    const before = structuredClone(record);
    const notification = notificationForBooking(record,template,'synthetic-'+language+'-'+template);
    assert.deepEqual(notification.renderData.includedScope,record.includedScope);
    const envelope = prepareCustomerEnvelope(notification,links,origin);
    assert.equal(envelope.language,language);
    assert.ok(envelope.html.includes(`lang="${language}" data-included-scope-version="${INCLUDED_SCOPE_VERSION}"`));
    for (const item of record.includedScope.items) {assert.ok(envelope.html.includes(item),language+': '+item);assert.ok(envelope.text.includes(item));}
    assert.ok(envelope.html.includes(record.includedScope.standardWindow));
    assert.ok(envelope.text.includes(record.includedScope.standardWindow));
    assert.deepEqual(record,before,'rendering must not change the accepted record or its price');
  }
});

test('historical records without a scope snapshot never receive the current catalogue on read or email rendering', () => {
  const record = booking('en',true);
  const notification = notificationForBooking(record,'booking_confirmed','synthetic-old-scope');
  assert.equal(Object.hasOwn(notification.renderData,'includedScope'),false);
  const envelope = prepareCustomerEnvelope(notification,links,origin);
  assert.doesNotMatch(envelope.html,/data-included-scope-version/);
  assert.ok(!envelope.text.includes(publishedIncludedScope(record.selection,'en')!.standardWindow));
});

test('the queued scope is independent of later record edits and preserves its original language', () => {
  const record = booking('es',true);
  record.includedScope = structuredClone(publishedIncludedScope(record.selection,'de'));
  const notification = notificationForBooking(record,'booking_confirmed','synthetic-stored-language');
  record.includedScope.items[0] = 'Later unrelated scope';
  record.includedScope.standardWindow = 'Later unrelated definition';
  const envelope = prepareCustomerEnvelope(notification,links,origin);
  assert.equal(envelope.language,'es');
  assert.match(envelope.html,/<html lang="es">/);
  assert.ok(envelope.html.includes(`lang="de" data-included-scope-version="${INCLUDED_SCOPE_VERSION}"`));
  assert.ok(envelope.text.includes('Komplette Küche'));
  assert.ok(envelope.text.includes('Standardfenster: von innen ohne Hilfsmittel erreichbar.'));
  assert.doesNotMatch(envelope.text,/Later unrelated/);
});

test('malformed stored inclusion data fails rendering instead of fabricating scope', () => {
  const record = booking('en',true);
  record.includedScope = {...publishedIncludedScope(record.selection,'en'),items:[42]};
  const notification = notificationForBooking(record,'booking_confirmed','synthetic-invalid-scope');
  assert.throws(()=>prepareCustomerEnvelope(notification,links,origin),/Invalid stored included scope/);
});
