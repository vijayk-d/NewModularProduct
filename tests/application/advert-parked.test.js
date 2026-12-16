import test from 'node:test';import assert from 'node:assert/strict';import {randomUUID} from 'node:crypto';
import {mkdtempSync,rmSync,existsSync,readFileSync} from 'node:fs';import os from 'node:os';import path from 'node:path';import {DatabaseSync} from 'node:sqlite';
import {listAdvertsWithStatus,advertStatusFor,markedParked} from '../../src/application/advert-workflow-status.js';
import {createJobImportService,createMemoryJobImportRepository,parkNote,PARK_NOTE_MAX} from '../../src/application/linkedin-job-import.js';
import {createSqliteJobImportStore} from '../../src/infrastructure/applications/sqlite-job-import-store.js';
import {createJobImportHandler} from '../../src/interfaces/http/job-import-http.js';
import {toggleAdvertPark,advertParkLabel,advertParkBlocked} from '../../src/interfaces/http/job-import-controls.js';

const input=(id,title='Role')=>({schemaVersion:1,source:'linkedin',requestId:randomUUID(),jobId:id,jobAdvertLink:'https://www.linkedin.com/jobs/view/'+id+'/',jobTitle:title,jobDescriptionText:'Description',advertiser:{name:'Co'},location:{text:'UK',workplaceType:'unknown'},jobPosters:[],extraction:{readerVersion:'test',extractedAt:'2026-10-21T12:00:00Z',descriptionStatus:'unknown'}});
const reviews=new Map(),outreach={list:()=>[],listSentEmails:()=>[],listSendAttempts:()=>[],listDraftOperations:()=>[]};
const makers=[['memory',()=>createJobImportService(createMemoryJobImportRepository())],['sqlite',()=>createSqliteJobImportStore({filePath:':memory:'})]];

for(const [name,make] of makers)
 test(name+': a parked advert shows as Parked, leaves the other filters and can be unparked',()=>{
  const s=make();s.receive(input('1','Portal role'));s.receive(input('2'));
  const ids=status=>listAdvertsWithStatus({service:s,reviews,outreach,status}).items.map(r=>r.jobId).sort();
  const row=id=>listAdvertsWithStatus({service:s,reviews,outreach,status:'all'}).items.find(r=>r.jobId===id);
  assert.deepEqual(s.setParked('1',true,'  Apply at https://careers.example.org/123  '),{jobId:'1',parked:true,note:'Apply at https://careers.example.org/123'});
  assert.equal(row('1').workflow.status,'parked');assert.equal(row('1').workflow.label,'Parked — kept for later');assert.equal(row('1').parkedByYou,true);assert.equal(row('1').parkedNote,'Apply at https://careers.example.org/123');assert.match(row('1').workflow.reason,/careers\.example\.org/);
  assert.deepEqual(ids('parked'),['1']);assert.deepEqual(ids('new'),['2']);assert.deepEqual(ids('needs_attention'),[]);assert.deepEqual(ids('all'),['1','2']);
  const l=listAdvertsWithStatus({service:s,reviews,outreach,status:'all'});assert.equal(l.statusCounts.parked,1);assert.equal(l.statusCounts.new,1);
  assert.ok(s.lookup('1'),'stored advert kept');
  s.receive(input('1','Portal role changed'));assert.equal(row('1').workflow.status,'parked','a re-sent advert stays parked');
  s.setParked('1',false);assert.equal(row('1').workflow.status,'new');assert.equal(row('1').parkedByYou,false);assert.deepEqual(ids('parked'),[]);
  assert.throws(()=>s.setParked('999',true),/No stored advert/);assert.throws(()=>s.setParked('x',true),/Valid job ID/);
  s.close?.();
 });

test('Parked beats Needs attention but never a Complete; removed wins over parked',()=>{
 const idle={status:'needs_attention',label:'Needs attention — no activity for 14 days',idle:true,needsAttention:true,reason:'x'};
 assert.equal(markedParked(idle,undefined),idle);
 const p=markedParked(idle,{note:''});assert.equal(p.status,'parked');assert.equal(p.idle,false);assert.equal(p.needsAttention,false);assert.equal(p.reason,'You parked this advert to come back to later.');
 const sent={status:'complete',label:'Complete — email sent',reason:'Confirmed'},c=markedParked(sent,{note:'n'});assert.equal(c.status,'complete');assert.equal(c.label,'Complete — email sent');assert.equal(c.parkedByYou,true);
 const s=createJobImportService(createMemoryJobImportRepository());s.receive(input('5'));s.setParked('5',true);s.setCompleted('5',true);
 assert.equal(advertStatusFor({service:s,jobId:'5'}).workflow.status,'complete');assert.equal(advertStatusFor({service:s,jobId:'5'}).parkedByYou,true);
 s.setCompleted('5',false);s.setHidden('5',true);const removed=listAdvertsWithStatus({service:s,reviews,outreach,status:'removed'});assert.deepEqual(removed.items.map(r=>r.jobId),['5']);assert.equal(removed.statusCounts.parked,0);
});

