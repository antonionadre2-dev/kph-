import { createHttpGateway } from './http';
import { GatewayError } from './domain';
import type { Gateway } from './types';

export type DashboardIdentity={uid:string;getIdToken:()=>Promise<string>};
/** One gateway lifetime per UID. An account switch invalidates in-flight work. */
export function createConnectedDashboardGateway({uid,currentIdentity,signOut,origin,allowLoopbackHttp=false,expectedIsTest=false,fetcher=fetch}:{
  uid:string;currentIdentity:()=>DashboardIdentity|null;signOut:()=>Promise<void>;origin:string;
  allowLoopbackHttp?:boolean;expectedIsTest?:boolean;fetcher?:typeof fetch;
}):Gateway {
  const assertCurrent=()=>{const person=currentIdentity();if(!person||person.uid!==uid)throw new GatewayError('SESSION_CHANGED','The session has changed.',401);return person;};
  const guardedFetch:typeof fetch=async(input,init)=>{
    assertCurrent();
    if(init?.method&&init.method!=='GET'){
      const capture=await fetcher(new URL('/api/booking/config',origin),{credentials:'same-origin',cache:'no-store',referrerPolicy:'same-origin',redirect:'error',signal:init.signal});
      if(!capture.ok)throw new GatewayError('DASHBOARD_UNAVAILABLE','Dashboard is unavailable.',503);
      assertCurrent();
    }
    const response=await fetcher(input,init);
    const person=currentIdentity();
    const target=new URL(typeof input==='string'?input:input instanceof URL?input.href:input.url,origin);
    if(!person&&init?.method==='POST'&&target.origin===new URL(origin).origin&&target.pathname==='/api/kraken-dashboard/account/delete'&&response.ok){
      let body:any;try{body=await response.clone().json();}catch{throw new GatewayError('INVALID_SERVER_RESPONSE','Invalid deletion confirmation.',502);}
      if(body?.data?.uid===uid&&['deleted','cleanup_pending'].includes(body.data.status))return response;
    }
    assertCurrent();return response;
  };
  return createHttpGateway({origin,allowLoopbackHttp,expectedIsTest,fetchImpl:guardedFetch,expectedUid:uid,
    getIdToken:async()=>{const person=assertCurrent();const token=await person.getIdToken();assertCurrent();return token;},
    signOut:async()=>{assertCurrent();await signOut();},
  });
}
