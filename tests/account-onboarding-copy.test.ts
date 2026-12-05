import test from 'node:test';
import assert from 'node:assert/strict';
import './helpers/load-account-locales.mjs';
import { ACCOUNT_LOCALES } from '../components/account/account-locale';
import { onboardingCopy } from '../components/account/onboarding/onboarding.copy';

const tourOrder = ['new-request', 'homes', 'orders', 'invoices', 'chat', 'account'];

test('every tour covers the six requested areas in order with compact translated copy', () => {
  for (const locale of ACCOUNT_LOCALES) {
    const copy = onboardingCopy[locale];
    assert.deepEqual(copy.steps.map(step => step.id), tourOrder, locale);
    for (const step of copy.steps) {
      assert.ok(step.title.trim(), `${locale}/${step.id}: title`);
      assert.ok(step.description.trim(), `${locale}/${step.id}: body`);
      // Keeps enough room for four short lines in the narrow tour bubble.
      assert.ok(step.description.length <= 80, `${locale}/${step.id}: compact body`);
    }
    assert.match(copy.steps[1].description, /photos|Fotos|fotos|foto/i, `${locale}: home photos`);
    assert.ok(copy.progressLabel.trim(), `${locale}: progress label`);
    assert.match(copy.goToStep, /\{step\}/, `${locale}: dot step number`);
    assert.match(copy.goToStep, /\{title\}/, `${locale}: dot destination`);
  }
});

test('the German welcome and navigation use the requested wording', () => {
  const copy = onboardingCopy.de;
  const welcome = 'Willkommen bei Kraken. Sollen wir Ihnen Ihren Bereich in einer Minute zeigen?';
  assert.equal(`${copy.welcomeTitle} ${copy.welcomeBody}`, welcome);
  assert.equal(`${copy.welcomeNamedTitle} ${copy.welcomeBody}`, welcome);
  assert.equal(copy.start, 'Rundgang starten');
  assert.equal(copy.later, 'Später');
  assert.equal(copy.replay, 'Rundgang ansehen');
  assert.deepEqual(copy.steps.map(step => step.title), [
    'Service anfragen', 'Meine Wohnungen', 'Meine Aufträge',
    'Rechnungen', 'Chat mit Kraken', 'Mein Konto',
  ]);
});

test('German and Spanish tour instructions retain the formal address', () => {
  const german = onboardingCopy.de;
  const spanish = onboardingCopy.es;
  const text = (copy: typeof german) => [copy.welcomeBody, ...copy.steps.map(step => step.description)].join(' ');
  assert.doesNotMatch(text(german), /\b(?:du|dich|dir|dein\w*)\b/i);
  assert.doesNotMatch(text(spanish), /\b(?:tú|tus|tu|te|contigo)\b/i);
});
