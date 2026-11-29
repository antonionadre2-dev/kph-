async function accountRequest(path:string,body?:unknown):Promise<Response>{
 const [{auth}]=await Promise.all([import('../../components/firebase')]);
 const user=auth.currentUser;if(!user)throw Object.assign(new Error('SESSION_REQUIRED'),{code:'SESSION_REQUIRED'});
 const language=new URLSearchParams(location.search).get('lang')||document.documentElement.lang.split('-')[0]||'de';
 const headers:Record<string,string>={Authorization:`Bearer ${await user.getIdToken()}`,'X-Kraken-Language':language};
 if(body!==undefined){headers['Content-Type']='application/json';const capture=await fetch('/api/booking/config',{credentials:'same-origin',cache:'no-store',referrerPolicy:'strict-origin'});if(!capture.ok)throw Error('ACCOUNT_DATA_UNAVAILABLE');}
 const response=await fetch('/api/kraken-dashboard/account/'+path,{method:body===undefined?'GET':'POST',headers,credentials:'same-origin',cache:'no-store',redirect:'error',referrerPolicy:'strict-origin',...(body===undefined?{}:{body:JSON.stringify(body)})});
 if(!response.ok){const value=await response.json().catch(()=>null);throw Object.assign(new Error(value?.error?.message||'ACCOUNT_DATA_UNAVAILABLE'),{code:value?.error?.code||'ACCOUNT_DATA_UNAVAILABLE'});}return response;
}
export async function exportAccount():Promise<Blob>{return(await accountRequest('export')).blob();}
export async function deleteAccount(input:{confirmation:string}):Promise<{deleted:boolean;retainedFinancialRecords:number}>{const r=await accountRequest('delete',input);const value=await r.json();if(value?.data?.deleted!==true||!Number.isSafeInteger(value.data.retainedFinancialRecords))throw Error('INVALID_ACCOUNT_RESPONSE');return value.data;}
