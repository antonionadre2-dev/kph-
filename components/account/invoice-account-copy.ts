import type {Locale} from '../../src/dashboard/types';
import type deCatalog from './locales/de';
import {getAccountCatalog} from './account-locale';
const languages:Locale[]=['de','en','es','pt','it','fr'];
export function invoiceAccountText(locale:Locale,key:keyof typeof deCatalog.invoiceAccount){return getAccountCatalog(languages.includes(locale)?locale:'de').invoiceAccount[key];}
