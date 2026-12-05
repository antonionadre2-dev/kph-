import test from 'node:test';
import assert from 'node:assert/strict';
import {inboxExactTime,inboxInitials,inboxPreview,inboxRelativeTime,inboxRows,inboxRecipients} from '../src/chat/inbox-presentation.ts';

test('new conversation candidates stay within the existing customer snapshot and environment, excluding self and staff',()=>{
 const customer=(id:string,email=id+'@example.test',isTest=false)=>({id,name:id,email,isTest,phone:'',locale:'es' as const});
 const rows=[customer('owner'),customer('new-customer'),customer('test-customer',undefined,true),customer('known-staff','ANTONIONADRE2@gmail.com'),customer('new-customer'),customer('../invalid'),customer('no-email','')];
 assert.deepEqual(inboxRecipients(rows,'owner',false).map(row=>row.id),['new-customer']);
 assert.deepEqual(inboxRecipients(rows,'owner',true).map(row=>row.id),['test-customer']);
 assert.equal(rows.length,7);
});

test('relative inbox time follows Zurich midnight and calendar dates rather than host/UTC days',()=>{
 const now=Date.parse('2026-12-03T23:45:00Z'); // 4 December, 00:45 in Zurich.
 assert.equal(inboxRelativeTime('2026-12-03T23:43:00Z','es',now),'2 min');
 assert.equal(inboxRelativeTime('2026-12-03T22:30:00Z','es',now),'ayer');
 assert.equal(inboxRelativeTime('2026-12-03T22:30:00Z','de',now),'gestern');
 assert.match(inboxRelativeTime('2026-11-30T12:00:00Z','es',now),/30 nov/);
 assert.match(inboxRelativeTime('2026-11-30T12:00:00Z','de',now),/30\. Nov\./);
 assert.match(inboxExactTime('2026-12-03T23:45:00Z','de'),/4\. Dez\. 2026.*00:45/);
 assert.match(inboxRelativeTime('2026-12-30T12:00:00Z','de',Date.parse('2026-12-31T23:45:00Z')),/2026/);
 assert.equal(inboxRelativeTime('invalid','es',now),'');
});

test('search handles names with accents, unread sort is stable, and filters do not mutate snapshots',()=>{
 const rows=[
  {id:'a',name:'Marta López',email:'marta@example.test',lastText:'Gracias',updatedAt:'2026-12-04T09:00:00Z',unreadAdmin:0,needsReply:false},
  {id:'b',name:'Jonas Müller',lastText:'Confirmar cita',updatedAt:'2026-12-04T08:00:00Z',unreadAdmin:2,needsReply:true},
  {id:'c',name:'Ana',lastText:'Pregunta',updatedAt:'2026-12-04T07:00:00Z',unreadAdmin:1,needsReply:false},
 ];
 assert.deepEqual(inboxRows(rows,'').map(row=>row.id),['b','c','a']);
 assert.deepEqual(inboxRows(rows,' LOPEZ ').map(row=>row.id),['a']);
 assert.deepEqual(inboxRows(rows,'MARTA@EXAMPLE.TEST').map(row=>row.id),['a']);
 assert.deepEqual(inboxRows(rows,'confirmar',true).map(row=>row.id),['b']);
 assert.deepEqual(inboxRows(rows,'marta',true),[]);
 assert.deepEqual(rows.map(row=>row.id),['a','b','c']);
});

test('owner preview prefixes only a known exact last author and does not guess from older history',()=>{
 const row={lastText:'Confirmado',lastSequence:10};
 assert.equal(inboxPreview({...row,lastAuthor:'admin'},'es'),'Tú: Confirmado');
 assert.equal(inboxPreview({...row,lastAuthor:'admin'},'de'),'Sie: Confirmado');
 assert.equal(inboxPreview(row,'es',{author:'admin',sequence:9}),'Confirmado');
 assert.equal(inboxPreview(row,'es',{author:'admin',sequence:10}),'Tú: Confirmado');
 assert.equal(inboxPreview({...row,lastAuthor:'customer',lastPhotoCount:2},'es'),'Envió 2 fotos');
 assert.equal(inboxPreview({...row,lastPhotoCount:-1},'es'),'Confirmado');
 assert.equal(inboxInitials(' Marta  López '),'ML');
 assert.equal(inboxInitials(''),'K');
});
