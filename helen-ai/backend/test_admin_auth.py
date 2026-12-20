import os
import time
import unittest

from admin_auth import aal2_claims, is_fresh_mfa_claim, validate_jwt_claims
from fastapi import HTTPException


class AdminAuthClaimTests(unittest.TestCase):
    def setUp(self):
        os.environ['SUPABASE_URL'] = 'https://example.supabase.co'
        os.environ['SUPABASE_JWT_ISSUER'] = 'https://example.supabase.co/auth/v1'

    def token(self, **overrides):
        import base64
        import json

        claims = {
            'sub': '11111111-1111-1111-1111-111111111111',
            'exp': int(time.time()) + 300,
            'iat': int(time.time()) - 30,
            'iss': 'https://example.supabase.co/auth/v1',
            'aud': 'authenticated',
            'aal': 'aal1',
            'amr': [{'method': 'password', 'timestamp': int(time.time()) - 30}],
        }
        claims.update(overrides)
        header = base64.urlsafe_b64encode(json.dumps({'alg': 'none'}).encode()).decode().rstrip('=')
        payload = base64.urlsafe_b64encode(json.dumps(claims).encode()).decode().rstrip('=')
        return f'{header}.{payload}.signature'

    def test_rejects_expired_or_wrong_issuer_claims(self):
        with self.assertRaises(HTTPException) as expired:
            validate_jwt_claims(self.token(exp=int(time.time()) - 1))
        self.assertEqual(expired.exception.status_code, 401)

        with self.assertRaises(HTTPException) as issuer:
            validate_jwt_claims(self.token(iss='https://attacker.example'))
        self.assertEqual(issuer.exception.status_code, 401)

    def test_requires_aal2_mfa_claim(self):
        now = int(time.time())
        self.assertFalse(aal2_claims({'aal': 'aal1'}))
        self.assertTrue(aal2_claims({
            'aal': 'aal2',
            'amr': [{'method': 'mfa', 'timestamp': now}],
        }))
        self.assertFalse(is_fresh_mfa_claim({
            'aal': 'aal2',
            'amr': [{'method': 'mfa', 'timestamp': now - 3600}],
        }, max_age_seconds=600))

    def test_accepts_fresh_mfa_claim(self):
        now = int(time.time())
        self.assertTrue(is_fresh_mfa_claim({
            'aal': 'aal2',
            'amr': [{'method': 'mfa', 'timestamp': now - 30}],
        }, max_age_seconds=600))


if __name__ == '__main__':
    unittest.main()
