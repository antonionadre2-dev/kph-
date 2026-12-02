import {CONTACT_GEOCODER_URL,normalizeContactCandidates} from '../src/contact/routing-server.ts';
import {postcodeLocalities} from '../src/booking/postcodeLocation.ts';
import {postcodeLocalityMatches} from '../src/dashboard/locality.ts';
import {DashboardError} from './dashboard-domain.ts';

/** Same public postcode provider/parser as the calculator. No address, identity,
 * payment data or private credential is sent, and no locality is guessed. */
export function createDashboardLocalityValidator({fetcher=fetch,clock=Date.now,timeoutMs=8000,maxBytes=65536,maxEntries=128,ttlMs=3600000}:{fetcher?:typeof fetch;clock?:()=>number;timeoutMs?:number;maxBytes?:number;maxEntries?:number;ttlMs?:number}={}){
  const cache=new Map<string,{expires:number;value:any[]}>(),inflight=new Map<string,Promise<any[]>>();
  async function lookup(postalCode:string){
    const cached=cache.get(postalCode);if(cached&&cached.expires>clock())return cached.value;
    if(inflight.has(postalCode))return inflight.get(postalCode)!;
    const pending=(async()=>{
      const controller=new AbortController();let timer:ReturnType<typeof setTimeout>;
      const deadline=new Promise<never>((_resolve,reject)=>{timer=setTimeout(()=>{controller.abort();reject(new Error('POSTCODE_TIMEOUT'));},timeoutMs);});
      try{
        const params=new URLSearchParams({searchText:postalCode,type:'locations',origins:'zipcode',limit:'8',sr:'4326',lang:'de'});
        const read=(async()=>{
          const response=await fetcher(`${CONTACT_GEOCODER_URL}?${params}`,{redirect:'error',signal:controller.signal,headers:{Accept:'application/json','User-Agent':'KrakenContact/1.0 https://krakenpfm.ch'}});
          if(!response.ok||Number(response.headers.get('content-length'))>maxBytes)throw Error('POSTCODE_PROVIDER_UNAVAILABLE');
          const reader=response.body?.getReader();if(!reader)throw Error('POSTCODE_PROVIDER_UNAVAILABLE');
          const parts:Uint8Array[]=[];let total=0;
          while(true){const part=await reader.read();if(part.done)break;total+=part.value.byteLength;if(total>maxBytes){controller.abort();throw Error('POSTCODE_RESPONSE_TOO_LARGE');}parts.push(part.value);}
          const bytes=new Uint8Array(total);let at=0;for(const part of parts){bytes.set(part,at);at+=part.byteLength;}
          return normalizeContactCandidates(JSON.parse(new TextDecoder().decode(bytes)));
        })();
        const candidates=await Promise.race([read,deadline]);
        if(!postcodeLocalities(postalCode,candidates).length)throw Error('POSTCODE_NOT_FOUND');
        for(const [key,value] of cache)if(value.expires<=clock())cache.delete(key);
        if(cache.size>=maxEntries)cache.delete(cache.keys().next().value);
        cache.set(postalCode,{expires:clock()+ttlMs,value:candidates});return candidates;
      }finally{clearTimeout(timer!);}
    })();
    inflight.set(postalCode,pending);try{return await pending;}finally{inflight.delete(postalCode);}
  }
  return async(postalCode:string,city:string)=>{
    if(!/^[1-9]\d{3}$/.test(postalCode)||typeof city!=='string')throw new DashboardError('POSTCODE_LOCALITY_MISMATCH',400,{postalCode:'POSTCODE_LOCALITY_MISMATCH',city:'POSTCODE_LOCALITY_MISMATCH'});
    let candidates:any[];
    try{candidates=await lookup(postalCode);}catch{throw new DashboardError('POSTCODE_LOCALITY_UNAVAILABLE',503,{postalCode:'POSTCODE_LOCALITY_UNAVAILABLE'});}
    if(!postcodeLocalityMatches(postalCode,city,candidates))throw new DashboardError('POSTCODE_LOCALITY_MISMATCH',400,{postalCode:'POSTCODE_LOCALITY_MISMATCH',city:'POSTCODE_LOCALITY_MISMATCH'});
  };
}
