const key='kraken.signed-out.v1';
type Store=Pick<Storage,'getItem'|'setItem'|'removeItem'>;
export type AccountNotice='signed-out'|'deleted'|'cleanup_pending';
export function rememberAccountNotice(kind:AccountNotice,store?:Store,now=Date.now()){
 try{if(!['signed-out','deleted','cleanup_pending'].includes(kind))return;(store===undefined?globalThis.sessionStorage:store)?.setItem(key,JSON.stringify({kind,expiresAt:now+120000}));}catch{/* A notice cannot prevent sign-out. */}
}
export function takeAccountNotice(store?:Store,now=Date.now()):AccountNotice|null{
 try{const selected=store===undefined?globalThis.sessionStorage:store,raw=selected?.getItem(key);selected?.removeItem(key);if(!raw)return null;const value=JSON.parse(raw);return Object.keys(value).length===2&&['signed-out','deleted','cleanup_pending'].includes(value.kind)&&Number.isSafeInteger(value.expiresAt)&&value.expiresAt>now&&value.expiresAt<=now+120000?value.kind:null;}catch{return null;}
}
export const rememberSignOut=(store?:Store,now=Date.now())=>rememberAccountNotice('signed-out',store,now);
export const takeSignOutNotice=(store?:Store,now=Date.now())=>takeAccountNotice(store,now)==='signed-out';
export function accountDeletedNotice(language:string,pending=false){const copy:{[key:string]:[string,string]}={de:['Ihr Kontozugang wurde gelöscht.','Ihr Zugang wurde gelöscht. Die Datenbereinigung wird abgeschlossen.'],en:['Your account access has been deleted.','Your access has been deleted. Personal data cleanup is being completed.'],es:['Se ha eliminado su acceso a la cuenta.','Su acceso se ha eliminado. La limpieza de datos se está completando.'],pt:['O acesso à sua conta foi eliminado.','O seu acesso foi eliminado. A limpeza de dados está a ser concluída.'],it:['L’accesso al suo account è stato eliminato.','Il suo accesso è stato eliminato. La pulizia dei dati è in corso.'],fr:['L’accès à votre compte a été supprimé.','Votre accès a été supprimé. Le nettoyage des données est en cours.']};return(copy[language]||copy.de)[pending?1:0];}
