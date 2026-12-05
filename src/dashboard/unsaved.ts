/** Display-only form state. It never grants an entitlement or stores a draft. */
const pending=new Map<string,Set<string>>();
export function setDashboardUnsaved(uid:string,source:string,dirty:boolean){
 if(!uid||!source)return;
 const rows=pending.get(uid)||new Set<string>();
 if(dirty){rows.add(source);pending.set(uid,rows);}else{rows.delete(source);if(!rows.size)pending.delete(uid);}
}
export const hasDashboardUnsaved=(uid:string)=>Boolean(pending.get(uid)?.size);
export function clearDashboardUnsaved(uid?:string){if(uid)pending.delete(uid);else pending.clear();}
