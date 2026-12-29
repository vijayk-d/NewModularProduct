"""Read-only: find the replies to an application email: in the threads of the emails you sent, and recent messages from its contacts.
Also lists the last two weeks' threads from one sender address you give and reads one of them, for adding a recruiter's emailed advert (list_recent_threads, read_thread).

Reads only those threads and messages. Never sends, drafts, labels, archives or marks anything as read (threads.get does not change
read state). Needs the gmail.readonly permission; without it the result says SCOPE_MISSING and nothing else happens.
Input (stdin JSON): {"action": "find_replies", "expectedAddress": "...", "threads": [{"threadId", "sentMessageId"}], "fromAddresses": [...], "after": "YYYY/MM/DD"}.
"""
import base64
import html
import json
import os
import re
import sys
from email.utils import parseaddr

MAX_BODY = 8000
QUOTE_START = [re.compile(r'^On .{3,200}wrote:\s*$'), re.compile(r'^-{2,}\s*Original Message\s*-{2,}', re.I),
               re.compile(r'^_{8,}\s*$'), re.compile(r'^From:\s.+', re.I)]


def _header(headers, name):
    for h in headers or []:
        if str(h.get('name', '')).lower() == name.lower():
            return str(h.get('value', ''))
    return ''


def _decode(data):
    # Some senders label Windows-1252 text as UTF-8 (a "£" arrives as byte A3), so fall back rather than lose characters.
    try:
        raw = base64.urlsafe_b64decode(str(data) + '=' * (-len(str(data)) % 4))
    except Exception:
        return ''
    try:
        return raw.decode('utf-8')
    except UnicodeDecodeError:
        return raw.decode('cp1252', 'replace')


def _parts(payload):
    yield payload
    for p in payload.get('parts') or []:
        yield from _parts(p)


def _html_to_text(value):
    value = re.sub(r'(?is)<(script|style).*?</\1>', '', value)
    value = re.sub(r'(?i)<br\s*/?>|</p>|</div>|</li>|</td>|</tr>|</table>|</h[1-6]>', '\n', value)
    value = re.sub(r'<[^>]+>', '', value)
    return html.unescape(value)


def body_text(payload):
    plain = [_decode(p.get('body', {}).get('data', '')) for p in _parts(payload) if p.get('mimeType') == 'text/plain' and p.get('body', {}).get('data')]
    if plain:
        return '\n'.join(plain)
    rich = [_decode(p.get('body', {}).get('data', '')) for p in _parts(payload) if p.get('mimeType') == 'text/html' and p.get('body', {}).get('data')]
    return _html_to_text('\n'.join(rich))


def without_quoted(text):
    """Keeps their new text only: stops at the quoted earlier message and drops '>' lines."""
    out = []
    for line in str(text).replace('\r\n', '\n').split('\n'):
        if any(p.match(line.strip()) for p in QUOTE_START):
            break
        if line.lstrip().startswith('>'):
            continue
        out.append(line.rstrip())
    return re.sub(r'\n{3,}', '\n\n', '\n'.join(out)).strip()


def replies_in_thread(thread, own_address, sent_message_id=''):
    messages = sorted(thread.get('messages') or [], key=lambda m: int(m.get('internalDate') or 0))
    ids = [m.get('id') for m in messages]
    start = ids.index(sent_message_id) + 1 if sent_message_id and sent_message_id in ids else 0
    own = own_address.strip().lower()
    out = []
    for m in messages[start:]:
        headers = (m.get('payload') or {}).get('headers')
        name, address = parseaddr(_header(headers, 'From'))
        if not address or address.lower() == own:
            continue
        text = without_quoted(body_text(m.get('payload') or {}))[:MAX_BODY]
        out.append({'messageId': m.get('id', ''), 'fromName': name, 'fromAddress': address, 'date': _header(headers, 'Date'),
                    'subject': _header(headers, 'Subject'), 'text': text or str(m.get('snippet', ''))[:MAX_BODY]})
    return out


