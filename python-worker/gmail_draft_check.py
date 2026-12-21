"""Check drafts in Gmail (docs/check-drafts-in-gmail-design.md): read-only.

For each Gmail draft JobApp made, says whether it is still a draft, was sent from Gmail (the same Sent check as the send
worker: the draft's own message, then a Sent email to the same single recipient with the same subject, sent after the
draft was made), or is gone and not found in Sent. It never sends, makes, changes or deletes a draft, and never retries.
If Gmail refuses part way, the drafts already checked are returned with the reason, so that they are not lost.
"""
import re

from gmail_reply_reader import _own_check, _read_error, _service, _status

MAX_DRAFTS = 25
KEY = re.compile(r'[A-Za-z0-9-]{1,100}')
DRAFT_ID = re.compile(r'[A-Za-z0-9_-]{1,100}')
EMAIL = re.compile(r'[^\s@<>()"]+@[^\s@<>()"]+\.[A-Za-z]{2,}')


def _valid(draft):
    return (isinstance(draft, dict) and isinstance(draft.get('key'), str) and KEY.fullmatch(draft['key'])
            and isinstance(draft.get('draftId'), str) and DRAFT_ID.fullmatch(draft['draftId'])
            and isinstance(draft.get('recipient'), str) and EMAIL.fullmatch(draft['recipient'].strip()))


def check_drafts(request, service_factory=None, env=None):
    import os
    env = os.environ if env is None else env
    drafts = request.get('drafts') if isinstance(request, dict) else None
    if not isinstance(drafts, list) or not drafts or len(drafts) > MAX_DRAFTS or not all(_valid(d) for d in drafts):
        return {'ok': False, 'code': 'INVALID_REQUEST', 'error': 'Give 1 to ' + str(MAX_DRAFTS) + ' drafts, each with its key, Gmail draft ID and recipient.'}
    # The same Sent check as sending a draft (imported here, so that the reader's other actions do not load it).
    from gmail_send_worker import sent_in_gmail
    try:
        service = (service_factory or _service)()
        mailbox, problem = _own_check(request, service, env)
        if problem:
            return problem
    except Exception as error:
        return _read_error(error)
    results = []
    for d in drafts:
        recipient = d['recipient'].strip()
        try:
            try:
                service.users().drafts().get(userId='me', id=d['draftId'], format='minimal').execute(num_retries=0)
                results.append({'key': d['key'], 'status': 'draft'})
                continue
            except Exception as error:
                if _status(error) != 404:
                    raise
            found = sent_in_gmail(service, {'draftMessageId': d.get('draftMessageId') or '', 'draftSubject': d.get('subject') or '',
                                            'draftCreatedAt': d.get('createdAt')}, recipient, mailbox)
            if found:
                results.append({'key': d['key'], 'status': 'sent', 'messageId': found['messageId'], 'threadId': found.get('threadId', ''),
                                'sentAt': found.get('sentAt') or 0})
            else:
                results.append({'key': d['key'], 'status': 'gone'})
        except Exception as error:
            stopped = _read_error(error)
            if stopped.get('code') == 'THREAD_NOT_FOUND':
                stopped = {'ok': False, 'code': 'READ_FAILED', 'error': 'Gmail could not be read. Nothing was changed.'}
            return {'ok': True, 'mailbox': mailbox, 'results': results, 'stopped': {'code': stopped['code'], 'error': stopped['error']}}
    return {'ok': True, 'mailbox': mailbox, 'results': results}
