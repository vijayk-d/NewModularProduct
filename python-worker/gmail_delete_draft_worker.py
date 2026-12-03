"""Delete Gmail drafts that JobApp created. Never sends; never retries.

Input (stdin JSON): {"action": "delete_drafts", "expectedAddress": "...", "drafts": [{"queueId": "...", "draftId": "..."}]}
Each draft is reported as deleted, already_gone (Gmail answered 404) or failed with its real reason.
"""
import json
import os
import re
import sys
sys.dont_write_bytecode = True
from gmail_draft_worker import _gmail_service


def _reason(error):
    """A short, real reason (for example invalid_grant or HTTP 403) without tokens or message bodies."""
    text = str(error or '')
    lowered = text.lower()
    if 'invalid_grant' in lowered:
        return 'invalid_grant'
    status = getattr(getattr(error, 'resp', None), 'status', None)
    if status:
        detail = ''
        try:
            content = json.loads(getattr(error, 'content', b'').decode('utf-8', 'replace'))
            detail = str(content.get('error', {}).get('message', ''))
        except Exception:
            detail = ''
        return ('HTTP ' + str(status) + (': ' + detail if detail else '')).strip()[:200]
    text = re.sub(r'\s+', ' ', text).strip()
    return (type(error).__name__ + (': ' + text if text else ''))[:200]


def _status(error):
    try:
        return int(getattr(getattr(error, 'resp', None), 'status', 0) or 0)
    except (TypeError, ValueError):
        return 0


def process_delete_request(request, service_factory=None, env=None):
    env = os.environ if env is None else env
    drafts = request.get('drafts') if isinstance(request, dict) else None
    valid = isinstance(drafts, list) and 1 <= len(drafts) <= 100 and all(
        isinstance(d, dict) and isinstance(d.get('queueId'), str) and d['queueId'] and
        isinstance(d.get('draftId'), str) and d['draftId'] and not d['draftId'].lower().startswith('local-') for d in drafts)
    if not isinstance(request, dict) or request.get('action') != 'delete_drafts' or not valid or \
            len({d['queueId'] for d in drafts}) != len(drafts):
        raise ValueError('Only explicit delete_drafts requests with 1 to 100 distinct drafts are supported.')

    def all_failed(reason):
        return {'sent': 0, 'deleted': 0, 'alreadyGone': 0, 'failed': len(drafts), 'profileVerified': False,
            'details': [{'queueId': d['queueId'], 'draftId': d['draftId'], 'status': 'failed',
                'deleteAttempted': False, 'reason': reason} for d in drafts]}

    if str(env.get('ENABLE_GMAIL_DRAFT_CREATION', '')).strip().lower() != 'true':
        return all_failed('Gmail draft actions are disabled')
    expected = str(env.get('GMAIL_FROM_ADDRESS', '')).strip()
    if not expected or str(request.get('expectedAddress', '')).strip().lower() != expected.lower():
        return all_failed('The sending account changed')
    try:
        service = (service_factory or _gmail_service)()
        profile = service.users().getProfile(userId='me').execute()
    except Exception as error:
        return all_failed(_reason(error))
    mailbox = str(profile.get('emailAddress', '')).strip()
    if not mailbox or mailbox.lower() != expected.lower():
        return all_failed('The signed-in Gmail mailbox does not match the configured sender')
    details = []
    for draft in drafts:
        row = {'queueId': draft['queueId'], 'draftId': draft['draftId'], 'deleteAttempted': True}
        try:
            service.users().drafts().delete(userId='me', id=draft['draftId']).execute()
            row['status'] = 'deleted'
        except Exception as error:
            if _status(error) == 404:
                row['status'] = 'already_gone'
            else:
                row['status'] = 'failed'
                row['reason'] = _reason(error)
        details.append(row)
    return {'sent': 0, 'profileVerified': True, 'sendingAccount': mailbox,
        'deleted': sum(r['status'] == 'deleted' for r in details),
        'alreadyGone': sum(r['status'] == 'already_gone' for r in details),
        'failed': sum(r['status'] == 'failed' for r in details), 'details': details}


if __name__ == '__main__':
    try:
        text = sys.stdin.read(1024 * 1024 + 1)
        if len(text) > 1024 * 1024:
            raise ValueError('Too large')
        print(json.dumps(process_delete_request(json.loads(text))))
    except Exception as error:
        print('Draft delete worker rejected its request: ' + _reason(error), file=sys.stderr)
        sys.exit(1)
