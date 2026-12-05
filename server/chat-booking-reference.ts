/** Public booking references are copied only from already-authorized server records. */
export const chatBookingReference=(value:unknown):string|undefined=>typeof value==='string'&&/^[A-Za-z0-9_-]{1,80}$/.test(value)?value:undefined;
