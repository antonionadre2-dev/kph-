import type {Locale} from '../../src/dashboard/types';
import type {AuthCopy} from './experience/auth.copy';
import type {OnboardingCopy} from './onboarding/onboarding.copy';

export const ACCOUNT_LOCALES=['de','en','es','pt','it','fr'] as const;
export type AccountPrivateRoute='/login'|'/register'|'/dashboard';
export interface AccountLocaleData {
 language:Locale;
 account:Record<string,string>;customer:Record<string,string>;
 auth:AuthCopy;onboarding:OnboardingCopy;
 invoicePanel:Record<string,string>;invoiceAccount:Record<string,string>;
 shell:Record<string,string>;status:Record<string,string>;
 signInHelp:Record<string,string>;emailAction:Record<string,string>;
 onboardingNotice:{syncError:string};
 privateMeta:Record<AccountPrivateRoute,{title:string;description:string}>;
}
const loaders={
 de:()=>import('./locales/de.ts'),en:()=>import('./locales/en.ts'),
 es:()=>import('./locales/es.ts'),pt:()=>import('./locales/pt.ts'),
 it:()=>import('./locales/it.ts'),fr:()=>import('./locales/fr.ts'),
};
const loaded=new Map<Locale,AccountLocaleData>();
const pending=new Map<Locale,Promise<AccountLocaleData>>();
export function normalizeAccountLocale(value:unknown):Locale{
 const code=typeof value==='string'?value.trim().toLowerCase().split(/[-_]/)[0]:'de';
 return ACCOUNT_LOCALES.includes(code as Locale)?code as Locale:'de';
}
export function hasAccountLocale(language:unknown){return loaded.has(normalizeAccountLocale(language));}
/** The selected module is the only business-copy import performed in the browser. */
export function loadAccountLocale(language:unknown):Promise<AccountLocaleData>{
 const locale=normalizeAccountLocale(language),ready=loaded.get(locale);
 if(ready)return Promise.resolve(ready);
 const existing=pending.get(locale);if(existing)return existing;
 const promise=loaders[locale]().then(module=>{
  const data:AccountLocaleData=module.default;
  if(data.language!==locale)throw new Error('ACCOUNT_LOCALE_MISMATCH');
  loaded.set(locale,data);return data;
 });
 pending.set(locale,promise);
 void promise.then(()=>pending.delete(locale),()=>pending.delete(locale));
 return promise;
}
/** Synchronous consumers must be under AccountLocaleBoundary, or preload for SSR. */
export function getAccountCatalog(language:unknown):AccountLocaleData{
 const locale=normalizeAccountLocale(language),data=loaded.get(locale);
 if(!data)throw new Error('ACCOUNT_LOCALE_NOT_LOADED:'+locale);
 return data;
}
export function accountLocaleRecord<K extends keyof Omit<AccountLocaleData,'language'>>(namespace:K):Record<Locale,AccountLocaleData[K]>{
 return Object.defineProperties({},Object.fromEntries(ACCOUNT_LOCALES.map(locale=>[locale,{enumerable:true,get:()=>getAccountCatalog(locale)[namespace]}]))) as Record<Locale,AccountLocaleData[K]>;
}
/** Compatibility rows for Node coverage or consumers that explicitly preloaded every locale. */
export function accountLocaleRows<K extends 'signInHelp'|'emailAction',T extends string>(namespace:K,keys:readonly T[]):Record<T,readonly [string,string,string,string,string,string]>{
 return Object.defineProperties({},Object.fromEntries(keys.map(key=>[key,{enumerable:true,get:()=>ACCOUNT_LOCALES.map(locale=>getAccountCatalog(locale)[namespace][key])}]))) as Record<T,readonly [string,string,string,string,string,string]>;
}
export function accountPrivateMetadata(language:unknown,route:AccountPrivateRoute){return getAccountCatalog(language).privateMeta[route];}
