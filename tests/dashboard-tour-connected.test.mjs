import test from 'node:test';
import assert from 'node:assert/strict';
import {TOUR_SCOPE,parseTourProofArguments,allowedTourMutation} from './dashboard-tour-connected.browser.mjs';
const args=['--check','--test-project',TOUR_SCOPE.project,'--origin',TOUR_SCOPE.origin,'--env-file',TOUR_SCOPE.privateDirectory+'/preview.env','--credentials-file',TOUR_SCOPE.privateDirectory+'/test-users.json','--evidence-directory','/tmp/kraken-tour-test-proof'];
test('connected tour proof pins the deployment, project and private input files before any IO',()=>{
 assert.equal(parseTourProofArguments(args).check,true);
 for(const [before,after]of [[TOUR_SCOPE.project,'vivid-kite-477020-h6'],[TOUR_SCOPE.origin,'https://krakenpfm.ch'],[TOUR_SCOPE.privateDirectory+'/preview.env','/tmp/arbitrary.env'],[TOUR_SCOPE.privateDirectory+'/test-users.json','/tmp/arbitrary-users.json']])assert.throws(()=>parseTourProofArguments(args.map(v=>v===before?after:v)));
 assert.throws(()=>parseTourProofArguments([...args,'--origin',TOUR_SCOPE.origin]));
});
test('remote preference writes need a separate explicit TEST-only opt-in and acknowledgement',()=>{
 const run=args.map(v=>v==='--check'?'--run':v);
 assert.throws(()=>parseTourProofArguments(run,{}));assert.throws(()=>parseTourProofArguments([...run,'--ack-test-writes',TOUR_SCOPE.project],{}));
 assert.throws(()=>parseTourProofArguments(run,{KRAKEN_CONNECTED_TOUR_PROOF:'true'}));
 assert.equal(parseTourProofArguments([...run,'--ack-test-writes',TOUR_SCOPE.project],{KRAKEN_CONNECTED_TOUR_PROOF:'true'}).run,true);
});
test('browser mutation guard admits only the customer preference schema, never bookings, money, photos or account security',()=>{
 const base='/api/kraken-dashboard',body={input:{onboarding:{version:1,status:'completed'}}};
 assert.equal(allowedTourMutation('PATCH',base+'/profile',body,'customer','test-user'),true);
 for(const payload of [{input:{onboarding:{version:1,status:'unknown'}}},{input:{onboarding:{version:2,status:'completed'}}},{...body,uid:'other'},{input:{...body.input,name:'changed'}},{input:{onboarding:{...body.input.onboarding,eligible:true}}}])assert.equal(allowedTourMutation('PATCH',base+'/profile',payload,'customer','test-user'),false);
 assert.equal(allowedTourMutation('PATCH',base+'/profile',body,'owner','test-user'),false);
 for(const route of ['/bookings','/account/delete','/invoices/issue','/chat/messages','/chat/media/reservations','/properties'])assert.equal(allowedTourMutation('POST',base+route,{},'customer','test-user'),false);
});
test('read cursors cannot name another conversation or smuggle message content',()=>{
 const route='/api/kraken-dashboard/chat/read',body={conversationId:'test-user',sequence:5};
 assert.equal(allowedTourMutation('POST',route,body,'customer','test-user'),true);
 for(const payload of [{...body,conversationId:'other'},{...body,sequence:-1},{...body,sequence:1.5},{...body,text:'message'}])assert.equal(allowedTourMutation('POST',route,payload,'customer','test-user'),false);
});
