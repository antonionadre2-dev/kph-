/** User-initiated copy only. A denied clipboard never produces a success notice. */
export async function copyChatText(text:string,target:HTMLElement|null,options:{clipboard?:Pick<Clipboard,'writeText'>|null;document?:Document}={}) :Promise<'copied'|'selected'|'unavailable'>{
 const clipboard=options.clipboard===undefined?(typeof navigator==='undefined'?null:navigator.clipboard):options.clipboard;
 if(clipboard)try{await clipboard.writeText(text);return'copied';}catch{/* Keep a manual route when browser permissions reject clipboard writes. */}
 const doc=options.document||(typeof document==='undefined'?undefined:document);
 if(!target||!doc)return'unavailable';
 try{const selection=doc.getSelection();if(!selection)return'unavailable';const range=doc.createRange();range.selectNodeContents(target);selection.removeAllRanges();selection.addRange(range);try{if(doc.execCommand?.('copy'))return'copied';}catch{}return'selected';}catch{return'unavailable';}
}
