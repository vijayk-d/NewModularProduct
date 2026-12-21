// Check drafts in Gmail (docs/check-drafts-in-gmail-design.md). The Sending page lists the Gmail drafts JobApp made
// ("Drafts ready to check"). You may have sent or deleted some of them in Gmail yourself; JobApp would otherwise only
// find out when it tries to send them, which never happens for a deleted application.
// One press checks the listed drafts once, read-only, with no retries:
// - sent from Gmail: recorded as a confirmed send (Gmail's own message ID and time), so it leaves the list and counts
//   as contacted, in Sent and for reply tracking;
// - still a draft: nothing changes;
// - gone and not found in Sent: nothing is recorded; it stays listed as "Gone from Gmail; not found in Sent", and
//   Remove from list records it as already gone (a real send is never recorded as a deletion on its own).
export const MAX_DRAFTS_PER_CHECK = 25;
export const GONE_MESSAGE = 'Gone from Gmail; not found in Sent. If you deleted it, press Remove from list.';
const fail = (message, statusCode = 409, code = 'DRAFT_CHECK') => { throw Object.assign(new Error(message), {statusCode, code}); };

// ready(): the Sending page's "Drafts ready to check" groups; store: the send queue store; repository: the outreach
// repository (getById, getDraftOperationById, recordConfirmedSend, recordDraftDeletion); checker: the read-only Gmail
// draft check, or null when reading Gmail is switched off.
export function createDraftCheck({ready, store, repository, checker = null, mailbox = '', log = () => {}}) {
  function listed(reviewId) {
    const groups = ready().filter(g => !reviewId || g.reviewId === reviewId);
    if (reviewId && !groups.length) fail('That application has no drafts ready to check. Reload the Sending page.', 404);
    return groups.flatMap(g => g.items || []);
  }

  return {
    async check({reviewId = ''} = {}) {
      if (reviewId && !/^[A-Za-z0-9_-]{1,100}$/.test(String(reviewId))) fail('Only an application ID is accepted.', 400);
      if (!checker) fail('Reading Gmail is switched off. Switch on "Read Gmail replies" on the Feature toggles page, restart JobApp, then press Check Gmail again.', 503);
      if (!mailbox) fail('No Gmail address is set. Set GMAIL_FROM_ADDRESS in Settings, restart JobApp, then press Check Gmail again.', 503);
      const items = listed(String(reviewId || ''));
      const drafts = [], byKey = new Map();
      for (const i of items) {
        const row = repository.getById(i.queueId);
        if (!row || row.status !== 'drafted' || !row.draftId || !row.email) continue;
        if (drafts.length >= MAX_DRAFTS_PER_CHECK) break;
        const createdAt = Date.parse(repository.getDraftOperationById?.(row.draftOperationId)?.createdAt || '') || 0;
        byKey.set(row.id, {item: i, row});
        drafts.push({key: row.id, draftId: String(row.draftId), draftMessageId: String(row.messageId || ''), recipient: String(row.email),
          subject: String(row.subject || ''), createdAt});
      }
      const counts = {checked: 0, sent: 0, drafts: 0, gone: 0, notRecorded: 0};
      if (!drafts.length) return {counts, more: false, stopped: '', text: 'No drafts to check.'};
      const r = await checker({drafts, expectedAddress: mailbox});
      if (!r?.ok) return {counts, more: false, stopped: r?.error || 'Gmail could not be read.', text: `${r?.error || 'Gmail could not be read.'} Nothing was recorded; nothing was retried.`};
      for (const result of r.results || []) {
        const found = byKey.get(result?.key);
        if (!found) continue;
        counts.checked++;
        const queued = store.get(found.item.id);
        if (result.status === 'sent') {
          try {
            repository.recordConfirmedSend({queueId: found.row.id, sendingAccount: mailbox, messageId: result.messageId, threadId: result.threadId || '',
              sentAt: result.sentAt > 0 ? result.sentAt : undefined});
            counts.sent++;
            if (queued) store.update(queued.id, {state: queued.state, message: 'Sent from Gmail by you: recorded as sent.', approval: {...queued.approval, goneFromGmail: false}});
          } catch { counts.notRecorded++; }
        } else if (result.status === 'gone') {
          counts.gone++;
          if (queued) store.update(queued.id, {state: queued.state, message: GONE_MESSAGE, approval: {...queued.approval, goneFromGmail: true}});
        } else if (result.status === 'draft') {
          counts.drafts++;
          if (queued?.approval?.goneFromGmail) store.update(queued.id, {state: queued.state, message: 'Still a draft in Gmail.', approval: {...queued.approval, goneFromGmail: false}});
        }
      }
      log('[DRAFT_CHECK] ' + JSON.stringify(counts));
      const stopped = r.stopped?.error || '';
      const more = !stopped && items.length > drafts.length;
      const parts = [`${counts.checked} checked: ${counts.sent} sent from Gmail (recorded), ${counts.drafts} still drafts, ${counts.gone} gone from Gmail.`];
      if (counts.notRecorded) parts.push(`${counts.notRecorded} sent from Gmail could not be recorded; do not send them again.`);
      if (stopped) parts.push(`${stopped.replace(/\s*Nothing was changed\.?$/, '')} The check stopped; nothing was retried.`);
      if (more) parts.push(`At most ${MAX_DRAFTS_PER_CHECK} are checked at a time; press Check Gmail again for the rest.`);
      parts.push('Nothing was sent.');
      return {counts, more, stopped, text: parts.join(' ')};
    },

    // You deleted the draft in Gmail: record it as already gone, so that it leaves the list. Nothing in Gmail changes.
    removeGone({id} = {}) {
      const queued = typeof id === 'string' ? store.get(id) : null;
      if (!queued) fail('That draft is no longer listed. Reload the Sending page.', 404);
      if (!queued.approval?.goneFromGmail) fail('Only a draft that Check Gmail found gone from Gmail can be removed here.');
      const row = repository.getById(queued.queueId);
      if (row?.status === 'drafted') repository.recordDraftDeletion({operationId: row.draftOperationId, draftId: row.draftId, outcome: 'already_gone'});
      store.update(queued.id, {state: queued.state, message: 'Removed from the list: gone from Gmail.', approval: {...queued.approval, goneFromGmail: false}});
      return {text: 'Removed from the list. Nothing in Gmail was changed.'};
    }
  };
}
