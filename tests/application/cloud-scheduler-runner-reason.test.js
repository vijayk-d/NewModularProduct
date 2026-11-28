import test from 'node:test';import assert from 'node:assert/strict';import {EventEmitter} from 'node:events';import {runSchedulerSheet} from '../../src/application/cloud-scheduler-runner.js';
// Fake worker process only: nothing is spawned and no network is used.
function fake(stdout,code){return ()=>{const child=new EventEmitter();child.stdout=new EventEmitter();child.stderr=new EventEmitter();child.stdout.setEncoding=()=>{};child.stdin={on(){},end(){setImmediate(()=>{child.stdout.emit('data',stdout);child.emit('close',code);});}};child.kill=()=>{};return child;};}
test('a failed scheduler worker passes on its safe reason; a good result is returned unchanged',async()=>{
 await assert.rejects(runSchedulerSheet({action:'inspect'},{spawnImpl:fake(JSON.stringify({ok:false,reason:'Google sign-in for the scheduler failed: the saved authorisation has expired or was revoked. Re-authorise the scheduler.'}),1)}),e=>/expired or was revoked/.test(e.message)&&/Retain the existing job ID/.test(e.message)&&/expired/.test(e.reason));
 await assert.rejects(runSchedulerSheet({action:'inspect'},{spawnImpl:fake('not json',1)}),e=>e.message==='Scheduler validation/transport failed. Retain the existing job ID.'&&e.reason==='');
 assert.deepEqual(await runSchedulerSheet({action:'inspect'},{spawnImpl:fake(JSON.stringify({ok:true,receipts:[]}),0)}),{ok:true,receipts:[]});});
