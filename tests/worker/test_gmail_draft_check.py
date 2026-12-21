import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / 'python-worker'))
import gmail_reply_reader as reader  # noqa: E402

ENV = {'GMAIL_FROM_ADDRESS': 'me@mail.test'}


class HttpErr(Exception):
    def __init__(self, status, reason=''):
        super().__init__('HTTP ' + str(status))
        self.resp = type('R', (), {'status': status})()
        self.reason = reason


class Result:
    def __init__(self, value):
        self.value = value

    def execute(self, **kw):
        assert kw.get('num_retries', 0) == 0
        if isinstance(self.value, Exception):
            raise self.value
        return self.value


def meta(mid, to, subject, date=2_000_000_000_000):
    return {'id': mid, 'threadId': 't-' + mid, 'labelIds': ['SENT'], 'internalDate': str(date),
            'payload': {'headers': [{'name': 'To', 'value': to}, {'name': 'From', 'value': 'me@mail.test'}, {'name': 'Subject', 'value': subject}]}}


class Service:
    def __init__(self, drafts, messages, listed=(), draft_error=None):
        self.drafts_left, self.store, self.listed, self.draft_error, self.calls = drafts, messages, list(listed), draft_error, []

    def users(self):
        return self

    def getProfile(self, userId):
        return Result({'emailAddress': 'me@mail.test'})

    def drafts(self):
        service = self

        class Drafts:
            def get(self, userId, id, format):
                service.calls.append(('draft', id))
                assert format == 'minimal'
                if service.draft_error:
                    return Result(service.draft_error)
                return Result({'id': id}) if id in service.drafts_left else Result(HttpErr(404))

            def send(self, **kw):
                raise AssertionError('must never send')

            def delete(self, **kw):
                raise AssertionError('must never delete')
        return Drafts()

    def messages(self):
        service = self

        class Messages:
            def get(self, userId, id, format, metadataHeaders):
                service.calls.append(('get', id))
                return Result(service.store.get(id, HttpErr(404)))

            def list(self, userId, q, maxResults):
                service.calls.append(('list', q))
                return Result({'messages': [{'id': k} for k in service.listed]})

            def send(self, **kw):
                raise AssertionError('must never send')
        return Messages()


def request(drafts):
    return {'action': 'check_drafts', 'expectedAddress': 'me@mail.test', 'drafts': drafts}


DRAFTS = [
    {'key': 'q1', 'draftId': 'r-1', 'draftMessageId': 'm1', 'recipient': 'one@org.test', 'subject': 'Application', 'createdAt': 1_900_000_000_000},
    {'key': 'q2', 'draftId': 'r-2', 'draftMessageId': 'm2', 'recipient': 'two@org.test', 'subject': 'Application', 'createdAt': 1_900_000_000_000},
    {'key': 'q3', 'draftId': 'r-3', 'draftMessageId': 'm3', 'recipient': 'three@org.test', 'subject': 'Application', 'createdAt': 1_900_000_000_000},
]


class CheckDraftsTest(unittest.TestCase):
    def test_still_a_draft_sent_from_gmail_and_gone(self):
        service = Service(drafts={'r-1'}, messages={'m2': meta('m2', 'two@org.test', 'Application')})
        r = reader.process_request(request(DRAFTS), lambda: service, ENV)
        self.assertTrue(r['ok'])
        self.assertEqual(r['mailbox'], 'me@mail.test')
        self.assertEqual(r['results'], [
            {'key': 'q1', 'status': 'draft'},
            {'key': 'q2', 'status': 'sent', 'messageId': 'm2', 'threadId': 't-m2', 'sentAt': 2_000_000_000_000},
            {'key': 'q3', 'status': 'gone'}])
        self.assertNotIn('stopped', r)

    def test_a_sent_copy_found_by_subject_when_the_draft_message_is_gone(self):
        service = Service(drafts=set(), messages={'s9': meta('s9', 'one@org.test', 'Re: Application')}, listed=['s9'])
        r = reader.process_request(request(DRAFTS[:1]), lambda: service, ENV)
        self.assertEqual(r['results'][0]['status'], 'sent')
        self.assertIn(('list', 'in:sent to:one@org.test after:' + str(1_900_000_000 - 60)), service.calls)

    def test_a_refusal_part_way_keeps_what_was_checked_and_stops(self):
        service = Service(drafts={'r-1'}, messages={})
        calls = {'n': 0}
        original = service.drafts

        def drafts():
            d = original()
            get = d.get

            def limited(**kw):
                calls['n'] += 1
                return get(**kw) if calls['n'] == 1 else Result(HttpErr(429, 'User-rate limit exceeded.'))
            d.get = limited
            return d
        service.drafts = drafts
        r = reader.process_request(request(DRAFTS), lambda: service, ENV)
        self.assertTrue(r['ok'])
        self.assertEqual(r['results'], [{'key': 'q1', 'status': 'draft'}])
        self.assertEqual(r['stopped']['code'], 'GMAIL_REFUSED')
        self.assertIn('User-rate limit exceeded', r['stopped']['error'])
        self.assertEqual(calls['n'], 2, 'never retried')

    def test_bad_input_and_the_wrong_mailbox_are_refused(self):
        service = Service(drafts=set(), messages={})
        self.assertEqual(reader.process_request(request([]), lambda: service, ENV)['code'], 'INVALID_REQUEST')
        self.assertEqual(reader.process_request(request([{**DRAFTS[0], 'recipient': 'not an email'}]), lambda: service, ENV)['code'], 'INVALID_REQUEST')
        self.assertEqual(reader.process_request(request([DRAFTS[0]] * 26), lambda: service, ENV)['code'], 'INVALID_REQUEST')
        wrong = {**request(DRAFTS), 'expectedAddress': 'other@mail.test'}
        self.assertEqual(reader.process_request(wrong, lambda: service, ENV)['code'], 'SENDER_MISMATCH')
        self.assertEqual(service.calls, [])


if __name__ == '__main__':
    unittest.main()
