import {createContext,useContext} from 'react';
import {MessageCircle} from 'lucide-react';
import type {DashboardData,Locale} from '../../../src/dashboard/types';
import type {ChatClient,ChatConversation,ChatMessage,ChatPhotoReference,ChatSettings} from '../../../src/chat/types';
import type {MediaLimits} from './useChatPhotoUploads';
import {chatText} from '../../../src/chat/copy';
import {useTranslation} from '../../../i18n';

export type PendingChatMessage={id:string;conversationId:string;text:string;bookingId?:string;locale:Locale;status:'sending'|'failed';createdAt:string;replyToMessageId?:string;photos?:ChatPhotoReference[]};
export type ChatContextValue={data:DashboardData;client:ChatClient;admin:boolean;conversations:ChatConversation[];messages:ChatMessage[];selected:string|null;bookingId:string;settings:ChatSettings;preferences:{emailNotifications:boolean};mediaLimits:MediaLimits;ready:boolean;error:string;online:boolean;opened:boolean;pending:PendingChatMessage[];hasMore:boolean;trusted:boolean;unread:number;open:(conversationId?:string,bookingId?:string)=>void;close:()=>void;send:(text:string,bookingId?:string,replyToMessageId?:string,photos?:ChatPhotoReference[])=>Promise<boolean>;retry:(id:string)=>void;discard:(id:string)=>void;read:(sequence:number)=>void;earlier:()=>Promise<void>;refresh:()=>Promise<void>;setBooking:(id:string)=>void;saveSettings:(input:ChatSettings)=>Promise<void>;savePreferences:(enabled:boolean)=>Promise<void>;setTrusted:(value:boolean)=>void};

/** Shared by the stable dashboard shell and its deferred conversation UI. */
export const ChatContext=createContext<ChatContextValue|null>(null);
export const useKrakenChat=()=>useContext(ChatContext);
export function ChatUnreadBadge(){const chat=useKrakenChat(),{language}=useTranslation();return chat&&chat.unread>0?<span className="kr-chat-badge" aria-label={chatText(language,'newCount',{count:chat.unread})}>{chat.unread>99?'99+':chat.unread}</span>:null;}
export function ChatEntry({bookingId,conversationId,onOpen}:{bookingId?:string;conversationId?:string;onOpen?:()=>void}){const chat=useKrakenChat(),{language}=useTranslation();if(!chat)return null;return <button type="button" className="button secondary kr-chat-entry" onClick={()=>{chat.open(conversationId,bookingId);onOpen?.();}}><MessageCircle size={18}/>{chatText(language,'messages')}<ChatUnreadBadge/></button>;}
