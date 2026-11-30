"""The signature reader's failure reasons: short, safe and specific. Fake errors only; no network, no Google libraries."""
import importlib.util
import json
import unittest
from pathlib import Path

spec = importlib.util.spec_from_file_location('gmail_signature_reader', Path(__file__).resolve().parents[2] / 'python-worker/gmail_signature_reader.py')
m = importlib.util.module_from_spec(spec)
spec.loader.exec_module(m)


class RefreshError(Exception):
    pass


class HttpError(Exception):
    def __init__(self, status, content):
        super().__init__('http')
        self.resp = type('Resp', (), {'status': status})()
        self.content = content


def body(status, message):
    return json.dumps({'error': {'status': status, 'message': message}}).encode()


class SignatureReaderFailureTests(unittest.TestCase):
    def test_expired_authorisation_is_named_without_echoing_google_text(self):
        code, reason = m.failure(RefreshError("('invalid_grant: Token has been expired or revoked.', {'error': 'invalid_grant', 'refresh_token': 'secret-token'})"))
        self.assertEqual(code, 'GMAIL_AUTH_EXPIRED')
        self.assertIn('invalid_grant', reason)
        self.assertIn('Re-authorise Gmail', reason)
        self.assertNotIn('secret-token', reason)

    def test_missing_permission_is_a_scope_problem(self):
        code, reason = m.failure(HttpError(403, body('PERMISSION_DENIED', 'Request had insufficient authentication scopes.')))
        self.assertEqual(code, 'GMAIL_SCOPE_MISSING')
        self.assertIn('403', reason)

    def test_api_errors_hide_addresses_and_ids(self):
        code, reason = m.failure(HttpError(400, body('FAILED_PRECONDITION', 'Send-as sender@fixture.test not found for abcdefghijklmnopqrstuvwxyz0123')))
        self.assertEqual(code, 'GMAIL_SIGNATURE_READ_FAILED')
        self.assertNotIn('@', reason)
        self.assertNotIn('abcdefghijklmnopqrstuvwxyz0123', reason)
        self.assertIn('[address]', reason)

    def test_own_checks_explain_themselves_and_unknown_errors_stay_generic(self):
        self.assertIn('signature is empty', m.failure(ValueError('Missing or oversized signature'))[1])
        self.assertIn('not the configured sender', m.failure(ValueError('Mailbox mismatch'))[1])
        self.assertEqual(m.failure(ValueError('private text sender@fixture.test'))[1], 'Unexpected ValueError.')
        self.assertIn('could not be reached', m.failure(TimeoutError())[1])


if __name__ == '__main__':
    unittest.main()
