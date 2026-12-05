import type deCatalog from './locales/de';
import {accountLocale} from './copy';
import {getAccountCatalog} from './account-locale';
export type ShellCopyKey=keyof typeof deCatalog.shell;
export function shellText(language:string,key:ShellCopyKey):string{return getAccountCatalog(accountLocale(language)).shell[key];}
const shortCustomerNavigation={
 de:{home:'Start',properties:'Wohnungen',bookings:'Aufträge',invoices:'Rechnungen',chat:'Chat',account:'Konto'},
 en:{home:'Home',properties:'Homes',bookings:'Orders',invoices:'Invoices',chat:'Chat',account:'Account'},
 es:{home:'Inicio',properties:'Viviendas',bookings:'Encargos',invoices:'Facturas',chat:'Chat',account:'Cuenta'},
 pt:{home:'Início',properties:'Imóveis',bookings:'Serviços',invoices:'Faturas',chat:'Chat',account:'Conta'},
 it:{home:'Inizio',properties:'Case',bookings:'Richieste',invoices:'Fatture',chat:'Chat',account:'Account'},
 fr:{home:'Accueil',properties:'Logements',bookings:'Demandes',invoices:'Factures',chat:'Chat',account:'Compte'},
} as const;
/** Mobile labels stay short; the full translated name remains the accessible label. */
export function customerNavText(language:string,id:string):string|undefined{return shortCustomerNavigation[accountLocale(language)][id as keyof typeof shortCustomerNavigation.de];}
