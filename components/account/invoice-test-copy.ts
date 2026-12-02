import type {Locale} from '../../src/dashboard/types';
import type deCatalog from './locales/de';
import {getAccountCatalog} from './account-locale';
const locales:Locale[]=['de','en','es','pt','it','fr'];
export type InvoicePanelCopyKey=keyof typeof deCatalog.invoicePanel;
export function invoicePanelText(locale:Locale,key:InvoicePanelCopyKey):string{return getAccountCatalog(locales.includes(locale)?locale:'de').invoicePanel[key];}
