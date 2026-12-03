import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
// Runs python-worker/gmail_delete_draft_worker.py once. Deletes drafts only; never sends and never retries.
export async function runGmailDraftDeleteWorker({ payload, pythonExecutable = process.env.PYTHON || (process.platform==='win32'?'python':'python3'),
  spawnImpl = spawn, timeoutMs = 120000 } = {}) {
  if(payload?.action!=='delete_drafts'||!Array.isArray(payload.drafts)||!payload.drafts.length||payload.drafts.length>100)throw new Error('Only explicit delete_drafts payloads of 1 to 100 drafts are supported.');
  const ids=payload.drafts.map(item=>item?.queueId);
  if(ids.some(id=>typeof id!=='string'||!id)||new Set(ids).size!==ids.length||payload.drafts.some(item=>typeof item.draftId!=='string'||!item.draftId))throw new Error('Draft deletion requires distinct queue IDs and Gmail draft IDs.');
  const worker=fileURLToPath(new URL('../../python-worker/gmail_delete_draft_worker.py',import.meta.url));
  return new Promise((resolve,reject)=>{
    let child,done=false,stdout='',stderr='',timer;
    const finish=(error,result)=>{if(done)return;done=true;clearTimeout(timer);error?reject(error):resolve(result);};
    try {child=spawnImpl(pythonExecutable,[worker],{stdio:['pipe','pipe','pipe'],env:{...process.env,PYTHONIOENCODING:'utf-8:strict'}});}
    catch {finish(new Error('the draft delete worker could not start'));return;}
    timer=setTimeout(()=>{child.kill();finish(new Error('the draft delete worker timed out; refresh the queue and check Gmail'));},timeoutMs);
    child.on('error',()=>finish(new Error('the draft delete worker could not start')));
    child.stdin.on('error',()=>finish(new Error('the draft delete worker did not accept its input')));
    child.stdout.on('data',chunk=>{stdout+=chunk.toString();if(stdout.length>1024*1024){child.kill();finish(new Error('the draft delete worker returned an oversized result'));}});
    child.stderr.on('data',chunk=>{if(stderr.length<4000)stderr+=chunk.toString();});
    child.on('close',code=>{
      if(done)return;
      const said=stderr.replace(/\s+/g,' ').trim().slice(0,300);
      if(code!==0){finish(new Error(said||'the draft delete worker failed'));return;}
      let result;try{result=JSON.parse(stdout);}catch{finish(new Error('the draft delete worker returned invalid JSON'));return;}
      const details=result?.details;
      if(result?.sent!==0||!Array.isArray(details)||details.length!==ids.length||new Set(details.map(item=>item.queueId)).size!==ids.length||
        details.some(item=>!ids.includes(item.queueId)||!['deleted','already_gone','failed'].includes(item.status))){finish(new Error('the draft delete worker returned an unconfirmed result'));return;}
      finish(null,result);
    });
    child.stdin.end(JSON.stringify(payload),'utf8');
  });
}
