import test from 'node:test';
import assert from 'node:assert/strict';
import { isStaffIdentity } from '../src/auth/access.ts';

const authorizedEmails = ['kai@krakenpfm.ch', 'antonio.nadre@anotherstar.com', 'antonionadre2@gmail.com'];

test('email addresses never grant staff without a server-issued admin claim', () => {
  for (const email of authorizedEmails) {
    assert.equal(isStaffIdentity({ email, emailVerified: true }), false, email);
    assert.equal(isStaffIdentity({ email, emailVerified: true, admin:true }), true, email);
    assert.equal(isStaffIdentity({ email: ` ${email.toUpperCase()} `, emailVerified: true }), false, email);
  }
});

test('every authorized address remains denied without a verified identity, including with an admin claim', () => {
  assert.equal(isStaffIdentity(null), false);
  for (const email of authorizedEmails) {
    for (const emailVerified of [undefined, false]) {
      assert.equal(isStaffIdentity({ email, emailVerified }), false, email);
      assert.equal(isStaffIdentity({ email, emailVerified, admin: true }), false, email);
    }
  }
});

test('other Gmail users and lookalikes stay clients while verified boolean admin claims retain access', () => {
  for (const email of ['someone@gmail.com', 'antonionadre1@gmail.com', 'antonionadre2+test@gmail.com',
    'antonio.nadre2@gmail.com', 'antonionadre2@googlemail.com', 'antonionadre2@gmail.com.attacker.test',
    'staff@krakenpfm.ch', 'staff@anotherstar.com']) {
    assert.equal(isStaffIdentity({ email, emailVerified: true }), false, email);
    assert.equal(isStaffIdentity({ email, emailVerified: true, admin: 'true' }), false, email);
  }
  assert.equal(isStaffIdentity({ email: 'admin@example.test', emailVerified: true, admin: true }), true);
  assert.equal(isStaffIdentity({ email: 'admin@example.test', emailVerified: false, admin: true }), false);
  assert.equal(isStaffIdentity({ email: 'admin@example.test', emailVerified: true, admin: 1 }), false);
});