def _service():
    from google.oauth2.credentials import Credentials
    from googleapiclient.discovery import build
    keys = ['GMAIL_OAUTH_CLIENT_ID', 'GMAIL_OAUTH_CLIENT_SECRET', 'GMAIL_OAUTH_REFRESH_TOKEN']
    if not all(os.getenv(k, '').strip() for k in keys):
        raise ValueError('OAuth configuration missing')
    credentials = Credentials(token=None, refresh_token=os.environ[keys[2]], token_uri='https://oauth2.googleapis.com/token',
                              client_id=os.environ[keys[0]], client_secret=os.environ[keys[1]])
    return build('gmail', 'v1', credentials=credentials, cache_discovery=False)


def _status(error):
    return getattr(getattr(error, 'resp', None), 'status', None) or getattr(error, 'status_code', None)


EMAIL = re.compile(r'[^\s@<>()"]+@[^\s@<>()"]+\.[A-Za-z]{2,}')
MAX_THREADS, MAX_ADDRESSES, MAX_FOUND = 5, 20, 10


def _reply(m, own):
    headers = (m.get('payload') or {}).get('headers')
    name, address = parseaddr(_header(headers, 'From'))
    if not address or address.lower() == own:
        return None
    text = without_quoted(body_text(m.get('payload') or {}))[:MAX_BODY]
    return {'messageId': m.get('id', ''), 'threadId': m.get('threadId', ''), 'internalDate': int(m.get('internalDate') or 0), 'fromName': name, 'fromAddress': address,
            'date': _header(headers, 'Date'), 'subject': _header(headers, 'Subject'), 'text': text or str(m.get('snippet', ''))[:MAX_BODY]}


TRACKING_QUERY = 'from:(mailsuite.com OR mailtrack.io)'
MAX_ALERTS, MAX_ALERT_TEXT = 100, 4000


def find_tracking_alerts(request, service_factory=None, env=os.environ):
    """find_tracking_alerts: the open and click alert emails your email tracker (Mailsuite, formerly Mailtrack) sent to
    this mailbox since a date. A fixed search; read-only; at most MAX_ALERTS, newest first."""
    expected = str(request.get('expectedAddress', '')).strip()
    if not expected or expected.lower() != str(env.get('GMAIL_FROM_ADDRESS', '')).strip().lower():
        return {'ok': False, 'code': 'SENDER_MISMATCH', 'error': 'The configured Gmail address does not match.'}
    after = str(request.get('after', '') or '')
    if not re.fullmatch(r'\d{4}/\d{2}/\d{2}', after):
        return {'ok': False, 'code': 'INVALID_REQUEST', 'error': 'Invalid search date.'}
    try:
        service = (service_factory or _service)()
        mailbox = str(service.users().getProfile(userId='me').execute().get('emailAddress', ''))
        if mailbox.lower() != expected.lower():
            return {'ok': False, 'code': 'SENDER_MISMATCH', 'error': 'The authorised Gmail mailbox is not the configured sender.'}
        listed = service.users().messages().list(userId='me', q=TRACKING_QUERY + ' after:' + after, maxResults=MAX_ALERTS).execute().get('messages') or []
        alerts = []
        for item in listed[:MAX_ALERTS]:
            m = service.users().messages().get(userId='me', id=item['id'], format='full').execute()
            headers = (m.get('payload') or {}).get('headers')
            text = re.sub(r'[ \t]+', ' ', body_text(m.get('payload') or {}))
            alerts.append({'messageId': m.get('id', ''), 'internalDate': int(m.get('internalDate') or 0), 'subject': _header(headers, 'Subject'),
                           'text': (text.strip() or str(m.get('snippet', '')))[:MAX_ALERT_TEXT]})
    except Exception as error:
        status, text = _status(error), str(error)
        if status == 403 or 'insufficient' in text.lower() or 'scope' in text.lower():
            return {'ok': False, 'code': 'SCOPE_MISSING', 'error': 'Gmail has not granted read access. Re-authorise Gmail with read-only access first.'}
        return {'ok': False, 'code': 'READ_FAILED', 'error': 'Gmail could not be read. Nothing was changed.'}
    alerts.sort(key=lambda a: -a['internalDate'])
    return {'ok': True, 'mailbox': mailbox, 'alerts': alerts}


