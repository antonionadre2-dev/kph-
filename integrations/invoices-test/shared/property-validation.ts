/** Inject the EXACT locality lookup used by the existing calculator. */
export type LocalityLookup = (postalCode: string) => Promise<readonly string[]>;
export type LocalityValidation = {ok:true;postalCode:string;city:string}|{ok:false;code:'invalid_postcode'|'unknown_postcode'|'locality_mismatch'|'lookup_unavailable';candidates:readonly string[]};
const normalized=(s:string)=>s.normalize('NFKC').trim().replace(/\s+/g,' ').toLocaleLowerCase('de-CH');
export async function validatePropertyLocality(postalCode:string,city:string,lookup:LocalityLookup):Promise<LocalityValidation>{
 const code=postalCode.trim();
 if(!/^\d{4}$/.test(code))return {ok:false,code:'invalid_postcode',candidates:[]};
 let candidates:readonly string[];
 try{candidates=await lookup(code);}catch{return {ok:false,code:'lookup_unavailable',candidates:[]};}
 if(!candidates.length)return {ok:false,code:'unknown_postcode',candidates:[]};
 const match=candidates.find(c=>normalized(c)===normalized(city));
 return match?{ok:true,postalCode:code,city:match}:{ok:false,code:'locality_mismatch',candidates};
}
