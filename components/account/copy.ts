import type {Locale} from '../../src/dashboard/types';
import {myKrakenName} from '../../src/account/brand';
import type deCatalog from './locales/de';
import {getAccountCatalog} from './account-locale';
const languages=['de','en','es','fr','it','pt'] as const;
export type AccountKey=keyof typeof deCatalog.account;
export function accountLocale(language:string):Locale{const value=language.toLowerCase().split('-')[0];return languages.includes(value as Locale)?value as Locale:'de';}
export function accountText(language:string,key:AccountKey):string{return ['space','loginTitle','registerTitle'].includes(key)?myKrakenName(language):getAccountCatalog(accountLocale(language)).account[key];}
