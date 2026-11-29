export interface GuestHandoff {bookingId:string;name:string;email:string;phone:string}
let pending: {value:GuestHandoff;expiresAt:number}|null=null;
const lifetime=15*60*1000;
/** Convenience only: never authorizes a server read and never persists contact data. */
export function saveGuestHandoff(value:GuestHandoff,now=Date.now()):void {
  pending=/^[A-Za-z0-9_-]{1,128}$/.test(value.bookingId)?{value:{bookingId:value.bookingId,name:value.name.slice(0,150),email:value.email.slice(0,254),phone:value.phone.slice(0,50)},expiresAt:now+lifetime}:null;
}
export function consumeGuestHandoff(bookingId?:string,now=Date.now()):GuestHandoff|null {
  const current=pending;pending=null;
  return current&&current.expiresAt>now&&(!bookingId||bookingId===current.value.bookingId)?{...current.value}:null;
}
