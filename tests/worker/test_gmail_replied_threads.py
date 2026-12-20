import importlib.util
import unittest
from pathlib import Path

spec = importlib.util.spec_from_file_location('reply_reader_replied', Path(__file__).resolve().parents[2] / 'python-worker/gmail_reply_reader.py')
r = importlib.util.module_from_spec(spec)
spec.loader.exec_module(r)

ME = 'me@example.test'
ENV = {'GMAIL_FROM_ADDRESS': ME}


class HttpErr(Exception):
    def __init__(self, status, reason=''):
        super().__init__('HttpError')
        self.resp = type('Resp', (), {'status': status})()
        self.reason = reason


class Pages:
    """Apply-online leads: list_replied_threads lists message IDs page by page and keeps only thread IDs."""
    def __init__(self, pages, mailbox=ME, error=None):
        self.pages, self.mailbox, self.error, self.calls = pages, mailbox, error, []

    def users(self):
        return self

    def getProfile(self, userId):
        return self._result({'emailAddress': self.mailbox})

    def messages(self):
        return self

    def list(self, **args):
        self.calls.append(args)
        if self.error:
            raise self.error
        return self._result(self.pages[len(self.calls) - 1])

    def get(self, **args):
        raise AssertionError('no message content is read')

    def _result(self, value):
        return type('R', (), {'execute': lambda s: value})()


def replied(svc, **extra):
    return r.process_request({'action': 'list_replied_threads', 'expectedAddress': ME, 'after': '2026/12/06', **extra}, lambda: svc, ENV)


class RepliedThreads(unittest.TestCase):
    def test_lists_unique_thread_ids_of_messages_from_others_across_pages(self):
        svc = Pages([{'messages': [{'id': 'a', 'threadId': 't1'}, {'id': 'b', 'threadId': 't2'}, {'id': 'c', 'threadId': 't1'}], 'nextPageToken': 'p2'},
                     {'messages': [{'id': 'd', 'threadId': 't3'}, {'id': 'e', 'threadId': 'bad id!'}]}])
        out = replied(svc)
        self.assertEqual(out, {'ok': True, 'mailbox': ME, 'threadIds': ['t1', 't2', 't3'], 'complete': True})
        self.assertEqual(svc.calls[0], {'userId': 'me', 'q': 'after:2026/12/06 -from:me -in:chats', 'maxResults': 500})
        self.assertEqual(svc.calls[1]['pageToken'], 'p2')

    def test_stops_after_four_pages_and_says_the_list_is_incomplete(self):
        svc = Pages([{'messages': [{'id': str(i), 'threadId': 't' + str(i)}], 'nextPageToken': 'more'} for i in range(10)])
        out = replied(svc)
        self.assertEqual(len(svc.calls), 4)
        self.assertFalse(out['complete'])

    def test_refuses_bad_input_another_mailbox_and_explains_failures(self):
        self.assertEqual(replied(Pages([]), after='last week')['code'], 'INVALID_REQUEST')
        self.assertEqual(replied(Pages([], mailbox='x@y.test'))['code'], 'SENDER_MISMATCH')
        self.assertEqual(replied(Pages([], error=HttpErr(403, 'Request had insufficient authentication scopes.')))['code'], 'SCOPE_MISSING')
        limited = replied(Pages([], error=HttpErr(429, 'Too many requests')))
        self.assertEqual(limited['code'], 'GMAIL_REFUSED')
        self.assertIn('error 429: Too many requests', limited['error'])


if __name__ == '__main__':
    unittest.main()
