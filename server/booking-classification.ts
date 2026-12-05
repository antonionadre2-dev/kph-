/** Operational labels never rewrite the stored payment mode, invoice TEST flag,
 * contractual snapshots or historical customer identity. */
const startsTest=(value:unknown)=>typeof value==='string'&&/^TEST/i.test(value.trim());
const testMailbox=(value:unknown)=>typeof value==='string'&&value.trim().toLowerCase()==='test@example.com';
export function isTestCustomerIdentity(identity:any):boolean{
 return Boolean(identity&&(identity.isTest===true||identity.mode==='test'||startsTest(identity.name)||testMailbox(identity.email)));
}
export function isTestBookingRecord(record:any):boolean{
 return Boolean(record&&(record.mode==='test'||record.isTest===true||record.dashboard?.isTest===true
  ||isTestCustomerIdentity(record.customer)||isTestCustomerIdentity(record.intakeSnapshot?.customer)));
}
