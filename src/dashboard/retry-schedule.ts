/** Queue due attempts instead of dropping one while a preceding read is slow. */
export function scheduleDashboardRetries({run,delays,setTimer=setTimeout,clearTimer=clearTimeout}:{
 run:()=>Promise<void>|void;delays:readonly number[];
 setTimer?:(callback:()=>void,delay:number)=>ReturnType<typeof setTimeout>;
 clearTimer?:(timer:ReturnType<typeof setTimeout>)=>void;
}){
 let cancelled=false,queue=Promise.resolve();
 const timers=delays.map(delay=>setTimer(()=>{
  queue=queue.then(async()=>{if(!cancelled)await run();}).catch(()=>{});
 },delay));
 return()=>{cancelled=true;timers.forEach(clearTimer);};
}
