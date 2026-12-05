/** Synthetic existing customer without an existing conversation. No providers or real identities. */
import React from 'react';
import {createRoot} from 'react-dom/client';
import {I18nProvider} from '../../i18n';
import '../../components/account/dashboard.css';
import {ChatProvider} from '../../components/account/chat/ChatProvider';
import {AdminChatInbox} from '../../components/account/chat/AdminChatInbox';
import type {ChatClient,ChatState} from '../../src/chat/types';
import type {DashboardData,Customer} from '../../src/dashboard/types';
if(!['localhost','127.0.0.1'].includes(location.hostname))throw new Error('Local fixture required');
const calls={loads:[] as (string|null)[],sends:0};
const customer=(id:string,email=id+'@example.test',isTest=false):Customer=>({id,name:id==='new-customer'?'Cliente sin conversación':id,email,phone:'',locale:'es',isTest});
const data:DashboardData={session:{uid:'synthetic-owner',role:'admin',name:'Synthetic owner',email:'owner@example.test',locale:'es'},customers:[customer('new-customer'),customer('synthetic-owner'),customer('test-customer',undefined,true),customer('staff-customer','kai@krakenpfm.ch')],properties:[],bookings:[],messages:[],audit:[]};
const state=(uid?:string):ChatState=>({conversations:uid?[{id:uid,ownerUid:uid,name:'Cliente sin conversación',locale:'es',lastText:'',updatedAt:'2026-12-04T12:00:00Z',lastSequence:0,customerReadSequence:0,adminReadSequence:0,unreadCustomer:0,unreadAdmin:0,needsReply:false,isTest:false}]:[],messages:[],settings:{responseTime:'',quickReplies:[]},preferences:{emailNotifications:true},hasMore:false,nextBefore:null});
const client:ChatClient={isTest:false,load:async uid=>{calls.loads.push(uid||null);return state(uid);},send:async()=>{calls.sends++;throw new Error('No sends in this fixture');},read:async()=>{throw new Error('No reads in this fixture');},preferences:async emailNotifications=>({emailNotifications}),settings:async input=>input,subscribe(){return()=>{};}};
Object.assign(window,{__adminCompose:calls});
const language=new URLSearchParams(location.search).get('lang')==='de'?'de':'es';
createRoot(document.getElementById('root')!).render(<I18nProvider initialLanguage={language}><div className="kr-account" style={{height:'100dvh',maxWidth:'100vw',overflow:'hidden'}}><ChatProvider data={data} client={client} admin><AdminChatInbox/></ChatProvider></div></I18nProvider>);
