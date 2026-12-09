"""A reply to a recruiter's emailed advert picked from Gmail: drafted and sent only into the recruiter's own thread,
with In-Reply-To/References and the "Re:" subject. Fake Gmail services only; nothing is sent."""
import base64, hashlib, importlib.util, os, sys, tempfile, time, unittest
from email import policy
from email.parser import BytesParser
from pathlib import Path
from unittest.mock import patch

folder = Path(__file__).resolve().parents[2] / 'python-worker'
sys.path.insert(0, str(folder))


def load(name, file):
    spec = importlib.util.spec_from_file_location(name, folder / file)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


drafting, confirmed, sending = load('draft_t', 'gmail_draft_worker.py'), load('confirmed_t', 'gmail_confirmed_draft_worker.py'), load('send_t', 'gmail_send_worker.py')
REPLY = {'threadId': 'thread1', 'inReplyTo': '<m1@agency.test>', 'references': '<m0@agency.test> <m1@agency.test>'}


class HttpErr(Exception):
    def __init__(self, status):
        super().__init__('HttpError')
        self.resp = type('Resp', (), {'status': status})()


class Result:
    def __init__(self, value): self.value = value

    def execute(self, **kw):
        if isinstance(self.value, Exception): raise self.value
        return self.value


class Service:
    def __init__(self, raw='', thread_gone=False, draft_thread='thread1'):
        self.raw, self.thread_gone, self.draft_thread, self.calls, self.created_thread = raw, thread_gone, draft_thread, [], 'new-thread'

    def users(self): return self
    def getProfile(self, **kw): return Result({'emailAddress': 'sender@business.test'})
    def drafts(self): return Kind(self, 'draft')
    def messages(self): return Kind(self, 'message')
    def threads(self): raise AssertionError('Drafting and sending use the gmail.compose permission, which cannot read threads')


class Kind:
    def __init__(self, s, kind): self.s, self.kind = s, kind

    def get(self, **kw):
        self.s.calls.append((self.kind + '.get', kw))
        return Result({'id': kw['id'], 'message': {'raw': self.s.raw, 'threadId': self.s.draft_thread}})

    def create(self, **kw):
        self.s.calls.append((self.kind + '.create', kw))
        if self.s.thread_gone and kw['body']['message'].get('threadId'): return Result(HttpErr(404))
        return Result({'id': 'draft1', 'message': {'id': 'msg1', 'threadId': kw['body']['message'].get('threadId') or self.s.created_thread}})

    def send(self, **kw):
        self.s.calls.append((self.kind + '.send', kw))
        body = kw['body'].get('message', kw['body'])
        if self.s.thread_gone and body.get('threadId'): return Result(HttpErr(404))
        return Result({'id': 'sent1', 'threadId': 'thread1'})


