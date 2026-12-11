import {createUnsentLetterUpdateStore} from '../../application/unsent-letter-update-store.js';
import {createSendLedger} from '../../application/gmail-send-ledger.js';
import { messageEditVersion } from '../../application/queue-message-editor.js';
import { createDraftAttemptLedger, draftSnapshotFingerprint } from '../../application/gmail-draft-state-ledger.js';
import { sanitizeSnapshotHtml } from '../../application/outreach-message-snapshot.js';
import { openSqlite } from '../sqlite-open.js';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';

export const DRAFT_DELETIONS_FILE = 'gmail-draft-deletions-v1.db';
export function createOutreachRepository({ filePath }) {
  if (typeof filePath !== 'string' || !filePath.trim()) {
    throw new Error('An explicit outreach database path is required.');
  }
  if (filePath !== ':memory:') mkdirSync(path.dirname(filePath), { recursive: true });
  const db = openSqlite(filePath);
  db.exec(`
    CREATE TABLE IF NOT EXISTS outreach_queue (
      id TEXT PRIMARY KEY,
      application_key TEXT NOT NULL,
      contact_id TEXT NOT NULL,
      recipient_key TEXT NOT NULL,
      payload TEXT NOT NULL,
      UNIQUE(application_key, contact_id, recipient_key)
    );
    CREATE TABLE IF NOT EXISTS outreach_sent_emails (
      id TEXT PRIMARY KEY,
      sending_account TEXT NOT NULL,
      message_id TEXT NOT NULL,
      payload TEXT NOT NULL,
      UNIQUE(sending_account, message_id)
    );
  `);
  // Draft deletions live in their own file beside outreach.db, so the outreach.db schema is unchanged (storage contract).
  const deletionsPath = filePath === ':memory:' ? ':memory:' : path.join(path.dirname(filePath), DRAFT_DELETIONS_FILE);
  db.exec(`ATTACH DATABASE '${deletionsPath.replaceAll("'", "''")}' AS draft_deletions`);
  const letterUpdates=createUnsentLetterUpdateStore(db);
 const sendLedger=createSendLedger(db,{additionalBlocker:item=>letterUpdates.isBlocked(item),blockerContext:()=>letterUpdates.blockedContext()});
  const draftLedger = createDraftAttemptLedger(db, (operation) => {
    const row = db.prepare('SELECT payload FROM outreach_queue WHERE id = ?').get(operation.queueId);
    if (!row) return;
    const item = JSON.parse(row.payload);
    if (draftSnapshotFingerprint(item) !== operation.snapshotFingerprint) return;
    const statuses = {reserved:'draft_creating',drafted:'drafted',failed:'draft_failed',unknown:'draft_unknown'};
    const updated = {...item,status:statuses[operation.status],updatedAt:operation.updatedAt,
      draftOperationId:operation.id,sendingAccount:operation.sendingAccount,
      draftId:operation.draftId,messageId:operation.messageId,
      lastOutcome:operation.status==='drafted'?`draftId: ${operation.draftId}`:
        operation.status==='unknown'?'Draft outcome uncertain. Check Gmail before retrying.':
        operation.status==='failed'?'Draft creation failed; no automatic retry.':'Draft creation reserved; do not duplicate.'};
    db.prepare('UPDATE outreach_queue SET payload = ? WHERE id = ?').run(JSON.stringify(updated),operation.queueId);
  },{deletionTable:'draft_deletions.outreach_gmail_draft_deletions',releaseQueue:(operation,deletion)=>{
    // The Gmail draft is gone: the row goes back to new so it can be drafted again. Nothing was sent.
    const row=db.prepare('SELECT payload FROM outreach_queue WHERE id = ?').get(operation.queueId);
    if(!row)return;
    const item=JSON.parse(row.payload);
    if(item.draftOperationId!==operation.id||item.status!=='drafted')return;
    const updated={...item,status:'new',draftId:null,messageId:null,updatedAt:deletion.deletedAt,
      lastOutcome:deletion.outcome==='already_gone'?`Gmail draft ${deletion.draftId} was already gone; recorded as deleted. Nothing was sent.`:
        `Gmail draft ${deletion.draftId} deleted. Nothing was sent.`};
    db.prepare('UPDATE outreach_queue SET payload = ? WHERE id = ?').run(JSON.stringify(updated),operation.queueId);
  }});
  const decode = (row) => row ? JSON.parse(row.payload) : null;
  const required = (value, label) => {
    if (typeof value !== 'string' || !value.trim()) throw new Error(`${label} is required.`);
    return value.trim();
  };
  const get = (id) => decode(db.prepare('SELECT payload FROM outreach_queue WHERE id = ?').get(id));
  return {
    addMany(items,{refreshPending=false}={}) {
      if (!Array.isArray(items) || !items.length) throw new Error('Select at least one recipient.');
      const prepared = items.map((item) => {
        const applicationKey = required(item.applicationKey, 'Application key');
        const contactId = required(item.contactId, 'Contact ID');
        const email = required(item.email, 'Recipient email');
        if (!/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(email)) throw new Error('Recipient email is invalid.');
        const subject = required(item.subject, 'Subject');
        if (/[\r\n]/.test(subject)) throw new Error('Subject must be a single line.');
        const bodyPlainText = required(item.bodyPlainText, 'Message body');
        const now = new Date().toISOString();
        return {
          id: randomUUID(), applicationKey, contactId, email,
          reviewId: String(item.reviewId || ''),
          fullName: String(item.fullName || ''), role: String(item.role || ''),
          linkedinUrl: String(item.linkedinUrl || ''),
          emailSource: String(item.emailSource || 'unknown'),
          verified: item.verified === true,
          application: structuredClone(item.application || {}),
          subject, bodyPlainText,
          // A reply in the recruiter's Gmail thread (recruiter's emailed advert picked from Gmail); absent for new emails.
          ...(item.replyThread ? {replyThread: structuredClone(item.replyThread)} : {}),
          ...(item.bodyHtml ? {bodyHtml:sanitizeSnapshotHtml(item.bodyHtml).html,
            firstname:String(item.firstname||''),lastname:String(item.lastname||''),attachment:structuredClone(item.attachment||null)} : {}),
          status: 'new',
          createdAt: now, updatedAt: now, lastOutcome: ''
        };
      });
      const result = { added: 0, duplicates: 0, updated: 0, items: [] };
      db.exec('BEGIN IMMEDIATE');
      try {
        const insert = db.prepare(`INSERT INTO outreach_queue
          (id, application_key, contact_id, recipient_key, payload)
          VALUES (?, ?, ?, ?, ?)
          ON CONFLICT(application_key, contact_id, recipient_key) DO NOTHING`);
        for (const item of prepared) {
          const key = item.email.toLowerCase();
          const inserted = insert.run(item.id, item.applicationKey, item.contactId, key, JSON.stringify(item));
          if (Number(inserted.changes)) result.added++;
          else {
            const previous=decode(db.prepare(`SELECT payload FROM outreach_queue
              WHERE application_key = ? AND contact_id = ? AND recipient_key = ?`).get(item.applicationKey,item.contactId,key));
            const attempted=db.prepare(`SELECT id FROM outreach_gmail_draft_operations
              WHERE application_key = ? AND recipient_key = ? LIMIT 1`).get(item.applicationKey,key);
            const sendAttempted=db.prepare('SELECT id FROM outreach_gmail_send_attempts WHERE application_key=? AND recipient_key=? LIMIT 1').get(item.applicationKey,key);
            if(refreshPending===true&&previous?.status==='new'&&!attempted&&!sendAttempted){
              const updated={...item,id:previous.id,createdAt:previous.createdAt};
              db.prepare('UPDATE outreach_queue SET payload = ? WHERE id = ?').run(JSON.stringify(updated),previous.id);result.updated++;
            }else result.duplicates++;
          }
          result.items.push(decode(db.prepare(`SELECT payload FROM outreach_queue
            WHERE application_key = ? AND contact_id = ? AND recipient_key = ?`)
            .get(item.applicationKey, item.contactId, key)));
        }
        db.exec('COMMIT');
        return result;
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
    },
    // queue-single-editor-v1: compare-and-save inside the existing SQLite transaction.
    updatePendingMessage({queueId,expectedVersion,bodyPlainText,bodyHtml}) {
      db.exec('BEGIN IMMEDIATE');
      try {
        const item=get(required(queueId,'Queue ID'));
        const fail=message=>{const e=new Error(message);e.statusCode=409;throw e;};
        if(!item)fail('Queue item no longer exists.');
        if(item.status!=='new')fail('This message has already been used for an operation.');
        if(messageEditVersion(item)!==expectedVersion)fail('Message changed elsewhere. Refresh and review before saving.');
        const attempted=db.prepare('SELECT id FROM outreach_gmail_draft_operations WHERE application_key = ? AND recipient_key = ? LIMIT 1').get(item.applicationKey,item.email.toLowerCase());
        const sentAttempt=db.prepare('SELECT id FROM outreach_gmail_send_attempts WHERE application_key=? AND recipient_key=? LIMIT 1').get(item.applicationKey,item.email.toLowerCase());
        if(attempted||sentAttempt)fail('An operation already exists; the saved message cannot be overwritten.');
        const updated={...item,bodyPlainText,bodyHtml:sanitizeSnapshotHtml(bodyHtml).html,updatedAt:new Date().toISOString()};
        db.prepare('UPDATE outreach_queue SET payload = ? WHERE id = ?').run(JSON.stringify(updated),item.id);
        db.exec('COMMIT');return updated;
      }catch(error){db.exec('ROLLBACK');throw error;}
    },
    list() {
      return db.prepare('SELECT payload FROM outreach_queue ORDER BY rowid').all().map(decode);
    },
    getById: get,
    deleteSelected(ids) {
      if (!Array.isArray(ids) || !ids.length || ids.some(id => typeof id !== 'string' || !id.trim())) {
        throw new Error('Select explicit queue IDs.');
      }
      let deleted = 0;
      db.exec('BEGIN IMMEDIATE');
      try {
        letterUpdates.assertDeletable(ids);
        const remove = db.prepare('DELETE FROM outreach_queue WHERE id = ?');
        for (const id of new Set(ids)) deleted += Number(remove.run(id).changes);
        db.exec('COMMIT');
        return deleted;
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
    },
    clearQueue() {
      db.exec('BEGIN IMMEDIATE');try{letterUpdates.assertDeletable();const n=Number(db.prepare('DELETE FROM outreach_queue').run().changes);db.exec('COMMIT');return n;}catch(e){db.exec('ROLLBACK');throw e;}
    },
    claimDraftOperation({queueId,sendingAccount,retryFailed=false}={}) {
      const item=get(required(queueId,'Queue ID'));
      if(!item)throw new Error('Queue item not found.');
      return draftLedger.claim(item,sendingAccount,{retryFailed});
    },
    recordDraftOutcome: draftLedger.recordOutcome,
    getDraftOperationById: draftLedger.getById,
    findDraftOperation: draftLedger.find,
    listDraftOperations: draftLedger.list,
    draftOperationsFor: draftLedger.byAccount,
    // Keys (applicationKey + '\n' + recipientKey) of every draft or send attempt, without parsing their payloads.
    attemptedMessageKeys() {
      return new Set(db.prepare(`SELECT application_key AS a, recipient_key AS r FROM outreach_gmail_draft_operations
        UNION SELECT application_key, recipient_key FROM outreach_gmail_send_attempts`).all().map(row => row.a + '\n' + row.r));
    },
    // Saved application id -> mail statuses of its queue rows plus 'sent' for confirmed sends; reads two JSON fields, not whole payloads.
    reviewMailStatuses() {
      const map = new Map();
      for (const row of db.prepare(`SELECT json_extract(payload,'$.reviewId') AS id, json_extract(payload,'$.status') AS s FROM outreach_queue
        UNION ALL SELECT json_extract(payload,'$.reviewId'), 'sent' FROM outreach_sent_emails`).all()) {
        if (!row.id) continue;
        const list = map.get(row.id) || [];
        list.push(String(row.s || ''));
        map.set(row.id, list);
      }
      return map;
    },
    recordDraftDeletion: draftLedger.recordDeletion,
    recordConfirmedSend({ queueId, sendingAccount, messageId, threadId = '', sentAt }) {
      const item = get(required(queueId, 'Queue ID'));
      if (!item) throw new Error('Queue item not found.');
      const account = required(sendingAccount, 'Sending account').toLowerCase();
      const message = required(messageId, 'Confirmed Gmail message ID');
      const timestamp = sentAt ? new Date(sentAt).toISOString() : new Date().toISOString();
      const existing = decode(db.prepare(`SELECT payload FROM outreach_sent_emails
        WHERE sending_account = ? AND message_id = ?`).get(account, message));
      if (existing) {
        if (existing.queueId !== queueId) throw new Error('Message already registered for a different queue item.');
        return existing;
      }
      const record = { ...item, id: randomUUID(), queueId, sendingAccount: account,
        messageId: message, threadId: String(threadId), sentAt: timestamp, status: 'sent' };
      db.exec('BEGIN IMMEDIATE');
      try {
        db.prepare(`INSERT INTO outreach_sent_emails
          (id, sending_account, message_id, payload) VALUES (?, ?, ?, ?)`)
          .run(record.id, account, message, JSON.stringify(record));
        db.prepare('UPDATE outreach_queue SET payload = ? WHERE id = ?').run(
          JSON.stringify({ ...item, status: 'sent', updatedAt: timestamp,
            sentAt: timestamp, lastOutcome: `messageId: ${message}` }), queueId);
        db.exec('COMMIT');
        return record;
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
    },
    inspectLetterUpdate:letterUpdates.inspect,
    applyLocalLetterUpdate:letterUpdates.applyLocal,
    claimDraftLetterUpdate:letterUpdates.claimDraft,
    finishDraftLetterUpdate:letterUpdates.finishDraft,
    listLetterUpdates:letterUpdates.list,
    getSendState:sendLedger.state,getSendStateContext:sendLedger.context,
    listSendAttempts:sendLedger.list,
    claimSendAttempt:sendLedger.claim,
    finishSendAttempt:sendLedger.finish,
    listSentEmails() {
      return db.prepare('SELECT payload FROM outreach_sent_emails ORDER BY rowid DESC').all().map(decode);
    },
    close() { db.close(); }
  };
}


