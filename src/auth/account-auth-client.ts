export type AccountSecurityConfig={enabled:boolean;emailLink:boolean;passwordReset:boolean;csrf?:string;adminTotpRequired?:boolean;projectId?:string};
export class AccountClientError extends Error {constructor(public code:string,public status=400){super(code);}}
let configuration:Promise<AccountSecurityConfig>|null=null,lastRead=0;
export async function getAccountSecurityConfig(force=false):Promise<AccountSecurityConfig>{
 if(force||Date.now()-lastRead>5*60000)configuration=null;
 if(!configuration)configuration=fetch('/api/kraken-dashboard/auth/config',{credentials:'same-origin',cache:'no-store',redirect:'error',referrerPolicy:'no-referrer',headers:{Accept:'application/json'}}).then(async response=>{const body=await response.json();if(!response.ok||typeof body?.data?.enabled!=='boolean')throw new AccountClientError('ACCOUNT_SECURITY_NOT_CONFIGURED',503);lastRead=Date.now();return body.data;}).catch(error=>{configuration=null;throw error;});
 return configuration;
}
export async function accountAuthRequest<T=any>(action:string,data:Record<string,unknown>={},token?:string):Promise<T>{
 if(!/^[a-z]+(?:-[a-z]+)*$/.test(action))throw new AccountClientError('INVALID_AUTH_ACTION');
 const config=await getAccountSecurityConfig();if(!config.enabled||!config.csrf)throw new AccountClientError('ACCOUNT_SECURITY_NOT_CONFIGURED',503);
 const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),15000);
 try{
  const headers:Record<string,string>={'Content-Type':'application/json',Accept:'application/json','X-CSRF-Token':config.csrf,'Idempotency-Key':crypto.randomUUID(),'X-Kraken-Language':typeof document==='undefined'?'de':document.documentElement.lang.split('-')[0]||'de'};if(token)headers.Authorization='Bearer '+token;
  const response=await fetch('/api/kraken-dashboard/auth/'+action,{method:'POST',credentials:'same-origin',cache:'no-store',redirect:'error',referrerPolicy:'no-referrer',headers,body:JSON.stringify(data),signal:controller.signal});
  const body=await response.json();if(!response.ok)throw new AccountClientError(typeof body?.error?.code==='string'?body.error.code:'ACCOUNT_AUTH_UNAVAILABLE',response.status);return body.data;
 }catch(error){if(error instanceof AccountClientError)throw error;throw new AccountClientError('ACCOUNT_AUTH_UNAVAILABLE',503);}finally{clearTimeout(timer);}
}

/** Never create an identity until the configured server and browser project agree. */
export async function registerInAccountProject<T>(config:AccountSecurityConfig,projectId:unknown,create:()=>Promise<T>):Promise<T>{
 if(!config.enabled||!config.csrf||typeof config.projectId!=='string'||!config.projectId||projectId!==config.projectId)throw new AccountClientError('ACCOUNT_SECURITY_NOT_CONFIGURED',503);
 return create();
}