test('park note is plain text up to 500 characters',()=>{
 assert.equal(parkNote(undefined),'');assert.equal(parkNote('a\nb\tc'),'a b c');assert.equal(parkNote('x'.repeat(PARK_NOTE_MAX)).length,500);
 assert.throws(()=>parkNote('x'.repeat(501)),/Shorten the park note to 500/);assert.throws(()=>parkNote(42),/must be text/);
 const s=createJobImportService(createMemoryJobImportRepository());s.receive(input('3'));s.setParked('3',true,'first');s.setParked('3',true,'second');assert.equal(s.parkedIds().get('3').note,'second');
 assert.equal(s.setParked('3',false,'ignored').note,'');
});

test('parked list uses its own new file; the import, hidden and completed files are unchanged; the store is registered',()=>{const dir=mkdtempSync(path.join(os.tmpdir(),'nmp-park-'));try{const f=path.join(dir,'job-imports-v1.db'),s=createSqliteJobImportStore({filePath:f});s.receive(input('8'));s.setParked('8',true,'Portal');s.close();
 for(const file of [f,path.join(dir,'job-imports-v1-hidden.db'),path.join(dir,'job-imports-v1-completed.db')]){const db=new DatabaseSync(file);assert.equal(db.prepare("SELECT count(*) n FROM sqlite_master WHERE name='job_import_parked'").get().n,0,file);db.close();}
 assert.ok(existsSync(path.join(dir,'job-imports-v1-parked.db')));
 const again=createSqliteJobImportStore({filePath:f});assert.equal(again.parkedIds().get('8').note,'Portal');again.close();}finally{rmSync(dir,{recursive:true,force:true});}
 const contract=JSON.parse(readFileSync(new URL('../../tools/deploy/storage-contract.json',import.meta.url),'utf8'));assert.equal(contract.version,1);assert.deepEqual(contract.additiveStores.find(x=>x.file==='job-imports-v1-parked.db')?.tables,['job_import_parked']);
});

test('HTTP park route needs confirmation and parks, unparks and reports errors',async()=>{const s=createJobImportService(createMemoryJobImportRepository());s.receive(input('123'));let code,data;
 const h=createJobImportHandler({service:s,getReview:()=>null,sendJson:(res,c,d)=>{code=c;data=d;},sendText:()=>{}});
 const post=async payload=>{const raw=Buffer.from(JSON.stringify(payload));const req={method:'POST',headers:{host:'localhost:3000','content-type':'application/json'},socket:{remoteAddress:'127.0.0.1'},async *[Symbol.asyncIterator](){yield raw;}};await h(req,{setHeader(){}},new URL('http://localhost:3000/api/job-imports/park'));return {code,data};};
 assert.equal((await post({jobId:'123',parked:true})).code,400);assert.match(data.error,/Confirm parking/);assert.equal(s.parkedIds().size,0);
 assert.deepEqual((await post({jobId:'123',parked:true,note:'Portal link',confirmed:true})).data,{ok:true,jobId:'123',parked:true,note:'Portal link'});assert.ok(s.parkedIds().has('123'));
 await post({jobId:'123',parked:false,confirmed:true});assert.equal(s.parkedIds().size,0);
 assert.equal((await post({jobId:'999',parked:true,confirmed:true})).code,404);
 assert.equal((await post({jobId:'123',parked:true,note:'x'.repeat(501),confirmed:true})).code,400);assert.match(data.error,/Shorten the park note/);
});

test('shared park toggle: cancel calls nothing; park sends the note; unpark confirms first',async()=>{const calls=[],prompts=[];const api=async(url,payload)=>{calls.push([url,payload]);return {ok:true};};
 assert.deepEqual(await toggleAdvertPark({advert:{jobId:'1',jobTitle:'Role'},api,confirm:()=>true,prompt:()=>null}),{cancelled:true});assert.equal(calls.length,0);
 const done=await toggleAdvertPark({advert:{jobId:'1',jobTitle:'Role'},api,confirm:()=>false,prompt:m=>{prompts.push(m);return 'Portal';}});
 assert.deepEqual(calls[0],['/api/job-imports/park',{jobId:'1',parked:true,note:'Portal',confirmed:true}]);assert.equal(done.message,'Parked for later: Role.');assert.match(prompts[0],/^Park "Role" for later\? Nothing is sent or removed/);
 assert.deepEqual(await toggleAdvertPark({advert:{jobId:'1',jobTitle:'Role',parkedByYou:true},api,confirm:()=>false,prompt:()=>''}),{cancelled:true});assert.equal(calls.length,1);
 const undone=await toggleAdvertPark({advert:{jobId:'1',jobTitle:'Role',parkedByYou:true},api,confirm:()=>true,prompt:()=>''});assert.deepEqual(calls[1][1],{jobId:'1',parked:false,note:'',confirmed:true});assert.equal(undone.message,'Unparked: Role.');
 assert.equal(advertParkLabel({parkedByYou:true}),'Unpark selected advert');assert.equal(advertParkLabel({}),'Park selected advert');
 assert.equal(advertParkBlocked(null),true);assert.equal(advertParkBlocked({workflow:{status:'complete'}}),true);assert.equal(advertParkBlocked({workflow:{status:'complete'},parkedByYou:true}),false);assert.equal(advertParkBlocked({workflow:{status:'needs_attention'}}),false);
});
