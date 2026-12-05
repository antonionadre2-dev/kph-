import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');

test('customer dashboard starts without invoice controls, conversation UI or owner inbox',async()=>{
 const result=await build({entryPoints:[path.join(root,'components/account/AccountDashboard.tsx')],bundle:true,write:false,metafile:true,platform:'browser',format:'esm',splitting:true,outdir:path.join(root,'node_modules/.cache/dashboard-loading-graph'),packages:'external',loader:{'.css':'empty'},logLevel:'silent'});
 const seen=new Set();
 function visit(key){if(seen.has(key))return;seen.add(key);for(const item of result.metafile.inputs[key]?.imports||[])if(!item.external&&item.kind!=='dynamic-import')visit(item.path);}
 visit('components/account/AccountDashboard.tsx');
 // Unread subscriptions and canonical invoice prefetch remain available immediately.
 assert.ok(seen.has('components/account/chat/ChatProvider.tsx'));
 assert.ok(seen.has('components/account/chat/ChatContext.tsx'));
 assert.ok(seen.has('src/invoicing/session-cache.ts'));
 for(const file of seen)assert.doesNotMatch(file,/(?:ConnectedInvoices|InvoicePanel|ChatThread|AdminChatInbox|adminCopy|legacy-translations|page-faqs)\.[^.]+$/,file);
 const dynamic=[...seen].flatMap(key=>result.metafile.inputs[key]?.imports.filter(item=>item.kind==='dynamic-import').map(item=>item.path)||[]);
 assert.ok(dynamic.includes('components/account/ConnectedInvoices.tsx'));
 assert.ok(dynamic.includes('components/account/chat/ChatThread.tsx'));
});
