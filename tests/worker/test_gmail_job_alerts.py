import base64
import importlib.util
import unittest
from pathlib import Path

spec = importlib.util.spec_from_file_location('reply_reader_jobs', Path(__file__).resolve().parents[2] / 'python-worker/gmail_reply_reader.py')
r = importlib.util.module_from_spec(spec)
spec.loader.exec_module(r)

ME = 'me@example.test'
ENV = {'GMAIL_FROM_ADDRESS': ME}


def b64(text):
    return base64.urlsafe_b64encode(text.encode()).decode().rstrip('=')


def alert(mid, text, when, mime='text/plain'):
    return {'id': mid, 'threadId': 't' + mid, 'internalDate': str(when), 'snippet': 'Your job alert',
            'payload': {'mimeType': 'multipart/alternative', 'headers': [{'name': 'Subject', 'value': 'Delivery Manager: 3 new jobs'}],
                        'parts': [{'mimeType': mime, 'body': {'data': b64(text)}}]}}


MESSAGES = {
    'j1': alert('j1', 'Delivery Manager\nExample Ltd\nManchester (Hybrid)\nView job: https://www.linkedin.com/comm/jobs/view/4012345678/?trk=x', 10),
    'j2': alert('j2', '<table><tr><td><a href="https://www.linkedin.com/comm/jobs/view/4099999999/?a=1&amp;b=2">Agile Coach</a></td></tr>'
                      '<tr><td>Sample Org</td></tr><tr><td>London (Remote)</td></tr><tr><td><a href="https://www.linkedin.com/help">Help</a></td></tr></table>', 20, mime='text/html'),
}


class Service:
    def __init__(self, mailbox=ME, error=None):
        self.mailbox, self.error, self.calls = mailbox, error, []

    def users(self):
        return self

    def messages(self):
        return self

    def getProfile(self, userId):
        self.calls.append('getProfile')
        return self._result({'emailAddress': self.mailbox})

    def list(self, userId, q, maxResults):
        self.calls.append('messages.list:' + q + ':' + str(maxResults))
        if self.error:
            raise self.error
        return self._result({'messages': [{'id': 'j1'}, {'id': 'j2'}]})

    def get(self, userId, id, format):
        self.calls.append('messages.get:' + id + ':' + format)
        return self._result(MESSAGES[id])

    def _result(self, value):
        return type('R', (), {'execute': lambda s: value})()


class HttpErr(Exception):
    def __init__(self, status):
        super().__init__('HttpError')
        self.resp = type('Resp', (), {'status': status})()


def find(svc, **extra):
    return r.process_request({'action': 'find_job_alerts', 'expectedAddress': ME, 'after': '2026/12/01', **extra}, lambda: svc, ENV)


class JobAlerts(unittest.TestCase):
    def test_reads_linkedin_job_alerts_with_a_fixed_search_and_never_changes_anything(self):
        svc = Service()
        out = find(svc)
        self.assertTrue(out['ok'])
        self.assertEqual([a['messageId'] for a in out['alerts']], ['j2', 'j1'], 'newest first')
        self.assertIn('messages.list:from:jobalerts-noreply@linkedin.com after:2026/12/01:30', svc.calls)
        self.assertIn('linkedin.com/comm/jobs/view/4012345678', out['alerts'][1]['text'])
        self.assertFalse([c for c in svc.calls if any(w in c for w in ('send', 'modify', 'trash', 'delete', 'drafts', 'labels'))])

    def test_an_html_only_alert_keeps_its_job_links_but_not_other_links(self):
        text = find(Service())['alerts'][0]['text']
        self.assertIn('Agile Coach\nhttps://www.linkedin.com/comm/jobs/view/4099999999/?a=1&b=2', text)
        self.assertIn('Help', text)
        self.assertNotIn('linkedin.com/help', text)

    def test_career_alert_uses_its_own_fixed_search_and_unknown_boards_are_refused(self):
        svc = Service()
        self.assertTrue(find(svc, source='careeralert')['ok'])
        self.assertIn('messages.list:from:alerts@careeralert.co.uk after:2026/12/01:30', svc.calls)
        bad = Service()
        self.assertEqual(find(bad, source='from:anyone@example.test')['code'], 'INVALID_REQUEST')
        self.assertFalse([c for c in bad.calls if c.startswith('messages.list')], 'nothing is searched for an unknown board')

    def test_text_labelled_utf8_but_written_in_windows_1252_keeps_its_pound_signs(self):
        data = base64.urlsafe_b64encode('Reed Careers - London | £800/day'.encode('cp1252')).decode().rstrip('=')
        self.assertEqual(r._decode(data), 'Reed Careers - London | £800/day')
        self.assertEqual(r._decode(b64('Café £50')), 'Café £50', 'real UTF-8 is unchanged')

    def test_refuses_a_bad_date_another_mailbox_and_explains_missing_permission(self):
        self.assertEqual(find(Service(), after='yesterday')['code'], 'INVALID_REQUEST')
        self.assertEqual(find(Service(), expectedAddress='x@y.test')['code'], 'SENDER_MISMATCH')
        self.assertEqual(find(Service(mailbox='x@y.test'))['code'], 'SENDER_MISMATCH')
        self.assertEqual(find(Service(error=HttpErr(403)))['code'], 'SCOPE_MISSING')
        self.assertEqual(find(Service(error=HttpErr(500)))['code'], 'READ_FAILED')


if __name__ == '__main__':
    unittest.main()
