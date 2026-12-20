import base64
import importlib.util
import unittest
from pathlib import Path

spec = importlib.util.spec_from_file_location('reply_reader_recruiter', Path(__file__).resolve().parents[2] / 'python-worker/gmail_reply_reader.py')
r = importlib.util.module_from_spec(spec)
spec.loader.exec_module(r)

ME = 'me@example.test'
ENV = {'GMAIL_FROM_ADDRESS': ME}


def b64(text):
    return base64.urlsafe_b64encode(text.encode()).decode().rstrip('=')


def msg(mid, sender, subject, when, text='', reply_to=''):
    headers = [{'name': 'From', 'value': sender}, {'name': 'Subject', 'value': subject}, {'name': 'Date', 'value': 'Mon, 7 Dec 2026 09:00:00 +0000'}]
    headers += [{'name': 'Message-Id', 'value': '<' + mid + '@mail.test>'}, {'name': 'References', 'value': '<a@mail.test>\n <b@mail.test>'}]
    if reply_to:
        headers.append({'name': 'Reply-To', 'value': reply_to})
    return {'id': mid, 'internalDate': str(when), 'snippet': 'Hi &amp; hello',
            'payload': {'mimeType': 'multipart/alternative', 'headers': headers, 'parts': [{'mimeType': 'text/plain', 'body': {'data': b64(text)}}]}}


THREADS = {
    't1': {'id': 't1', 'messages': [msg('m1', 'Sam Recruiter | Example Talent <sam@example-talent.test>', 'Delivery Lead - London', 10,
                                        'Hi Vijay,\nRole: Delivery Lead\nRate: £600 per day\n\nOn Mon, 1 Dec 2026, someone wrote:\n> old text'),
                                    msg('m2', 'Me <me@example.test>', 'Re: Delivery Lead - London', 30, 'Thanks')]},
    't2': {'id': 't2', 'messages': [msg('m3', 'Alex <alex@agency.test>', 'Scrum Master contract', 20, 'Scrum Master text', reply_to='jobs@agency.test')]},
    't3': {'id': 't3', 'messages': [msg('m4', 'Me <me@example.test>', 'Note to self', 5, 'mine only')]},
}


class Service:
    def __init__(self, mailbox=ME, error=None):
        self.mailbox, self.error, self.calls = mailbox, error, []

    def users(self):
        return self

    def threads(self):
        return self

    def getProfile(self, userId):
        self.calls.append('getProfile')
        return self._result({'emailAddress': self.mailbox})

    def list(self, userId, q, maxResults):
        self.calls.append('threads.list:' + q + ':' + str(maxResults))
        if self.error:
            raise self.error
        return self._result({'threads': [{'id': 't1'}, {'id': 't2'}, {'id': 't3'}]})

    def get(self, userId, id, format, metadataHeaders=None):
        self.calls.append('threads.get:' + id + ':' + format)
        if self.error:
            raise self.error
        return self._result(THREADS[id])

    def _result(self, value):
        return type('R', (), {'execute': lambda s: value})()


class HttpErr(Exception):
    def __init__(self, status, reason=''):
        super().__init__('HttpError')
        self.resp = type('Resp', (), {'status': status})()
        self.reason = reason


SAM = 'sam@example-talent.test'


def listing(svc, **extra):
    return r.process_request({'action': 'list_recent_threads', 'expectedAddress': ME, 'fromAddress': SAM, 'after': '2026/11/25', **extra}, lambda: svc, ENV)


def reading(svc, **extra):
    return r.process_request({'action': 'read_thread', 'expectedAddress': ME, 'fromAddress': SAM, 'threadId': 't1', **extra}, lambda: svc, ENV)


READ_ONLY_WORDS = ('send', 'modify', 'trash', 'delete', 'drafts', 'labels', 'messages.')


class RecruiterThreads(unittest.TestCase):
    def test_lists_only_threads_from_the_given_sender_since_the_date(self):
        svc = Service()
        out = listing(svc, fromAddress=' Sam@Example-Talent.test ')
        self.assertTrue(out['ok'])
        self.assertEqual([t['threadId'] for t in out['threads']], ['t1'], 'threads without a message from that sender are left out')
        first = out['threads'][0]
        self.assertEqual((first['fromName'], first['fromAddress'], first['subject'], first['messageCount']),
                         ('Sam Recruiter | Example Talent', SAM, 'Delivery Lead - London', 2))
        self.assertEqual(first['snippet'], 'Hi & hello')
        self.assertIn('threads.list:from:' + SAM + ' after:2026/11/25:40', svc.calls)
        self.assertFalse([c for c in svc.calls if any(w in c for w in READ_ONLY_WORDS)])

    def test_only_one_full_address_is_accepted_as_the_search(self):
        for bad in ['', 'sam', '@agency.test', 'sam@agency.test OR in:sent', 'a@b.test b@c.test', 'x" OR (']:
            self.assertEqual(listing(Service(), fromAddress=bad)['code'], 'INVALID_REQUEST', bad)
            self.assertEqual(reading(Service(), fromAddress=bad)['code'], 'INVALID_REQUEST', bad)

    def test_reads_the_recruiters_first_message_without_the_quoted_text(self):
        svc = Service()
        out = reading(svc)
        self.assertTrue(out['ok'])
        m = out['messages'][0]
        self.assertEqual((m['messageId'], m['fromAddress'], m['subject']), ('m1', 'sam@example-talent.test', 'Delivery Lead - London'))
        self.assertIn('Rate: £600 per day', m['text'])
        self.assertNotIn('old text', m['text'])
        self.assertEqual(reading(Service(), threadId='t2', fromAddress='alex@agency.test')['messages'][0]['replyTo'], 'jobs@agency.test')
        self.assertEqual((m['rfcMessageId'], m['references']), ('<m1@mail.test>', '<a@mail.test> <b@mail.test>'), 'kept to reply in this thread later')
        self.assertFalse([c for c in svc.calls if any(w in c for w in READ_ONLY_WORDS)])

    def test_refuses_bad_input_another_mailbox_and_explains_failures(self):
        self.assertEqual(reading(Service(), threadId='../x')['code'], 'INVALID_THREAD')
        self.assertEqual(reading(Service(), threadId='t3')['code'], 'NO_OTHER_SENDER')
        self.assertEqual(listing(Service(), after='yesterday')['code'], 'INVALID_REQUEST')
        self.assertEqual(listing(Service(), expectedAddress='x@y.test')['code'], 'SENDER_MISMATCH')
        self.assertEqual(reading(Service(mailbox='x@y.test'))['code'], 'SENDER_MISMATCH')
        self.assertEqual(listing(Service(error=HttpErr(403, 'Request had insufficient authentication scopes.')))['code'], 'SCOPE_MISSING')
        # Any other refusal (a rate limit) keeps Google's reason and is not mistaken for a missing permission.
        limited = listing(Service(error=HttpErr(403, 'User-rate limit exceeded.')))
        self.assertEqual(limited['code'], 'GMAIL_REFUSED')
        self.assertIn('error 403: User-rate limit exceeded', limited['error'])
        self.assertEqual(reading(Service(error=HttpErr(404)))['code'], 'THREAD_NOT_FOUND')
        self.assertEqual(listing(Service(error=HttpErr(500)))['code'], 'READ_FAILED')


if __name__ == '__main__':
    unittest.main()
