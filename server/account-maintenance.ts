/** Cleanup only: these hooks must never initiate Authentication deletion or move money. */
export async function runAccountMaintenance(runtime:{accountDeletion?:{maintenance:(limit:number)=>Promise<unknown>};dashboard?:{cleanupArchivedProperties?:(limit:number)=>Promise<unknown>}}){
 const tasks=[runtime.accountDeletion?()=>runtime.accountDeletion!.maintenance(3):null,runtime.dashboard?.cleanupArchivedProperties?()=>runtime.dashboard!.cleanupArchivedProperties!(3):null].filter((task):task is ()=>Promise<unknown>=>Boolean(task));
 const results=await Promise.allSettled(tasks.map(task=>Promise.resolve().then(task)));
 if(results.some(result=>result.status==='rejected'))throw Object.assign(new Error('Account cleanup remains pending.'),{code:'ACCOUNT_MAINTENANCE_INCOMPLETE'});
 return{processed:tasks.length};
}
