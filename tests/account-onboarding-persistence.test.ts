import test from 'node:test';
import assert from 'node:assert/strict';
import { createDashboardOnboardingPersistence } from '../src/dashboard/onboarding';
import type { DashboardData } from '../src/dashboard/types';

const snapshot = (onboarding?: DashboardData['onboarding']): DashboardData => ({
  session: { uid: 'customer-a', role: 'customer', name: 'Client', email: 'client@example.test', locale: 'es' },
  customers: [], properties: [], bookings: [], messages: [], audit: [], ...(onboarding ? { onboarding } : {}),
});
function delayed<T>() { let resolve!: (value: T) => void; return { promise: new Promise<T>(yes => { resolve = yes; }), resolve: (value: T) => resolve(value) }; }

test('the preference is read from the existing account gateway; absence is a successful read, never eligibility', async () => {
  let latest: DashboardData | undefined;
  const state = createDashboardOnboardingPersistence({ uid: 'customer-a', currentUid: () => 'customer-a', gateway: { load: async () => snapshot() }, onSnapshot: value => { latest = value; } });
  assert.equal(await state.read('customer-a', 1), null);
  assert.equal(latest?.onboarding?.eligible === true, false);
});

test('a failed account read rejects rather than masquerading as no saved preference', async () => {
  const failure = new Error('Synthetic offline');
  const state = createDashboardOnboardingPersistence({ uid: 'customer-a', currentUid: () => 'customer-a', gateway: { load: async () => { throw failure; } } });
  await assert.rejects(state.read('customer-a', 1), error => error === failure);
});

test('the canonical dashboard response avoids a second GET and a completed write updates that snapshot',async()=>{
 let current=snapshot({version:1,eligible:true,status:null}),loads=0,writes=0;
 const state=createDashboardOnboardingPersistence({uid:'customer-a',currentUid:()=> 'customer-a',getSnapshot:()=>current,
  gateway:{load:async()=>{loads++;return snapshot();},writeOnboarding:async()=>{writes++;}},onSnapshot:value=>{current=value;}});
 assert.equal(await state.read('customer-a',1),null);assert.equal(loads,0);
 await state.write('customer-a',1,'completed');
 assert.equal(await state.read('customer-a',1),'completed');assert.equal(loads,0);assert.equal(writes,1);
 const foreign=createDashboardOnboardingPersistence({uid:'customer-a',currentUid:()=> 'customer-a',getSnapshot:()=>({...current,session:{...current.session,uid:'other'}}),gateway:{load:async()=>{throw Error('Unexpected GET');}}});
 await assert.rejects(foreign.read('customer-a',1),{code:'SESSION_CHANGED'});
});

test('other identities and unsupported versions cannot read or write any preference', async () => {
  let calls = 0;
  const state = createDashboardOnboardingPersistence({ uid: 'customer-a', currentUid: () => 'customer-a', gateway: { load: async () => { calls++; return snapshot(); }, writeOnboarding: async () => { calls++; } } });
  await assert.rejects(state.read('customer-b', 1));
  await assert.rejects(state.read('customer-a', 2));
  await assert.rejects(state.write('customer-b', 1, 'completed'));
  await assert.rejects(state.write('customer-a', 2, 'dismissed'));
  assert.equal(calls, 0);
});

test('a late read after account switch cannot update the current account or disclose its snapshot', async () => {
  let current = 'customer-a', snapshots = 0;
  const pending = delayed<DashboardData>();
  const state = createDashboardOnboardingPersistence({ uid: 'customer-a', currentUid: () => current, gateway: { load: () => pending.promise }, onSnapshot: () => { snapshots++; } });
  const read = state.read('customer-a', 1);
  current = 'customer-b'; pending.resolve(snapshot({ version: 1, eligible: true, status: null }));
  await assert.rejects(read);
  assert.equal(snapshots, 0);
});

test('a previous gateway cannot publish a late snapshot after switching away and back to the same UID', async () => {
  const pending=delayed<DashboardData>(),originalBinding={},nextBinding={};
  let activeBinding=originalBinding,current='customer-a',snapshots=0;
  const state=createDashboardOnboardingPersistence({uid:'customer-a',currentUid:()=>activeBinding===originalBinding?current:null,
    gateway:{load:()=>pending.promise},onSnapshot:()=>{snapshots++;}});
  const read=state.read('customer-a',1);
  current='customer-b';activeBinding=nextBinding;
  current='customer-a';
  pending.resolve(snapshot({version:1,eligible:true,status:null}));
  await assert.rejects(read,{code:'SESSION_CHANGED'});assert.equal(snapshots,0);
});

test('persisted completion and dismissal use the real gateway and write failures remain observable', async () => {
  const writes: unknown[] = [];
  const state = createDashboardOnboardingPersistence({ uid: 'customer-a', currentUid: () => 'customer-a', gateway: {
    load: async () => snapshot({ version: 1, eligible: true, status: 'completed' }),
    writeOnboarding: async (version, status) => { writes.push({ version, status }); if (status === 'dismissed') throw new Error('Synthetic unavailable storage'); },
  } });
  assert.equal(await state.read('customer-a', 1), 'completed');
  await state.write('customer-a', 1, 'completed');
  await assert.rejects(state.write('customer-a', 1, 'dismissed'));
  assert.deepEqual(writes, [{ version: 1, status: 'completed' }, { version: 1, status: 'dismissed' }]);
});

test('a late successful write cannot update the newly active customer snapshot', async () => {
  const pending = delayed<void>();
  let current = 'customer-a', snapshots = 0;
  const canonical = snapshot({ version: 1, eligible: true, status: null });
  const state = createDashboardOnboardingPersistence({ uid: 'customer-a', currentUid: () => current,
    getSnapshot: () => canonical, gateway: { load: async () => canonical, writeOnboarding: () => pending.promise },
    onSnapshot: () => { snapshots++; } });
  const write = state.write('customer-a', 1, 'completed');
  current = 'customer-b';
  pending.resolve();
  await assert.rejects(write, { code: 'SESSION_CHANGED' });
  assert.equal(snapshots, 0);
  assert.equal(canonical.onboarding?.status, null);
});

test('a late successful write from an obsolete account binding cannot publish after switching away and back', async () => {
  const pending = delayed<void>(), originalBinding = {}, nextBinding = {};
  let activeBinding = originalBinding, snapshots = 0;
  const canonical = snapshot({ version: 1, eligible: true, status: null });
  const state = createDashboardOnboardingPersistence({ uid: 'customer-a', currentUid: () => activeBinding === originalBinding ? 'customer-a' : null,
    getSnapshot: () => canonical, gateway: { load: async () => canonical, writeOnboarding: () => pending.promise },
    onSnapshot: () => { snapshots++; } });
  const write = state.write('customer-a', 1, 'dismissed');
  activeBinding = nextBinding;
  pending.resolve();
  await assert.rejects(write, { code: 'SESSION_CHANGED' });
  assert.equal(snapshots, 0);
});

test('missing persistence and malformed remote states fail closed', async () => {
  const state = createDashboardOnboardingPersistence({ uid: 'customer-a', currentUid: () => 'customer-a', gateway: { load: async () => snapshot({ version: 2, eligible: true, status: null } as any) } });
  await assert.rejects(state.read('customer-a', 1));
  await assert.rejects(state.write('customer-a', 1, 'completed'));
});
