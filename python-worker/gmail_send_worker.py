import sys as _sys
from pathlib import Path as _Path
_sys.path.insert(0,str(_Path(__file__).resolve().parent))
from cv_docx import MIME as DOCX_MIME,validate_docx
import base64
import hashlib
import json
import os
import re
import sys
import time
from email import policy
from email.parser import BytesParser
from email.utils import getaddresses
sys.dont_write_bytecode = True
from gmail_draft_worker import _build_message, _gmail_service, reply_details, thread_not_found, THREAD_ID, COMPOSE_SCOPE, READONLY_SCOPE
# Sending needs compose; finding a draft already sent from Gmail reads Sent mail, which needs readonly.
SEND_SCOPES = (COMPOSE_SCOPE, READONLY_SCOPE)

def _send_service():
    return _gmail_service(SEND_SCOPES)
LIMIT = 64 * 1024 * 1024
MESSAGE_ID = re.compile(r'[A-Za-z0-9]{1,64}')

def _http_status(error):
    try:
        return int(getattr(getattr(error, 'resp', None), 'status', 0) or 0)
    except (TypeError, ValueError):
        return 0

def _preflight_failure(error, step):
    # Says which preparation step failed, so the Sending page can say how to fix it. Nothing is retried.
    out = {'ok': False, 'sent': False, 'sendingAttempted': False, 'error': 'SEND_PREFLIGHT_FAILED'}
    status = _http_status(error)
    if step != 'message':
        if status:
            # Google's own reason (for example "Request had insufficient authentication scopes."); never a credential.
            said = re.sub(r'\s+', ' ', str(getattr(error, 'reason', '') or '')).strip()[:200]
            return {**out, 'reason': 'GMAIL_HTTP_ERROR', 'status': status, 'step': step, 'detail': said}
        if type(error).__name__ == 'RefreshError' or isinstance(error, RuntimeError):
            return {**out, 'reason': 'GMAIL_SIGN_IN_FAILED', 'detail': str(error)[:200]}
        return {**out, 'reason': 'GMAIL_UNREACHABLE'}
    if isinstance(error, OSError):
        return {**out, 'reason': 'CV_FILE_UNREADABLE'}
    if isinstance(error, ValueError):
        return {**out, 'reason': 'MESSAGE_INVALID', 'detail': str(error)[:200]}
    return {**out, 'reason': 'MESSAGE_BUILD_FAILED', 'detail': type(error).__name__}

def _bare_subject(value):
    return re.sub(r'(?i)^\s*(re:\s*)+', '', str(value or '')).strip().lower()

def _sent_copy(service, message_id, recipient, account, subject='', not_before_ms=0):
    # One metadata read of a Sent message: it must be sent (not a draft), from this mailbox, to this one recipient.
    meta = service.users().messages().get(userId='me', id=message_id, format='metadata', metadataHeaders=['To', 'From', 'Subject']).execute(num_retries=0)
    labels = meta.get('labelIds') or []
    headers = {}
    for h in (meta.get('payload') or {}).get('headers') or []:
        headers.setdefault(str(h.get('name', '')).lower(), []).append(str(h.get('value', '')))
    to = [a.lower() for _, a in getaddresses(headers.get('to', []))]
    sender = [a.lower() for _, a in getaddresses(headers.get('from', []))]
    if 'SENT' not in labels or 'DRAFT' in labels or to != [recipient.lower()] or sender != [account.lower()]:
        return None
    if subject and _bare_subject((headers.get('subject') or [''])[0]) != _bare_subject(subject):
        return None
    if not_before_ms and int(meta.get('internalDate') or 0) < not_before_ms:
        return None
    return {'messageId': str(meta.get('id') or message_id), 'threadId': str(meta.get('threadId') or ''), 'sentAt': int(meta.get('internalDate') or 0)}

