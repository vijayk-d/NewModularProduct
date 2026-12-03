import importlib.util
import sys
import unittest
from pathlib import Path

folder = Path(__file__).resolve().parents[2] / 'python-worker'
sys.path.insert(0, str(folder))
spec = importlib.util.spec_from_file_location('delete_worker', folder / 'gmail_delete_draft_worker.py')
worker = importlib.util.module_from_spec(spec); spec.loader.exec_module(worker)


class HttpError(Exception):
    def __init__(self, status, message=''):
        super().__init__('HttpError ' + str(status))
        self.resp = type('Resp', (), {'status': status})()
        self.content = ('{"error": {"message": "' + message + '"}}').encode('utf-8')


class Service:
    def __init__(self, mailbox='sender@example.test', profile_error=None, delete_errors=None):
        self.mailbox = mailbox; self.profile_error = profile_error; self.delete_errors = delete_errors or {}
        self.deleted = []; self.mode = None; self.target = None
    def users(self): return self
    def getProfile(self, **kwargs): self.mode = 'profile'; return self
    def drafts(self): return self
    def delete(self, userId, id): self.mode = 'delete'; self.target = id; return self
    def create(self, **kwargs): raise AssertionError('must not create')
    def send(self, **kwargs): raise AssertionError('must not send')
    def messages(self): raise AssertionError('must not send')
    def execute(self):
        if self.mode == 'profile':
            if self.profile_error: raise self.profile_error
            return {'emailAddress': self.mailbox}
        self.deleted.append(self.target)
        if self.target in self.delete_errors: raise self.delete_errors[self.target]
        return ''


ENV = {'ENABLE_GMAIL_DRAFT_CREATION': 'true', 'GMAIL_FROM_ADDRESS': 'sender@example.test'}
def request(*ids):
    return {'action': 'delete_drafts', 'expectedAddress': 'sender@example.test',
        'drafts': [{'queueId': 'q-' + i, 'draftId': 'd-' + i} for i in ids]}


class Tests(unittest.TestCase):
    def test_deletes_each_draft_once(self):
        service = Service(); result = worker.process_delete_request(request('1', '2'), lambda: service, ENV)
        self.assertEqual(service.deleted, ['d-1', 'd-2']); self.assertEqual(result['deleted'], 2); self.assertEqual(result['sent'], 0)
    def test_404_is_already_gone(self):
        service = Service(delete_errors={'d-1': HttpError(404, 'Not Found')})
        result = worker.process_delete_request(request('1'), lambda: service, ENV)
        self.assertEqual(result['details'][0]['status'], 'already_gone'); self.assertEqual(result['failed'], 0)
    def test_other_errors_fail_with_real_reason_and_no_retry(self):
        service = Service(delete_errors={'d-1': HttpError(403, 'Insufficient Permission')})
        result = worker.process_delete_request(request('1'), lambda: service, ENV)
        self.assertEqual(result['details'][0]['status'], 'failed'); self.assertEqual(result['details'][0]['reason'], 'HTTP 403: Insufficient Permission')
        self.assertEqual(service.deleted, ['d-1'])
    def test_invalid_grant_fails_every_row_without_deleting(self):
        service = Service(profile_error=RuntimeError("('invalid_grant: Token has been expired or revoked.')"))
        result = worker.process_delete_request(request('1', '2'), lambda: service, ENV)
        self.assertEqual([d['reason'] for d in result['details']], ['invalid_grant', 'invalid_grant']); self.assertEqual(service.deleted, [])
    def test_mailbox_mismatch_and_disabled_flag_delete_nothing(self):
        service = Service('other@example.test')
        self.assertEqual(worker.process_delete_request(request('1'), lambda: service, ENV)['failed'], 1)
        self.assertEqual(worker.process_delete_request(request('1'), lambda: service, {**ENV, 'ENABLE_GMAIL_DRAFT_CREATION': 'false'})['failed'], 1)
        self.assertEqual(service.deleted, [])
    def test_rejects_other_actions_and_simulated_ids(self):
        with self.assertRaises(ValueError): worker.process_delete_request({**request('1'), 'action': 'send'}, lambda: Service(), ENV)
        bad = request('1'); bad['drafts'][0]['draftId'] = 'local-1'
        with self.assertRaises(ValueError): worker.process_delete_request(bad, lambda: Service(), ENV)


if __name__ == '__main__':
    unittest.main()
