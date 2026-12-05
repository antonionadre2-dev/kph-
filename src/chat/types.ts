import type {PropertyPhotoLabel} from './property-photo';
import type {Locale,AdminWorkday} from '../dashboard/types';
export interface ChatAdminQueue {version:1;generatedAt:string;unanswered:number|null;queue:AdminWorkday['queues']['unanswered']}
export interface ChatRecipientPage { customers: {id:string;name:string;email:string;locale:Locale;isTest:boolean}[]; nextCursor:string|null; complete:boolean; source:'known_accounts'|'auth_directory'; limitation:'AUTH_DIRECTORY_NOT_CONFIGURED'|'AUTH_DIRECTORY_PERMISSION_REQUIRED'|null }
export interface ChatPhotoPage { photos:ChatPhotoReference[];nextCursor:string|null }
export interface ChatReply {id:string;text:string;author:'admin'|'customer'|'system';channel:'Web'|'E-Mail';bookingReference?:string}
/** Persistent references contain no object paths, signatures, tokens or download URLs. */
export interface ChatPhotoReference {id:string;width:number;height:number;label?:PropertyPhotoLabel}
export interface ChatMediaReservation {id:string;url:string;ticket:string;expiresAt:number}
export interface ChatMediaAccess extends ChatPhotoReference {src:string;thumbnail:string;expiresAt:number}
export interface ChatMediaClient {
 conversationPhotos?(conversationId:string,cursor?:string):Promise<ChatPhotoPage>;
 config():Promise<{enabled:boolean;maxBytes:number;maxFiles:number;monthlyLimit:number}>;
 reserve(input:{conversationId:string;bookingId?:string;files:{bytes:number;type:string}[]},key:string):Promise<ChatMediaReservation[]>;
 upload(file:File,reservation:ChatMediaReservation,options?:{signal?:AbortSignal;onProgress?:(percent:number)=>void;onPhase?:(phase:'preparing'|'uploading')=>void}):Promise<string>;
 finalize(id:string,receipt:string,key:string):Promise<ChatPhotoReference>;
 cancel(id:string,key:string):Promise<{deleted:boolean}>;
 access(id:string):Promise<ChatMediaAccess>;
 saveProperty(id:string,propertyId:string,key:string):Promise<ChatPhotoReference>;
 propertyPhotos(propertyId:string):Promise<ChatPhotoReference[]>;
 reserveProperty?(propertyId:string,files:{bytes:number;type:string}[],key:string):Promise<ChatMediaReservation[]>;
 updatePropertyLabel?(id:string,label:PropertyPhotoLabel|null,key:string):Promise<ChatPhotoReference>;
}
export interface ChatMessage {
  id:string; conversationId:string; ownerUid:string; author:'admin'|'customer'|'system';
  text:string; bookingId:string|null; createdAt:string; sequence:number; channel:'Web'|'E-Mail'; locale:Locale;
  isTest:boolean;bookingReference?:string;replyTo?:ChatReply;photos?:ChatPhotoReference[];
}
export interface ChatConversation {
  id:string; ownerUid:string; name:string; locale:Locale; lastText:string; updatedAt:string;
  lastSequence:number; customerReadSequence:number; adminReadSequence:number;
  unreadCustomer:number; unreadAdmin:number; needsReply:boolean; isTest:boolean;
  lastPhotoCount?:number;lastAuthor?:'admin'|'customer'|'system';adminReadAt?:string;customerReadAt?:string;
}
export interface ChatSettings {responseTime:string;quickReplies:string[]}
export interface ChatState {
  conversations:ChatConversation[];messages:ChatMessage[];settings:ChatSettings;
  preferences:{emailNotifications:boolean};hasMore:boolean;nextBefore:number|null;
}
export type ChatIdentity={uid:string;getIdToken:()=>Promise<string>};
export interface ChatClient {
  readonly isTest?:boolean;
  adminQueue?():Promise<ChatAdminQueue>;
  recipients?(query?:string,cursor?:string):Promise<ChatRecipientPage>;
  load(conversationId?:string,before?:number):Promise<ChatState>;
  send(input:{conversationId:string;text:string;bookingId?:string;locale:Locale;replyToMessageId?:string;photoIds?:string[]},key:string):Promise<ChatMessage>;
  media?:ChatMediaClient;
  read(conversationId:string,sequence:number):Promise<ChatConversation>;
  preferences(emailNotifications:boolean):Promise<{emailNotifications:boolean}>;
  settings(input:ChatSettings):Promise<ChatSettings>;
  subscribe(conversationId:string|null,onChange:(value:{conversations?:ChatConversation[];messages?:ChatMessage[]})=>void,onError:(error:unknown)=>void):()=>void;
}