def sent_in_gmail(service, request, recipient, account):
    # The draft is gone from Gmail: was it sent from Gmail itself? Read-only, no retries.
    # 1. The draft's own message, which Gmail keeps (labelled SENT) when the draft is sent there.
    draft_message = str(request.get('draftMessageId') or '')
    if MESSAGE_ID.fullmatch(draft_message):
        try:
            found = _sent_copy(service, draft_message, recipient, account)
            if found:
                return found
        except Exception as error:
            if _http_status(error) != 404:
                raise
    # 2. A Sent email to the same recipient with the same subject, sent after the draft was created.
    subject = str(request.get('draftSubject') or '').strip()
    created = request.get('draftCreatedAt')
    if not subject or type(created) not in (int, float) or created <= 0:
        return None
    query = 'in:sent to:' + recipient + ' after:' + str(int(created // 1000) - 60)
    listed = service.users().messages().list(userId='me', q=query, maxResults=5).execute(num_retries=0)
    for row in (listed.get('messages') or [])[:5]:
        key = str(row.get('id') or '')
        if MESSAGE_ID.fullmatch(key):
            found = _sent_copy(service, key, recipient, account, subject, int(created))
            if found:
                return found
    return None

def process_send(request, service_factory=None, env=None):
    env = os.environ if env is None else env
    def failed(code):
        return {'ok': False, 'sent': False, 'sendingAttempted': False, 'error': code}
    if not isinstance(request, dict) or request.get('action') not in ('prepare', 'commit'):
        return failed('ACTION_INVALID')
    if any(str(env.get(k, '')).strip().lower() != 'true' for k in ('ENABLE_GMAIL', 'ENABLE_GMAIL_SENDING')):
        return failed('SENDING_DISABLED')
    account = str(env.get('GMAIL_FROM_ADDRESS', '')).strip()
    recipient = str(request.get('recipient', '')).strip()
    if not re.fullmatch(r'[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+', account) or request.get('expectedAddress', '').lower() != account.lower():
        return failed('SENDER_CONFIGURATION_CHANGED')
    if not re.fullmatch(r'[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+', recipient):
        return failed('RECIPIENT_INVALID')
    mode = request.get('mode')
    if mode not in ('new', 'draft', 'repeat'):
        return failed('MODE_INVALID')
    step = 'sign-in'
    try:
        service = (service_factory or _send_service)()
        mailbox = str(service.users().getProfile(userId='me').execute(num_retries=0).get('emailAddress', '')).strip()
        if mailbox.lower() != account.lower():
            return failed('MAILBOX_MISMATCH')
        step = 'gmail'
        if request['action'] == 'prepare':
            if mode == 'draft':
                if not isinstance(request.get('draftId'), str) or not request['draftId']:
                    return failed('DRAFT_ID_MISSING')
                try:
                    result = service.users().drafts().get(userId='me', id=request['draftId'], format='raw').execute(num_retries=0)
                except Exception as error:
                    if _http_status(error) != 404:
                        raise
                    found = sent_in_gmail(service, request, recipient, account)
                    if found:
                        return {'ok': False, 'sent': False, 'sendingAttempted': False, 'error': 'DRAFT_SENT_IN_GMAIL', 'sentInGmail': True, 'sendingAccount': mailbox, **found}
                    return failed('DRAFT_NOT_FOUND')
                raw = result.get('message', {}).get('raw', '')
                draft_thread = str(result.get('message', {}).get('threadId', ''))
            else:
                step = 'message'
                draft = request.get('draft', {})
                draft_thread = (reply_details(draft) or {}).get('threadId', '')
                message = _build_message(draft, account)
                parts = list(message.iter_attachments())
                if len(parts) != 1 or hashlib.sha256(parts[0].get_payload(decode=True)).hexdigest() != (draft.get('attachment') or {}).get('sha256'):
                    return failed('CV_BYTES_CHANGED')
                raw = base64.urlsafe_b64encode(message.as_bytes()).decode('ascii')
        else:
            if request.get('confirmed') is not True:
                return failed('CONFIRMATION_REQUIRED')
            if type(request.get('expiresAt')) not in (int, float) or request['expiresAt'] <= time.time() * 1000:
                return failed('CONFIRMATION_EXPIRED')
            raw = request.get('raw', '')
        step = 'message'
        if not isinstance(raw, str) or not raw or len(raw) > LIMIT:
            return failed('MESSAGE_TOO_LARGE')
        data = base64.b64decode(raw + '=' * (-len(raw) % 4), altchars=b'-_', validate=True)
        if len(data) > 32 * 1024 * 1024:
            return failed('MESSAGE_TOO_LARGE')
        digest = hashlib.sha256(data).hexdigest()
        message = BytesParser(policy=policy.default).parsebytes(data)
        if len(message.get_all('To', [])) != 1 or [a.lower() for _, a in getaddresses(message.get_all('To', []))] != [recipient.lower()]:
            return failed('RECIPIENT_CHANGED')
        if len(message.get_all('From', [])) != 1 or [a.lower() for _, a in getaddresses(message.get_all('From', []))] != [account.lower()]:
            return failed('SENDER_CHANGED')
        if any(message.get_all(k) for k in ('Cc', 'Bcc', 'Sender', 'Resent-To', 'Resent-Cc', 'Resent-Bcc')):
            return failed('EXTRA_RECIPIENT_OR_SENDER_HEADERS')
        subject = str(message.get('Subject', ''))
        if len(message.get_all('Subject', [])) != 1 or not subject.strip() or len(subject) > 300 or any(c in subject for c in '\r\n'):
            return failed('SUBJECT_INVALID')
        attachments = []
        for part in message.iter_attachments():
            content = part.get_payload(decode=True) or b''
            attachments.append({'name': part.get_filename() or 'attachment', 'sizeBytes': len(content), 'sha256': hashlib.sha256(content).hexdigest(), 'type': part.get_content_type()})
        if len(attachments) != 1 or attachments[0]['type'] not in ['application/pdf',DOCX_MIME] or attachments[0]['sizeBytes'] > 20 * 1024 * 1024:
            return failed('ONE_PDF_OR_DOCX_CV_REQUIRED')
        plain, html = message.get_body(preferencelist=('plain',)), message.get_body(preferencelist=('html',))
        if plain is None or html is None:
            return failed('BOTH_BODIES_REQUIRED')
        plain_text, html_text = plain.get_content(), html.get_content()
        if len(plain_text) > 100000 or len(html_text) > 300000:
            return failed('BODY_TOO_LARGE')
        extension='.docx' if attachments[0]['type']==DOCX_MIME else '.pdf'
        if not attachments[0]['name'].lower().endswith(extension):return failed('CV_FILENAME_MISMATCH')
        if extension=='.docx':validate_docx(list(message.iter_attachments())[0].get_payload(decode=True))
        # A reply in the recruiter's thread (it has In-Reply-To) is sent only into that thread: never as a new email.
        thread_id = ''
        if message.get('In-Reply-To'):
            thread_id = draft_thread if request['action'] == 'prepare' else str(request.get('threadId', ''))
            if not THREAD_ID.fullmatch(thread_id or ''):
                return failed('REPLY_THREAD_MISSING')
            if not re.match(r'(?i)^re:', subject.strip()):
                return failed('REPLY_SUBJECT_CHANGED')
        summary = {'recipient': recipient, 'subject': subject, 'attachments': attachments, 'contentHash': digest, 'bodyPlainText': plain_text, 'bodyHtml': html_text}
        if request['action'] == 'prepare':
            return {'ok': True, 'sent': False, 'sendingAttempted': False, 'sendingAccount': mailbox, 'raw': raw, 'summary': summary, 'threadId': thread_id}
        if request.get('expectedHash') != digest:
            return failed('APPROVED_MESSAGE_CHANGED')
        step = 'gmail'
        if mode == 'draft':
            current = service.users().drafts().get(userId='me', id=request['draftId'], format='raw').execute(num_retries=0)
            value = current.get('message', {}).get('raw', '')
            if hashlib.sha256(base64.b64decode(value + '=' * (-len(value) % 4), altchars=b'-_', validate=True)).hexdigest() != digest:
                return failed('GMAIL_DRAFT_CHANGED_AFTER_CONFIRMATION')
            if thread_id and str(current.get('message', {}).get('threadId', '')) != thread_id:
                return failed('REPLY_THREAD_MISSING')
    except Exception as error:
        return _preflight_failure(error, step)
    if request['expiresAt'] <= time.time() * 1000:
        return failed('CONFIRMATION_EXPIRED')
    try:
        if mode == 'draft':
            response = service.users().drafts().send(userId='me', body={'id': request['draftId'], 'message': {'raw': raw, **({'threadId': thread_id} if thread_id else {})}}).execute(num_retries=0)
        else:
            response = service.users().messages().send(userId='me', body={'raw': raw, **({'threadId': thread_id} if thread_id else {})}).execute(num_retries=0)
        key = response.get('id')
        if not isinstance(key, str) or not key or key.lower().startswith('local-'):
            raise ValueError('Unconfirmed ID')
        return {'ok': True, 'sent': True, 'sendingAttempted': True, 'sendingAccount': mailbox, 'messageId': key, 'threadId': response.get('threadId', '')}
    except Exception as error:
        if thread_id and thread_not_found(error):
            return failed('REPLY_THREAD_GONE')
        return {'ok': False, 'sent': False, 'sendingAttempted': True, 'unknown': True, 'error': 'SEND_OUTCOME_UNCERTAIN'}

if __name__ == '__main__':
    try:
        raw = sys.stdin.buffer.read(LIMIT + 1)
        if len(raw) > LIMIT:
            raise ValueError('Too large')
        sys.stdout.buffer.write(json.dumps(process_send(json.loads(raw.decode('utf-8'))), ensure_ascii=True).encode('utf-8'))
    except Exception:
        sys.exit(1)