JOB_ALERT_QUERY = 'from:jobalerts-noreply@linkedin.com'
# Job Scout boards: each source id maps to one fixed sender search. No other search is accepted.
JOB_ALERT_QUERIES = {'linkedin': JOB_ALERT_QUERY, 'careeralert': 'from:alerts@careeralert.co.uk'}
MAX_JOB_ALERTS, MAX_JOB_ALERT_TEXT = 30, 30000
JOB_HREF = re.compile(r'(?is)<a\b[^>]*\bhref\s*=\s*["\']([^"\']+)["\'][^>]*>(.*?)</a>')


def job_alert_text(payload):
    """The alert as text with its job links kept: plain text when the email has it, otherwise the HTML with each link's
    address written after its text (an HTML-only alert would otherwise lose the linkedin.com/jobs/view links)."""
    plain = [_decode(p.get('body', {}).get('data', '')) for p in _parts(payload) if p.get('mimeType') == 'text/plain' and p.get('body', {}).get('data')]
    if plain:
        return '\n'.join(plain)
    rich = '\n'.join(_decode(p.get('body', {}).get('data', '')) for p in _parts(payload) if p.get('mimeType') == 'text/html' and p.get('body', {}).get('data'))
    rich = JOB_HREF.sub(lambda m: m.group(2) + '\n' + html.unescape(m.group(1)) + '\n' if '/jobs/view/' in m.group(1) else m.group(2), rich)
    return _html_to_text(rich)


def find_job_alerts(request, service_factory=None, env=os.environ):
    """find_job_alerts: one board's job-alert emails received since a date, for Job Scout. source picks the board
    (default linkedin, from jobalerts-noreply@linkedin.com; see JOB_ALERT_QUERIES). A fixed search; read-only
    (messages.list and messages.get only, which change no read state or labels); at most MAX_JOB_ALERTS, newest first."""
    expected = str(request.get('expectedAddress', '')).strip()
    if not expected or expected.lower() != str(env.get('GMAIL_FROM_ADDRESS', '')).strip().lower():
        return {'ok': False, 'code': 'SENDER_MISMATCH', 'error': 'The configured Gmail address does not match.'}
    after = str(request.get('after', '') or '')
    if not re.fullmatch(r'\d{4}/\d{2}/\d{2}', after):
        return {'ok': False, 'code': 'INVALID_REQUEST', 'error': 'Invalid search date.'}
    query = JOB_ALERT_QUERIES.get(str(request.get('source') or 'linkedin'))
    if not query:
        return {'ok': False, 'code': 'INVALID_REQUEST', 'error': 'Unknown job-alert source.'}
    try:
        service = (service_factory or _service)()
        mailbox = str(service.users().getProfile(userId='me').execute().get('emailAddress', ''))
        if mailbox.lower() != expected.lower():
            return {'ok': False, 'code': 'SENDER_MISMATCH', 'error': 'The authorised Gmail mailbox is not the configured sender.'}
        listed = service.users().messages().list(userId='me', q=query + ' after:' + after, maxResults=MAX_JOB_ALERTS).execute().get('messages') or []
        alerts = []
        for item in listed[:MAX_JOB_ALERTS]:
            m = service.users().messages().get(userId='me', id=item['id'], format='full').execute()
            headers = (m.get('payload') or {}).get('headers')
            text = re.sub(r'[ \t]+', ' ', job_alert_text(m.get('payload') or {}))
            alerts.append({'messageId': m.get('id', ''), 'internalDate': int(m.get('internalDate') or 0), 'subject': _header(headers, 'Subject'),
                           'text': (text.strip() or str(m.get('snippet', '')))[:MAX_JOB_ALERT_TEXT]})
    except Exception as error:
        status, text = _status(error), str(error)
        if status == 403 or 'insufficient' in text.lower() or 'scope' in text.lower():
            return {'ok': False, 'code': 'SCOPE_MISSING', 'error': 'Gmail has not granted read access. Re-authorise Gmail with read-only access first.'}
        return {'ok': False, 'code': 'READ_FAILED', 'error': 'Gmail could not be read. Nothing was changed.'}
    alerts.sort(key=lambda a: -a['internalDate'])
    return {'ok': True, 'mailbox': mailbox, 'alerts': alerts}


