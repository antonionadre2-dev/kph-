import test from 'node:test';
import assert from 'node:assert/strict';
import { shouldAutoWelcome, type WelcomeDecision } from '../components/account/onboarding/KrakenOnboarding';

const eligibleNewAccount = (): WelcomeDecision => ({
  userId: 'customer-a', readiness: 'ready', eligible: true,
  persisted: { uid: 'customer-a', state: 'ready', status: null },
  seenInSession: false,
});

test('auto-welcome waits for both authenticated profile readiness and a completed read', () => {
  assert.equal(shouldAutoWelcome(eligibleNewAccount()), true);
  assert.equal(shouldAutoWelcome({ ...eligibleNewAccount(), readiness: 'loading' }), false);
  assert.equal(shouldAutoWelcome({ ...eligibleNewAccount(), persisted: null }), false);
  assert.equal(shouldAutoWelcome({ ...eligibleNewAccount(), persisted: { uid: 'customer-a', state: 'loading', status: null } }), false);
});

test('network/read failures never become an automatic welcome', () => {
  assert.equal(shouldAutoWelcome({ ...eligibleNewAccount(), readiness: 'error' }), false);
  assert.equal(shouldAutoWelcome({ ...eligibleNewAccount(), persisted: { uid: 'customer-a', state: 'error', status: null } }), false);
});

test('a late read for another customer cannot start the current customer tour', () => {
  assert.equal(shouldAutoWelcome({ ...eligibleNewAccount(), userId: 'customer-b' }), false);
  assert.equal(shouldAutoWelcome({ ...eligibleNewAccount(), userId: null }), false);
});

test('ineligible accounts and explicitly dismissed or completed tours stay quiet', () => {
  assert.equal(shouldAutoWelcome({ ...eligibleNewAccount(), eligible: false }), false);
  for (const status of ['dismissed', 'completed'] as const) {
    assert.equal(shouldAutoWelcome({ ...eligibleNewAccount(), persisted: { uid: 'customer-a', state: 'ready', status } }), false);
  }
});

test('session suppression survives a failed remote write and unavailable tours stay closed', () => {
  assert.equal(shouldAutoWelcome({ ...eligibleNewAccount(), seenInSession: true }), false);
  assert.equal(shouldAutoWelcome({ ...eligibleNewAccount(), hasSteps: false }), false);
});

test('a late preference read never interrupts another open dialog', () => {
  assert.equal(shouldAutoWelcome({ ...eligibleNewAccount(), anotherDialogOpen: true }), false);
});
