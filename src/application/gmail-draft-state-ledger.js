import { createHash, randomUUID } from 'node:crypto';
export const DRAFT_LEDGER_SCHEMA = `CREATE TABLE IF NOT EXISTS outreach_gmail_draft_operations (
  id TEXT PRIMARY KEY, application_key TEXT NOT NULL, recipient_key TEXT NOT NULL,
  sending_account TEXT NOT NULL, payload TEXT NOT NULL,
  UNIQUE(application_key, recipient_key, sending_account)
);`;
// A deleted Gmail draft is recorded in its own table. The repository keeps that table in a separate database file
// (attached as draft_deletions), so the schema of the existing outreach database is unchanged.
export const DRAFT_DELETION_TABLE = 'outreach_gmail_draft_deletions';
export const draftDeletionSchema = (table = DRAFT_DELETION_TABLE) => `CREATE TABLE IF NOT EXISTS ${table} (
  id TEXT PRIMARY KEY, operation_id TEXT NOT NULL UNIQUE, payload TEXT NOT NULL
);`;
function conflict(message,code='GMAIL_DRAFT_CONFLICT') {const error=new Error(message);error.code=code;error.statusCode=409;throw error;}
const required=(value,label)=>{if(typeof value!=='string'||!value.trim())conflict(`${label} is required.`,'GMAIL_DRAFT_INVALID');return value.trim();};
const address=(value,label)=>{const text=required(value,label);if(!/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(text))conflict(`${label} is invalid.`,'GMAIL_DRAFT_INVALID');return text.toLowerCase();};
export function draftSnapshotFingerprint(item) {
  return createHash('sha256').update(JSON.stringify({subject:item.subject,bodyPlainText:item.bodyPlainText,
    bodyHtml:item.bodyHtml||'',attachment:item.attachment||null,...(item.application?.emailTheme!=null?{emailTheme:item.application.emailTheme}:{}),...(item.replyThread?{replyThread:item.replyThread}:{})})).digest('hex');
}
export function createDraftAttemptLedger(db,mirrorQueue=()=>{},{releaseQueue=()=>{},deletionTable=DRAFT_DELETION_TABLE}={}) {
  if(!/^(?:[a-z_]+\.)?[a-z_]+$/.test(deletionTable))throw new Error('Invalid draft deletion table name.');
  db.exec(DRAFT_LEDGER_SCHEMA);db.exec(draftDeletionSchema(deletionTable));
  const decode=row=>row?JSON.parse(row.payload):null;
  const get=id=>decode(db.prepare('SELECT payload FROM outreach_gmail_draft_operations WHERE id = ?').get(id));
  const find=(applicationKey,recipientKey,sendingAccount)=>decode(db.prepare(`SELECT payload FROM outreach_gmail_draft_operations
    WHERE application_key = ? AND recipient_key = ? AND sending_account = ?`).get(applicationKey,recipientKey,sendingAccount));
  const write=record=>db.prepare('UPDATE outreach_gmail_draft_operations SET payload = ? WHERE id = ?').run(JSON.stringify(record),record.id);
  const deletionFor=operationId=>{const row=db.prepare(`SELECT payload FROM ${deletionTable} WHERE operation_id = ?`).get(operationId);
    const value=decode(row);return value&&value.operationId===operationId?value:null;};
  // A drafted operation whose Gmail draft was deleted is released: the row may be drafted (or sent) afresh.
  const withDeletion=(record,deletion=record?deletionFor(record.id):null)=>record&&deletion&&record.status==='drafted'?
    {...record,draftDeleted:true,deletedAt:deletion.deletedAt,deletedDraftId:deletion.draftId,deletionOutcome:deletion.outcome}:record;
  return {
    find({applicationKey,email,sendingAccount}) {return withDeletion(find(required(applicationKey,'Application key'),address(email,'Recipient email'),address(sendingAccount,'Sending account')));},
    getById(id){return withDeletion(get(required(id,'Draft operation ID')));},
    // find() for a whole list: one read of the account's operations, keyed applicationKey + '\n' + lower-case email.
    byAccount(sendingAccount){const account=address(sendingAccount,'Sending account'),out=new Map();
      const deletions=new Map(db.prepare(`SELECT operation_id,payload FROM ${deletionTable}`).all().map(r=>[r.operation_id,decode(r)]));
      for(const r of db.prepare('SELECT application_key,recipient_key,payload FROM outreach_gmail_draft_operations WHERE sending_account = ?').all(account)){
        const record=decode(r),deletion=deletions.get(record?.id);out.set(r.application_key+'\n'+r.recipient_key,withDeletion(record,deletion&&deletion.operationId===record.id?deletion:null));}
      return out;},
    list(){const deletions=new Map(db.prepare(`SELECT payload FROM ${deletionTable} ORDER BY rowid`).all().map(decode).filter(Boolean).map(d=>[d.operationId,d]));
      return db.prepare('SELECT payload FROM outreach_gmail_draft_operations ORDER BY rowid').all().map(decode).map(record=>withDeletion(record,deletions.get(record?.id)||null));},
    // Records that the Gmail draft of a drafted operation is gone (deleted now, or already missing in Gmail).
    recordDeletion({operationId,draftId,outcome='deleted'}={}) {
      required(operationId,'Draft operation ID');const deleted=required(draftId,'Gmail draft ID');
      if(!['deleted','already_gone'].includes(outcome))conflict('Draft deletion outcome must be deleted or already_gone.','GMAIL_DRAFT_INVALID');
      db.exec('BEGIN IMMEDIATE');
      try {
        const operation=get(operationId);if(!operation)conflict('Draft operation is missing or no longer current.');
        if(operation.status!=='drafted')conflict('Only a confirmed Gmail draft can be recorded as deleted.');
        // Already recorded: the queue row is released again (idempotent), in case only the deletion was saved.
        const previous=deletionFor(operationId);if(previous){releaseQueue(operation,previous);db.exec('COMMIT');return structuredClone(previous);}
        const record={id:randomUUID(),operationId,queueId:operation.queueId,draftId:deleted,sendingAccount:operation.sendingAccount,outcome,deletedAt:new Date().toISOString()};
        db.prepare(`INSERT INTO ${deletionTable} (id, operation_id, payload) VALUES (?, ?, ?)`).run(record.id,operationId,JSON.stringify(record));
        releaseQueue(operation,record);db.exec('COMMIT');return structuredClone(record);
      } catch(error){db.exec('ROLLBACK');throw error;}
    },
    claim(item,sendingAccount,{retryFailed=false}={}) {
      const queueId=required(item?.id,'Queue ID'),applicationKey=required(item.applicationKey,'Application key');
      const recipientKey=address(item.email,'Recipient email'),account=address(sendingAccount,'Sending account');
      const subject=required(item.subject,'Subject');if(/[\r\n]/.test(subject))conflict('Subject must be a single line.','GMAIL_DRAFT_INVALID');
      if(!['new','draft_failed'].includes(item.status))conflict('This queue item is not eligible for draft creation.');
      const fingerprint=draftSnapshotFingerprint(item);
      db.exec('BEGIN IMMEDIATE');
      try {
        const previous=find(applicationKey,recipientKey,account);
        const released=previous?.status==='drafted'&&Boolean(deletionFor(previous.id));
        if(previous && !released && !(retryFailed===true && previous.status==='failed' && previous.safeToRetry===true)) {
          conflict('A draft operation already exists for this application, recipient and account. Inspect it before any retry.','GMAIL_DRAFT_ALREADY_RESERVED');
        }
        const now=new Date().toISOString();
        const record={id:randomUUID(),queueId,applicationKey,contactId:String(item.contactId||''),recipientKey,sendingAccount:account,
          subject,snapshotFingerprint:fingerprint,status:'reserved',safeToRetry:false,draftId:null,messageId:null,
          createdAt:now,updatedAt:now,history:previous?[...(previous.history||[]),{id:previous.id,status:previous.status,createdAt:previous.createdAt,updatedAt:previous.updatedAt}]:[]};
        if(previous) {
          db.prepare('UPDATE outreach_gmail_draft_operations SET id = ?, payload = ? WHERE id = ?').run(record.id,JSON.stringify(record),previous.id);
        } else {
          db.prepare(`INSERT INTO outreach_gmail_draft_operations (id, application_key, recipient_key, sending_account, payload)
            VALUES (?, ?, ?, ?, ?)`).run(record.id,applicationKey,recipientKey,account,JSON.stringify(record));
        }
        mirrorQueue(record);db.exec('COMMIT');return structuredClone(record);
      } catch(error){db.exec('ROLLBACK');throw error;}
    },
    recordOutcome({operationId,status,draftId=null,messageId=null,safeToRetry=false}={}) {
      required(operationId,'Draft operation ID');
      if(!['drafted','failed','unknown'].includes(status))conflict('Draft outcome must be drafted, failed or unknown.','GMAIL_DRAFT_INVALID');
      let confirmedDraft=null,confirmedMessage=null;
      if(status==='drafted') {
        confirmedDraft=required(draftId,'Confirmed Gmail draft ID');
        if(/^local-/i.test(confirmedDraft))conflict('A simulated draft ID cannot confirm Gmail creation.','GMAIL_DRAFT_INVALID');
        if(messageId!=null && messageId!==''){confirmedMessage=required(messageId,'Gmail message ID');if(/^local-/i.test(confirmedMessage))conflict('A simulated message ID cannot confirm Gmail creation.','GMAIL_DRAFT_INVALID');}
      }
      db.exec('BEGIN IMMEDIATE');
      try {
        const previous=get(operationId);if(!previous)conflict('Draft operation is missing or no longer current.');
        if(previous.status==='drafted' && status==='drafted' && previous.draftId===confirmedDraft &&
            (!confirmedMessage || !previous.messageId || previous.messageId===confirmedMessage)) {db.exec('COMMIT');return previous;}
        if(previous.status!=='reserved')conflict('A final or uncertain draft outcome cannot be overwritten.');
        const record={...previous,status,draftId:confirmedDraft,messageId:confirmedMessage,
          safeToRetry:status==='failed'&&safeToRetry===true,updatedAt:new Date().toISOString()};
        write(record);mirrorQueue(record);db.exec('COMMIT');return structuredClone(record);
      } catch(error){db.exec('ROLLBACK');throw error;}
    }
  };
}
