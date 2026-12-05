/** Local TEST datastore only. No credentials, sockets or provider calls. */
export function phase1MemoryFirestore(){
 const values=new Map<string,any>();let tail=Promise.resolve();
 const clone=(value:any)=>value===undefined?undefined:structuredClone(value);
 const field=(value:any,path:string)=>path.split('.').reduce((row,key)=>row?.[key],value);
 const snapshot=(key:string)=>({id:key.split('/').at(-1)!,ref:doc(key),exists:values.has(key),data:()=>clone(values.get(key))});
 function doc(key:string):any{return{key,id:key.split('/').at(-1),get:async()=>snapshot(key),set:async(value:any)=>values.set(key,clone(value)),create:async(value:any)=>{if(values.has(key))throw Object.assign(Error('already exists'),{code:6});values.set(key,clone(value));},delete:async()=>values.delete(key)};}
 function query(name:string,filters:any[]=[],limit=10000,sort?:[string,string],mask?:string[]):any{return{
  doc:(id:string)=>doc(name+'/'+id),where:(key:string,op:string,value:any)=>query(name,[...filters,[key,op,value]],limit,sort,mask),
  orderBy:(key:string,direction='asc')=>query(name,filters,limit,[key,direction],mask),limit:(max:number)=>query(name,filters,max,sort,mask),select:(...fields:string[])=>query(name,filters,limit,sort,fields),
  async get(){let rows=[...values.keys()].filter(key=>key.startsWith(name+'/')&&!key.slice(name.length+1).includes('/')).map(snapshot).filter(row=>filters.every(([key,op,value])=>{const v=field(row.data(),key);return op==='=='?v===value:op==='in'?value.includes(v):op==='<='?v<=value:op==='<'?v<value:op==='>='?v>=value:op==='>'?v>value:false;}));if(sort)rows.sort((a,b)=>String(field(a.data(),sort[0])).localeCompare(String(field(b.data(),sort[0])))*(sort[1]==='desc'?-1:1));rows=rows.slice(0,limit);return{docs:rows,empty:!rows.length};}
 };}
 const db:any={collection:(name:string)=>query(name),getAll:async(...refs:any[])=>refs.filter(ref=>ref?.key).map(ref=>snapshot(ref.key)),runTransaction:(work:any)=>{
  const run=tail.then(async()=>{const writes:(()=>void)[]=[];let writing=false;
   const read=async(ref:any)=>{if(writing)throw Error('TEST transaction read after write');return ref.key?snapshot(ref.key):ref.get();};
   const tx={get:read,getAll:async(...refs:any[])=>Promise.all(refs.filter(ref=>ref?.key).map(read)),
    set:(ref:any,value:any)=>{writing=true;writes.push(()=>values.set(ref.key,clone(value)));},
    create:(ref:any,value:any)=>{writing=true;writes.push(()=>{if(values.has(ref.key))throw Object.assign(Error('already exists'),{code:6});values.set(ref.key,clone(value));});},
    update:(ref:any,value:any)=>{writing=true;writes.push(()=>{if(!values.has(ref.key))throw Error('TEST missing update');values.set(ref.key,{...values.get(ref.key),...clone(value)});});}
   };const result=await work(tx);writes.forEach(fn=>fn());return result;
  });tail=run.catch(()=>{});return run;
 }};
 return{db,values};
}
