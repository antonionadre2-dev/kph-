import type {ChatConversation,ChatMessage} from './types';
import type {Customer} from '../dashboard/types';
import {isStaffIdentity} from '../auth/access';

export type InboxLanguage='de'|'es';
type InboxRow=Pick<ChatConversation,'id'|'name'|'lastText'|'updatedAt'|'unreadAdmin'|'needsReply'>&{email?:string};
type PreviewRow=Pick<ChatConversation,'lastText'|'lastSequence'>&{lastAuthor?:ChatMessage['author'];lastPhotoCount?:number};
const zone='Europe/Zurich';
const folded=(value:string)=>value.normalize('NFD').replace(/\p{Diacritic}/gu,'').toLocaleLowerCase().trim();

/** Display candidates come only from the authorised dashboard snapshot, never from typed addresses. */
export function inboxRecipients(customers:readonly Customer[],viewerUid:string,isTest:boolean):Customer[]{
 const seen=new Set<string>();
 return customers.filter(row=>{
  if(!row||typeof row.id!=='string'||!/^[A-Za-z0-9_-]{1,128}$/.test(row.id)||row.id===viewerUid||seen.has(row.id)||row.isTest!==isTest||typeof row.name!=='string'||typeof row.email!=='string'||!row.email.trim()||isStaffIdentity({email:row.email,emailVerified:true}))return false;
  seen.add(row.id);return true;
 }).sort((a,b)=>a.name.localeCompare(b.name)||a.id.localeCompare(b.id));
}

export function inboxInitials(name:string){return name.trim().split(/\s+/).filter(Boolean).map(part=>Array.from(part)[0]).filter(Boolean).slice(0,2).join('').toLocaleUpperCase()||'K';}

/** Filtering never changes the live source, and unread conversations stay first. */
export function inboxRows<T extends InboxRow>(rows:readonly T[],query:string,unansweredOnly=false):T[]{
 const term=folded(query);
 return rows.filter(row=>(!unansweredOnly||row.needsReply)&&(!term||folded(row.name+' '+row.lastText+' '+(row.email||'')).includes(term)))
  .sort((a,b)=>Number(b.unreadAdmin>0)-Number(a.unreadAdmin>0)||b.updatedAt.localeCompare(a.updatedAt)||a.id.localeCompare(b.id));
}

/** Older conversations can identify their author only from the exact last message. */
export function inboxPreview(row:PreviewRow,language:InboxLanguage,lastMessage?:Pick<ChatMessage,'author'|'sequence'>){
 const author=row.lastAuthor||(lastMessage?.sequence===row.lastSequence?lastMessage.author:undefined);
 const count=row.lastPhotoCount;
 const text=typeof count==='number'&&Number.isSafeInteger(count)&&count>0&&count<=8?(language==='de'?`${count} ${count===1?'Foto gesendet':'Fotos gesendet'}`:`Envió ${count} ${count===1?'foto':'fotos'}`):row.lastText;
 return(author==='admin'?(language==='de'?'Sie: ':'Tú: '):'')+text;
}

function calendarDay(value:number){
 const parts=Object.fromEntries(new Intl.DateTimeFormat('en',{timeZone:zone,year:'numeric',month:'numeric',day:'numeric'}).formatToParts(value).map(part=>[part.type,part.value]));
 return Date.UTC(Number(parts.year),Number(parts.month)-1,Number(parts.day));
}

/** Relative ages use Zurich calendar days, including midnight and DST boundaries. */
export function inboxRelativeTime(value:string,language:InboxLanguage,now=Date.now()){
 const stamp=Date.parse(value);if(!Number.isFinite(stamp)||!Number.isFinite(now))return'';
 const elapsed=Math.max(0,now-stamp),minutes=Math.floor(elapsed/60000);
 if(minutes<1)return language==='de'?'jetzt':'ahora';
 if(minutes<60)return`${minutes}${language==='de'?' Min.':' min'}`;
 const days=Math.round((calendarDay(now)-calendarDay(stamp))/86400000);
 if(days===1)return language==='de'?'gestern':'ayer';
 if(days===0)return`${Math.max(1,Math.floor(elapsed/3600000))}${language==='de'?' Std.':' h'}`;
 const differentYear=new Date(calendarDay(now)).getUTCFullYear()!==new Date(calendarDay(stamp)).getUTCFullYear();
 return new Intl.DateTimeFormat(language==='de'?'de-CH':'es',{timeZone:zone,day:'numeric',month:'short',...(differentYear?{year:'numeric' as const}:{})}).format(stamp);
}

export function inboxExactTime(value:string,language:InboxLanguage){
 const stamp=Date.parse(value);return Number.isFinite(stamp)?new Intl.DateTimeFormat(language==='de'?'de-CH':'es',{timeZone:zone,day:'numeric',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit'}).format(stamp):'';
}
