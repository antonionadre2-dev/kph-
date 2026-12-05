/** TEST adapter at the actual account boundary; opening the tour never opens chat. */
import type {ReactNode} from 'react';
import {ChatProvider} from '../../components/account/chat/ChatProvider';
import type {DashboardData} from '../../src/dashboard/types';
import {chatTestBrowserConfig} from './dashboard-phase6-review-auth';
export function ConnectedChatTestBoundary({data,admin,children}:{data:DashboardData;admin:boolean;search:string;children:ReactNode}){
 if(!chatTestBrowserConfig||new URLSearchParams(location.search).has('chatpending'))return <>{children}</>;
 const client=(window as any).__phase5Review?.client;
 if(!client)throw Error('ISOLATED_CHAT_CLIENT_REQUIRED');
 return <ChatProvider data={data} client={client} admin={admin}>{children}</ChatProvider>;
}