# Portal confirmations: one fixed search for "we have received your application" emails. LinkedIn's own (Easy Apply) are left
# out. The phrases match the subject or the message, because some portals put only the job title in the subject.
PORTAL_CONFIRMATION_QUERY = ('-from:linkedin.com -from:me {"thank you for applying" "thanks for applying" "thank you for your application" '
                             '"received your application" "application has been received" "application received" "application submitted" '
                             '"taking the time to apply" "review your application" "reviewing your application"}')
MAX_CONFIRMATIONS, MAX_CONFIRMATION_TEXT = 60, 6000


def find_portal_confirmations(request, service_factory=None, env=os.environ):
    """find_portal_confirmations: likely application confirmations received since a date. Read-only (messages.list and
    messages.get only); one pass, at most MAX_CONFIRMATIONS, newest first; complete is False when Gmail had more."""
    after = str(request.get('after', '') or '')
    if not re.fullmatch(r'\d{4}/\d{2}/\d{2}', after):
        return {'ok': False, 'code': 'INVALID_REQUEST', 'error': 'Invalid search date.'}
    try:
        service = (service_factory or _service)()
        mailbox, refused = _own_check(request, service, env)
        if refused:
            return refused
        listed = service.users().messages().list(userId='me', q=PORTAL_CONFIRMATION_QUERY + ' after:' + after, maxResults=MAX_CONFIRMATIONS).execute()
        emails = []
        for item in (listed.get('messages') or [])[:MAX_CONFIRMATIONS]:
            m = service.users().messages().get(userId='me', id=item['id'], format='full').execute()
            payload = m.get('payload') or {}
            name, address = parseaddr(_header(payload.get('headers'), 'From'))
            text = re.sub(r'[ \t]+', ' ', body_text(payload)).strip() or html.unescape(str(m.get('snippet', '')))
            emails.append({'messageId': m.get('id', ''), 'internalDate': int(m.get('internalDate') or 0), 'subject': _header(payload.get('headers'), 'Subject')[:300],
                           'fromName': name[:200], 'fromAddress': address[:320], 'text': text[:MAX_CONFIRMATION_TEXT]})
    except Exception as error:
        return _read_error(error)
    emails.sort(key=lambda e: -e['internalDate'])
    return {'ok': True, 'mailbox': mailbox, 'emails': emails, 'complete': not listed.get('nextPageToken')}


# Recruiter emails for "Add an advert from any job site": the threads of the last two weeks from ONE sender address you
# give, then one chosen thread. Nothing else in the mailbox is searched or listed.
# Read-only: threads.list and threads.get only (no labels, no read state, no drafts, nothing sent). One call each; no retries.
MAX_RECENT_THREADS, MAX_THREAD_TEXT = 40, 40000
SENDER = re.compile(r"[A-Za-z0-9._%+'-]{1,64}@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,63}")


def _own_check(request, service, env):
    expected = str(request.get('expectedAddress', '')).strip()
    if not expected or expected.lower() != str(env.get('GMAIL_FROM_ADDRESS', '')).strip().lower():
        return None, {'ok': False, 'code': 'SENDER_MISMATCH', 'error': 'The configured Gmail address does not match.'}
    mailbox = str(service.users().getProfile(userId='me').execute().get('emailAddress', ''))
    if mailbox.lower() != expected.lower():
        return None, {'ok': False, 'code': 'SENDER_MISMATCH', 'error': 'The authorised Gmail mailbox is not the configured sender.'}
    return mailbox, None


def _refused(error):
    # Google's own reason (for example "User-rate limit exceeded"); never a credential.
    said = re.sub(r'\s+', ' ', str(getattr(error, 'reason', '') or '')).strip()[:200]
    return {'ok': False, 'code': 'GMAIL_REFUSED', 'status': _status(error),
            'error': 'Gmail refused the request (error ' + str(_status(error)) + (': ' + said.rstrip('.') if said else '') + '). Wait a few minutes, then try again. Nothing was changed.'}


def _scope_missing(error):
    text = (str(error) + ' ' + str(getattr(error, 'reason', '') or '')).lower()
    return 'insufficient' in text or 'scope' in text


