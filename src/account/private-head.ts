import {clientSeoState,protectPrivateHead} from '../seo/client-state';

/** Account metadata has no public FAQs, prices, schemas, or business-copy dependency. */
export function syncAccountHead(doc:Document,path:string,language:string,copy:{title:string;description:string},publicHost:boolean) {
 const state=clientSeoState(path,language,publicHost);
 if(state.indexable)throw new Error('ACCOUNT_HEAD_REQUIRES_PRIVATE_ROUTE');
 protectPrivateHead(doc,state);
 doc.documentElement.lang=state.language;doc.title=copy.title;
 const meta=(attribute:'name'|'property',key:string,value:string)=>{
  let element=doc.head.querySelector<HTMLMetaElement>(`meta[${attribute}="${key}"]`);
  if(!element){element=doc.createElement('meta');element.setAttribute(attribute,key);doc.head.appendChild(element);}
  element.content=value;
 };
 meta('name','title',copy.title);meta('name','description',copy.description);
 meta('property','og:title',copy.title);meta('property','og:description',copy.description);meta('property','og:url',state.canonical);
 meta('name','twitter:title',copy.title);meta('name','twitter:description',copy.description);
 meta('property','og:locale',({de:'de_CH',en:'en',es:'es',pt:'pt',it:'it_CH',fr:'fr_CH'} as Record<string,string>)[language]||'de_CH');
 const schema=doc.createElement('script');schema.id='kraken-page-schema';schema.type='application/ld+json';
 schema.textContent=JSON.stringify({'@context':'https://schema.org','@graph':[]});doc.head.appendChild(schema);
 meta('name','kraken-route-seo',state.marker);
}
