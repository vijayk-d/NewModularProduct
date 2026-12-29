import base64
import importlib.util
import unittest
from pathlib import Path

spec = importlib.util.spec_from_file_location('reply_reader_confirmations', Path(__file__).resolve().parents[2] / 'python-worker/gmail_reply_reader.py')
r = importlib.util.module_from_spec(spec)
spec.loader.exec_module(r)
ME = 'me@example.test'


class Service:
    def __init__(self, mailbox=ME, error=None, more=False):
        self.mailbox, self.error, self.more, self.calls = mailbox, error, more, []

    def users(self):
        return self

    def messages(self):
        return self

    def _result(self, value):
        return type('R', (), {'execute': lambda s: value})()

    def getProfile(self, userId):
        return self._result({'emailAddress': self.mailbox})

    def list(self, userId, q, maxResults):
        self.calls.append(('list', q, maxResults))
        if self.error:
            raise self.error
        return self._result({'messages': [{'id': 'c1'}, {'id': 'c2'}], **({'nextPageToken': 'n'} if self.more else {})})

    def get(self, userId, id, format):
        self.calls.append(('get', id))
        data = base64.urlsafe_b64encode(b'<p>We received your application.</p>').decode()
        return self._result({'id': id, 'internalDate': '10' if id == 'c1' else '20', 'payload': {'mimeType': 'text/html', 'body': {'data': data}, 'headers': [
            {'name': 'From', 'value': 'NorthForge <notifications@app.bamboohr.com>'}, {'name': 'Subject', 'value': 'Thank you for applying'}]}})


def find(svc, **extra):
    return r.process_request({'action': 'find_portal_confirmations', 'expectedAddress': ME, 'after': '2026/12/01', **extra}, lambda: svc, {'GMAIL_FROM_ADDRESS': ME})


class PortalConfirmations(unittest.TestCase):
    def test_one_fixed_read_only_search_without_linkedin(self):
        svc = Service()
        out = find(svc, q='from:anyone@example.test')
        self.assertTrue(out['ok'] and out['complete'])
        self.assertEqual([e['messageId'] for e in out['emails']], ['c2', 'c1'], 'newest first')
        self.assertEqual({k: out['emails'][0][k] for k in ('fromName', 'fromAddress', 'text')}, {'fromName': 'NorthForge', 'fromAddress': 'notifications@app.bamboohr.com', 'text': 'We received your application.'})
        self.assertEqual([c for c in svc.calls if c[0] == 'list'], [('list', r.PORTAL_CONFIRMATION_QUERY + ' after:2026/12/01', 60)])
        self.assertIn('-from:linkedin.com', r.PORTAL_CONFIRMATION_QUERY)
        self.assertEqual([c[0] for c in svc.calls], ['list', 'get', 'get'])

    def test_says_when_gmail_had_more(self):
        self.assertFalse(find(Service(more=True))['complete'])

    def test_wrong_mailbox_bad_date_and_failures_are_refused_once(self):
        self.assertEqual(find(Service(mailbox='other@example.test'))['code'], 'SENDER_MISMATCH')
        self.assertEqual(find(Service(), after='yesterday')['code'], 'INVALID_REQUEST')
        svc = Service(error=Exception('insufficient scope'))
        self.assertEqual(find(svc)['code'], 'SCOPE_MISSING')
        self.assertEqual(len(svc.calls), 1)


if __name__ == '__main__':
    unittest.main()