def _read_error(error):
    status = _status(error)
    if _scope_missing(error):
        return {'ok': False, 'code': 'SCOPE_MISSING', 'error': 'Gmail has not granted read access. Re-authorise Gmail with read-only access first.'}
    if status in (403, 429):
        return _refused(error)
    if status == 404:
        return {'ok': False, 'code': 'THREAD_NOT_FOUND', 'error': 'That email thread is no longer in Gmail.'}
    return {'ok': False, 'code': 'READ_FAILED', 'error': 'Gmail could not be read. Nothing was changed.'}


def list_recent_threads(request, service_factory=None, env=os.environ):
    """list_recent_threads: the threads since a date (YYYY/MM/DD) with a message from one sender address, newest first,
    with the subject and date of that sender's first message. At most MAX_RECENT_THREADS."""
    if not str(env.get('GMAIL_FROM_ADDRESS', '')).strip() or str(request.get('expectedAddress', '')).strip().lower() != str(env.get('GMAIL_FROM_ADDRESS', '')).strip().lower():
        return {'ok': False, 'code': 'SENDER_MISMATCH', 'error': 'The configured Gmail address does not match.'}
    after = str(request.get('after', '') or '')
    if not re.fullmatch(r'\d{4}/\d{2}/\d{2}', after):
        return {'ok': False, 'code': 'INVALID_REQUEST', 'error': 'Invalid search date.'}
    sender = str(request.get('fromAddress', '') or '').strip().lower()
    if not SENDER.fullmatch(sender):
        return {'ok': False, 'code': 'INVALID_REQUEST', 'error': 'Enter one full email address to search for.'}
    try:
        service = (service_factory or _service)()
        mailbox, refused = _own_check(request, service, env)
        if refused:
            return refused
        q = 'from:' + sender + ' after:' + after
        listed = service.users().threads().list(userId='me', q=q, maxResults=MAX_RECENT_THREADS).execute().get('threads') or []
        threads = []
        for item in listed[:MAX_RECENT_THREADS]:
            thread = service.users().threads().get(userId='me', id=item['id'], format='metadata', metadataHeaders=['From', 'Subject', 'Date']).execute()
            messages = sorted(thread.get('messages') or [], key=lambda m: int(m.get('internalDate') or 0))
            first = None
            for m in messages:
                name, address = parseaddr(_header((m.get('payload') or {}).get('headers'), 'From'))
                if address and address.lower() == sender:
                    first = (m, name, address)
                    break
            if not first:
                continue
            m, name, address = first
            headers = (m.get('payload') or {}).get('headers')
            threads.append({'threadId': str(thread.get('id') or item['id']), 'subject': _header(headers, 'Subject')[:300], 'fromName': name[:160],
                            'fromAddress': address[:254], 'date': _header(headers, 'Date')[:80], 'internalDate': int(m.get('internalDate') or 0),
                            'latestDate': int(messages[-1].get('internalDate') or 0), 'messageCount': len(messages),
                            'snippet': html.unescape(str(m.get('snippet', '')))[:240]})
    except Exception as error:
        return _read_error(error)
    threads.sort(key=lambda t: -t['latestDate'])
    return {'ok': True, 'mailbox': mailbox, 'threads': threads}


MAX_REPLIED_PAGES, REPLIED_PAGE = 4, 500


def list_replied_threads(request, service_factory=None, env=os.environ):
    """list_replied_threads: the IDs of the threads with a message from someone else since a date (YYYY/MM/DD), for
    Apply-online leads. IDs only (no content), at most 2,000 messages listed. Read-only."""
    after = str(request.get('after', '') or '')
    if not re.fullmatch(r'\d{4}/\d{2}/\d{2}', after):
        return {'ok': False, 'code': 'INVALID_REQUEST', 'error': 'Invalid search date.'}
    try:
        service = (service_factory or _service)()
        mailbox, refused = _own_check(request, service, env)
        if refused:
            return refused
        ids, token, pages = [], None, 0
        while pages < MAX_REPLIED_PAGES:
            args = {'userId': 'me', 'q': 'after:' + after + ' -from:me -in:chats', 'maxResults': REPLIED_PAGE}
            if token:
                args['pageToken'] = token
            page = service.users().messages().list(**args).execute()
            pages += 1
            for m in page.get('messages') or []:
                thread = str(m.get('threadId') or '')
                if re.fullmatch(r'[A-Za-z0-9]{1,40}', thread) and thread not in ids:
                    ids.append(thread)
            token = page.get('nextPageToken')
            if not token:
                break
    except Exception as error:
        return _read_error(error)
    return {'ok': True, 'mailbox': mailbox, 'threadIds': ids, 'complete': not token}


