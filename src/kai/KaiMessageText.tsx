import React from 'react';

// Link only our own known actions and the approved public contact destinations.
const actions = /https:\/\/[^\s<>]+|mailto:[^\s<>]+|tel:\+\d+/g;
function allowed(href:string):boolean {
  if(href==='mailto:kai@krakenpfm.ch'||href==='tel:+41774505705'||href==='https://wa.me/41774505705')return true;
  try{
    const url=new URL(href);
    return url.origin==='https://krakenpfm.ch'&&!url.username&&!url.password&&!url.hash
      && /^(?:\/(?:en|es|pt|it|fr))?\/(?:login|offerte|kontakt)$/.test(url.pathname)
      && (!url.search || url.pathname.endsWith('/login')&&url.search==='?reset=1');
  }catch{return false;}
}
export default function KaiMessageText({text}: {text: string}) {
  const parts: React.ReactNode[] = [];
  let start=0;
  for(const match of text.matchAll(actions)){
    const href=match[0].replace(/[.,;!?)]+$/,'');
    if(!allowed(href))continue;
    const index=match.index!;
    if(index>start)parts.push(text.slice(start,index));
    parts.push(<a key={index} href={href}>{href}</a>);
    start=index+href.length;
  }
  if(start<text.length)parts.push(text.slice(start));
  return <>{parts}</>;
}
