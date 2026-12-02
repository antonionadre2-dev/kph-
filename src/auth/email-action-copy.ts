import {routeLanguage} from '../routing/site-paths';
import {accountLocaleRows,getAccountCatalog} from '../../components/account/account-locale';
import {emailActionKeys} from '../../components/account/account-locale-keys';
export const EMAIL_ACTION_COPY=accountLocaleRows('emailAction',emailActionKeys);
export type EmailActionCopyKey=typeof emailActionKeys[number];
export function emailActionText(language:string,key:EmailActionCopyKey):string{return getAccountCatalog(routeLanguage(language)||'de').emailAction[key];}