def read_thread(request, service_factory=None, env=os.environ):
    """read_thread: the first message from the given sender address in one thread (the recruiter's approach), as text
    without the quoted earlier messages. Returns its sender, Reply-To, subject and date. Read-only."""
    thread_id = str(request.get('threadId', '') or '')
    if not re.fullmatch(r'[A-Za-z0-9]{1,40}', thread_id):
        return {'ok': False, 'code': 'INVALID_THREAD', 'error': 'A Gmail thread ID is not valid.'}
    sender = str(request.get('fromAddress', '') or '').strip().lower()
    if not SENDER.fullmatch(sender):
        return {'ok': False, 'code': 'INVALID_REQUEST', 'error': 'Enter one full email address to search for.'}
    if not str(env.get('GMAIL_FROM_ADDRESS', '')).strip() or str(request.get('expectedAddress', '')).strip().lower() != str(env.get('GMAIL_FROM_ADDRESS', '')).strip().lower():
        return {'ok': False, 'code': 'SENDER_MISMATCH', 'error': 'The configured Gmail address does not match.'}
    try:
        service = (service_factory or _service)()
        mailbox, refused = _own_check(request, service, env)
        if refused:
            return refused
        thread = service.users().threads().get(userId='me', id=thread_id, format='full').execute()
        messages = sorted(thread.get('messages') or [], key=lambda m: int(m.get('internalDate') or 0))
        for m in messages:
            headers = (m.get('payload') or {}).get('headers')
            name, address = parseaddr(_header(headers, 'From'))
            if not address or address.lower() != sender:
                continue
            _, reply_to = parseaddr(_header(headers, 'Reply-To'))
            text = without_quoted(body_text(m.get('payload') or {}))
            text = re.sub(r'[ \t]+\n', '\n', re.sub(r'[ \t ]+', ' ', text)).strip()
            return {'ok': True, 'mailbox': mailbox, 'messages': [{
                'threadId': thread_id, 'messageId': str(m.get('id', '')), 'fromName': name[:160], 'fromAddress': address[:254],
                'replyTo': reply_to[:254], 'subject': _header(headers, 'Subject')[:300], 'date': _header(headers, 'Date')[:80],
                # For replying in this thread later: Gmail threads a reply only with In-Reply-To/References from these.
                'rfcMessageId': _header(headers, 'Message-ID').strip()[:252], 'references': ' '.join(_header(headers, 'References').split())[:4000],
                'internalDate': int(m.get('internalDate') or 0), 'text': (text or html.unescape(str(m.get('snippet', ''))))[:MAX_THREAD_TEXT]}]}
        return {'ok': False, 'code': 'NO_OTHER_SENDER', 'error': 'This thread has no email from that address.'}
    except Exception as error:
        return _read_error(error)