class ThreadedReply(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory(); self.addCleanup(self.tmp.cleanup)
        pdf = Path(self.tmp.name) / 'cv.pdf'; pdf.write_bytes(b'%PDF fixture')
        self.env = {'ENABLE_GMAIL': 'true', 'ENABLE_GMAIL_SENDING': 'true', 'ENABLE_GMAIL_DRAFT_CREATION': 'true',
                    'GMAIL_FROM_ADDRESS': 'sender@business.test', 'CV_FOLDER': self.tmp.name}
        self.draft = {'queueId': 'q1', 'recipient': {'email': 'sam@agency.test'}, 'subject': 'Re: Delivery Lead - London',
                      'bodyPlainText': 'Dear Sam,\n\nThank you.\n\nWarm regards,\nVijay DAFAL', 'bodyHtml': 'Dear Sam,<br>Thank you.<br>Warm regards,<br>Vijay DAFAL',
                      'attachment': {'relativePath': 'cv.pdf', 'name': 'CV.pdf', 'sha256': hashlib.sha256(pdf.read_bytes()).hexdigest()}, 'reply': dict(REPLY)}

    def confirm(self, svc):
        with patch.dict(os.environ, self.env):
            return confirmed.process_confirmed_draft({'action': 'draft', 'expectedAddress': 'sender@business.test', 'drafts': [self.draft]}, lambda: svc, self.env)

    def build(self, draft=None):
        with patch.dict(os.environ, self.env):
            return drafting._build_message(draft or self.draft, 'sender@business.test')

    def test_the_reply_carries_in_reply_to_references_and_the_re_subject(self):
        m = self.build()
        self.assertEqual((m['In-Reply-To'], m['References'], m['Subject']), ('<m1@agency.test>', '<m0@agency.test> <m1@agency.test>', 'Re: Delivery Lead - London'))
        plain = self.build({**self.draft, 'reply': None, 'subject': 'Application'})
        self.assertIsNone(plain['In-Reply-To'], 'a new email has no reply headers')

    def test_malformed_reply_details_or_a_changed_subject_are_refused(self):
        for reply in [{**REPLY, 'threadId': '../x'}, {**REPLY, 'inReplyTo': 'm1@agency.test'}, {**REPLY, 'references': '<m0@agency.test>'}, 'thread1']:
            with self.assertRaises(ValueError): self.build({**self.draft, 'reply': reply})
        with self.assertRaises(ValueError): self.build({**self.draft, 'subject': 'Application for Delivery Lead'})

    def test_the_confirmed_draft_is_created_in_the_recruiters_thread(self):
        svc = Service()
        out = self.confirm(svc)
        self.assertEqual(out['drafted'], 1)
        create = [kw for name, kw in svc.calls if name == 'draft.create'][0]
        self.assertEqual(create['body']['message']['threadId'], 'thread1')

    def test_no_draft_when_the_recruiters_thread_has_gone(self):
        svc = Service(thread_gone=True)
        out = self.confirm(svc)
        self.assertEqual(out['details'][0]['error'], 'REPLY_THREAD_GONE')
        self.assertEqual(out['details'][0]['creationAttempted'], False, 'Gmail refused it: nothing was created')
        with patch.dict(os.environ, self.env):
            batch = drafting.process_request({'action': 'draft', 'drafts': [self.draft]}, lambda: Service(thread_gone=True))
        self.assertEqual(batch['details'][0]['status'], 'failed')

    def send(self, svc, action='prepare', mode='new', **kw):
        req = {'action': action, 'mode': mode, 'expectedAddress': 'sender@business.test', 'recipient': 'sam@agency.test', 'draft': self.draft,
               'draftId': 'draft1', 'expiresAt': time.time() * 1000 + 60000, **kw}
        with patch.dict(os.environ, self.env): return sending.process_send(req, lambda: svc, self.env)

    def test_sending_names_the_thread_and_refuses_a_reply_without_it(self):
        svc = Service()
        p = self.send(svc)
        self.assertEqual(p['threadId'], 'thread1')
        self.assertTrue(self.send(svc, 'commit', confirmed=True, raw=p['raw'], expectedHash=p['summary']['contentHash'], threadId='thread1')['sent'])
        self.assertEqual([kw for name, kw in svc.calls if name == 'message.send'][0]['body']['threadId'], 'thread1')
        missing = self.send(Service(), 'commit', confirmed=True, raw=p['raw'], expectedHash=p['summary']['contentHash'])
        self.assertEqual(missing['error'], 'REPLY_THREAD_MISSING')
        self.assertFalse(missing['sendingAttempted'])

    def test_a_drafted_reply_is_sent_in_its_thread_and_not_if_the_thread_has_gone(self):
        raw = base64.urlsafe_b64encode(self.build().as_bytes()).decode()
        svc = Service(raw)
        p = self.send(svc, mode='draft')
        self.assertEqual(p['threadId'], 'thread1')
        self.assertTrue(self.send(svc, 'commit', mode='draft', confirmed=True, raw=p['raw'], expectedHash=p['summary']['contentHash'], threadId='thread1')['sent'])
        self.assertEqual([kw for name, kw in svc.calls if name == 'draft.send'][0]['body']['message']['threadId'], 'thread1')
        gone = self.send(Service(raw, thread_gone=True), 'commit', confirmed=True, raw=p['raw'], expectedHash=p['summary']['contentHash'], threadId='thread1')
        self.assertEqual((gone['error'], gone['sent']), ('REPLY_THREAD_GONE', False))
        moved = self.send(Service(raw, draft_thread='other'), 'commit', mode='draft', confirmed=True, raw=p['raw'], expectedHash=p['summary']['contentHash'], threadId='thread1')
        self.assertEqual(moved['error'], 'REPLY_THREAD_MISSING')

    def test_a_new_email_is_unchanged_no_thread_check_and_no_thread_id(self):
        self.draft = {**self.draft, 'reply': None, 'subject': 'Application'}
        svc = Service()
        p = self.send(svc)
        self.assertEqual(p['threadId'], '')
        self.send(svc, 'commit', confirmed=True, raw=p['raw'], expectedHash=p['summary']['contentHash'])
        self.assertNotIn('threadId', [kw for name, kw in svc.calls if name == 'message.send'][0]['body'])
        self.assertEqual([kw for name, kw in svc.calls if name == 'message.send'][0]['body'].get('threadId'), None)


    def test_a_draft_gmail_put_outside_the_thread_is_reported_not_counted_as_drafted(self):
        svc = Service()
        original = Kind.create
        def elsewhere(kind, **kw):
            kind.s.calls.append(('draft.create', kw))
            return Result({'id': 'draft1', 'message': {'id': 'msg1', 'threadId': 'other'}})
        Kind.create = elsewhere
        try:
            out = self.confirm(svc)
        finally:
            Kind.create = original
        self.assertEqual((out['drafted'], out['details'][0]['status'], out['details'][0]['error']), (0, 'unknown', 'REPLY_NOT_IN_THREAD'))


if __name__ == '__main__':
    unittest.main()
