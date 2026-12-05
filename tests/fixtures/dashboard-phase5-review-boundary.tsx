/** The TEST transport is provided inside the actual account wrapper, exactly
 * where the production boundary mounts it. No SDK or external handshake runs. */
import {useEffect,type ReactNode} from 'react';
import {ChatProvider,useKrakenChat} from '../../components/account/chat/ChatProvider';
import type {DashboardData} from '../../src/dashboard/types';
import type {ChatClient} from '../../src/chat/types';
function OpenFixtureChat(){const chat=useKrakenChat();useEffect(()=>{if(chat&&!chat.admin)chat.open();},[]);return null;}
export function ConnectedChatTestBoundary({data,admin,children}:{data:DashboardData;admin:boolean;search:string;children:ReactNode}){
 const client=(window as any).__phase5Review?.client as ChatClient|undefined;
 if(!client)throw Error('ISOLATED_CHAT_CLIENT_REQUIRED');
 return <ChatProvider data={data} client={client} admin={admin}>{children}<OpenFixtureChat/></ChatProvider>;
}