def process_request(request, service_factory=None, env=os.environ):
    """find_replies: replies in the threads of emails you sent (by thread ID, or found from the sent message ID), plus
    recent messages from this application's contact addresses. Read-only; at most MAX_FOUND replies, newest first."""
    if isinstance(request, dict) and request.get('action') == 'find_tracking_alerts':
        return find_tracking_alerts(request, service_factory, env)
    if isinstance(request, dict) and request.get('action') == 'find_job_alerts':
        return find_job_alerts(request, service_factory, env)
    if isinstance(request, dict) and request.get('action') == 'find_portal_confirmations':
        return find_portal_confirmations(request, service_factory, env)
    if isinstance(request, dict) and request.get('action') == 'list_recent_threads':
        return list_recent_threads(request, service_factory, env)
    if isinstance(request, dict) and request.get('action') == 'read_thread':
        return read_thread(request, service_factory, env)
    if isinstance(request, dict) and request.get('action') == 'list_replied_threads':
        return list_replied_threads(request, service_factory, env)
    if isinstance(request, dict) and request.get('action') == 'check_drafts':
        from gmail_draft_check import check_drafts
        return check_drafts(request, service_factory, env)
    if not isinstance(request, dict) or request.get('action') != 'find_replies':
        return {'ok': False, 'code': 'INVALID_REQUEST', 'error': 'Only reading replies is allowed.'}
    expected = str(request.get('expectedAddress', '')).strip()
    if not expected or expected.lower() != str(env.get('GMAIL_FROM_ADDRESS', '')).strip().lower():
        return {'ok': False, 'code': 'SENDER_MISMATCH', 'error': 'The configured Gmail address does not match.'}
    threads = [t for t in (request.get('threads') or []) if isinstance(t, dict)][:MAX_THREADS]
    for t in threads:
        if t.get('threadId') and not re.fullmatch(r'[A-Za-z0-9]{1,40}', str(t['threadId'])):
            return {'ok': False, 'code': 'INVALID_THREAD', 'error': 'A Gmail thread ID is not valid.'}
        if t.get('sentMessageId') and not re.fullmatch(r'[A-Za-z0-9]{1,40}', str(t['sentMessageId'])):
            return {'ok': False, 'code': 'INVALID_THREAD', 'error': 'A Gmail message ID is not valid.'}
    addresses = sorted({a.lower() for a in (request.get('fromAddresses') or []) if isinstance(a, str) and EMAIL.fullmatch(a.strip())})[:MAX_ADDRESSES]
    after = str(request.get('after', '') or '')
    if after and not re.fullmatch(r'\d{4}/\d{2}/\d{2}', after):
        return {'ok': False, 'code': 'INVALID_REQUEST', 'error': 'Invalid search date.'}
    if not threads and not addresses:
        return {'ok': False, 'code': 'NOTHING_TO_SEARCH', 'error': 'This application has no sent email or contact address to look for.'}
    own, found, seen = expected.lower(), [], set()
    try:
        service = (service_factory or _service)()
        mailbox = str(service.users().getProfile(userId='me').execute().get('emailAddress', ''))
        if mailbox.lower() != own:
            return {'ok': False, 'code': 'SENDER_MISMATCH', 'error': 'The authorised Gmail mailbox is not the configured sender.'}
        for t in threads:
            thread_id, sent_id = str(t.get('threadId') or ''), str(t.get('sentMessageId') or '')
            try:
                if not thread_id and sent_id:
                    thread_id = str(service.users().messages().get(userId='me', id=sent_id, format='minimal').execute().get('threadId', ''))
                if not thread_id:
                    continue
                thread = service.users().threads().get(userId='me', id=thread_id, format='full').execute()
            except Exception as error:
                if _status(error) == 404:
                    continue
                raise
            messages = sorted(thread.get('messages') or [], key=lambda m: int(m.get('internalDate') or 0))
            ids = [m.get('id') for m in messages]
            start = ids.index(sent_id) + 1 if sent_id in ids else 0
            for m in messages[start:]:
                m.setdefault('threadId', thread_id)
                r = _reply(m, own)
                if r and r['messageId'] not in seen:
                    seen.add(r['messageId']); found.append(r)
        if addresses:
            q = 'from:(' + ' OR '.join(addresses) + ')' + (' after:' + after if after else '')
            listed = service.users().messages().list(userId='me', q=q, maxResults=MAX_FOUND).execute().get('messages') or []
            for item in listed:
                if item.get('id') in seen:
                    continue
                r = _reply(service.users().messages().get(userId='me', id=item['id'], format='full').execute(), own)
                if r:
                    seen.add(r['messageId']); found.append(r)
    except Exception as error:
        if _scope_missing(error):
            return {'ok': False, 'code': 'SCOPE_MISSING', 'error': 'Gmail has not granted read access. Re-authorise Gmail with read-only access first.'}
        if _status(error) in (403, 429):
            return _refused(error)
        return {'ok': False, 'code': 'READ_FAILED', 'error': 'Gmail could not be read. Nothing was changed.'}
    found.sort(key=lambda r: -r['internalDate'])
    return {'ok': True, 'mailbox': mailbox, 'replies': found[:MAX_FOUND]}


def main():
    request = json.loads(sys.stdin.read(4097) or '{}')
    print(json.dumps(process_request(request), ensure_ascii=True))


if __name__ == '__main__':
    main()
