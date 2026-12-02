import type deCatalog from './locales/de';
import {accountLocale} from './copy';
import {getAccountCatalog} from './account-locale';
export type ShellCopyKey=keyof typeof deCatalog.shell;
export function shellText(language:string,key:ShellCopyKey):string{return getAccountCatalog(accountLocale(language)).shell[key];}
