import {useEffect,useState,type ReactNode} from 'react';
import {myKrakenName} from '../../src/account/brand';
import {hasAccountLocale,loadAccountLocale,normalizeAccountLocale} from './account-locale';

// Only loader failure/retry/status labels are eager: they must work if the locale request fails.
const messages={
 de:['Sprache wird geladen.','Die Sprache konnte nicht geladen werden.','Erneut versuchen'],
 en:['Loading language.','The language could not be loaded.','Try again'],
 es:['Cargando el idioma.','No se ha podido cargar el idioma.','Volver a intentar'],
 pt:['A carregar o idioma.','Não foi possível carregar o idioma.','Tentar novamente'],
 it:['Caricamento della lingua.','Impossibile caricare la lingua.','Riprovi'],
 fr:['Chargement de la langue.','Impossible de charger la langue.','Réessayer'],
} as const;

/** Holds account children until their exact locale is ready; never paints another locale first. */
export function AccountLocaleBoundary({language,children,fallback}:{language:string;children:ReactNode;fallback?:ReactNode}){
 const locale=normalizeAccountLocale(language),[,setVersion]=useState(0),[attempt,retry]=useState(0),[failure,setFailure]=useState<string|null>(null);
 const ready=hasAccountLocale(locale),copy=messages[locale];
 useEffect(()=>{
  let current=true;setFailure(null);
  if(!hasAccountLocale(locale))void loadAccountLocale(locale).then(()=>{if(current)setVersion(value=>value+1);},()=>{if(current)setFailure(locale);});
  return()=>{current=false;};
 },[locale,attempt]);
 if(ready)return <>{children}</>;
 if(failure===locale)return <div className="account-locale-gate" role="alert" style={{minHeight:'var(--account-locale-gate-height,78vh)',display:'grid',placeContent:'center',gap:16,padding:24,color:'#082d4b',textAlign:'center'}}><p>{copy[1]}</p><button type="button" onClick={()=>retry(value=>value+1)} style={{minHeight:44,padding:'10px 18px',border:'1px solid #082d4b',borderRadius:10,background:'#fff',color:'#082d4b'}}>{copy[2]}</button></div>;
 return fallback!==undefined?<>{fallback}</>:<div className="account-locale-gate" role="status" aria-live="polite" aria-busy="true" aria-label={copy[0]} style={{minHeight:'var(--account-locale-gate-height,78vh)',display:'grid',placeContent:'center',padding:24,color:'#082d4b'}}><span>{myKrakenName(locale)}</span></div>;
}
export default AccountLocaleBoundary;
