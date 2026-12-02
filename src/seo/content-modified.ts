import manifest from './content-modified.json' with {type:'json'};
import {pathLanguage,toPublicPath} from '../routing/site-paths.ts';

/** Content evidence is checked in. Building the site never advances these dates. */
export function contentLastModified(pathOrUrl:string,language?:string) {
  const path=toPublicPath(pathOrUrl),locale=(language||pathLanguage(pathOrUrl)||'de').split('-')[0];
  const entry=manifest.entries.find(item=>item.path===path&&item.locale===locale);
  if(!entry||!/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(entry.date)||new Date(entry.date+'T00:00:00Z').toISOString().slice(0,10)!==entry.date)throw Error('Missing or invalid content modification evidence: '+path+' ('+locale+')');
  return entry.date;
}
