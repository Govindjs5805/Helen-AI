import os
import time
import unittest
from unittest.mock import AsyncMock, Mock, patch

import jwt
import httpx
from fastapi import HTTPException

from admin_auth import (
    aal2_claims,
    fresh_auth_max_age_seconds,
    has_platform_permission,
    is_fresh_mfa_claim,
    validate_jwt_claims,
)


class AdminAuthClaimTests(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        os.environ['SUPABASE_URL'] = 'https://example.supabase.co'
        os.environ['SUPABASE_JWT_ISSUER'] = 'https://example.supabase.co/auth/v1'
        os.environ['SUPABASE_JWT_AUDIENCE'] = 'authenticated'
        os.environ['SUPABASE_JWT_SECRET'] = 'a' * 64

    def token(self, secret=None, algorithm='HS256', **overrides):
        now = int(time.time())
        claims = {
            'sub': '11111111-1111-1111-1111-111111111111',
            'exp': now + 300,
            'iat': now - 30,
            'iss': 'https://example.supabase.co/auth/v1',
            'aud': 'authenticated',
            'aal': 'aal1',
            'amr': [{'method': 'password', 'timestamp': now - 30}],
        }
        claims.update(overrides)
        return jwt.encode(claims, secret or os.environ['SUPABASE_JWT_SECRET'], algorithm=algorithm)

    async def test_expired_token_rejected(self):
        with self.assertRaises(HTTPException) as caught:
            await validate_jwt_claims(self.token(exp=int(time.time()) - 1))
        self.assertEqual(caught.exception.status_code, 401)

    async def test_incorrect_issuer_and_audience_rejected(self):
        with self.assertRaises(HTTPException):
            await validate_jwt_claims(self.token(iss='https://attacker.example'))
        with self.assertRaises(HTTPException):
            await validate_jwt_claims(self.token(aud='service_role'))

    async def test_missing_subject_rejected(self):
        token = jwt.encode({
            'exp': int(time.time()) + 300,
            'iat': int(time.time()) - 30,
            'iss': 'https://example.supabase.co/auth/v1',
            'aud': 'authenticated',
        }, os.environ['SUPABASE_JWT_SECRET'], algorithm='HS256')
        with self.assertRaises(HTTPException):
            await validate_jwt_claims(token)

    async def test_malformed_and_unsigned_tokens_rejected(self):
        with self.assertRaises(HTTPException):
            await validate_jwt_claims('not-a-jwt')
        unsigned = jwt.encode({
            'sub': '11111111-1111-1111-1111-111111111111',
            'exp': int(time.time()) + 300,
            'iat': int(time.time()) - 30,
            'iss': 'https://example.supabase.co/auth/v1',
            'aud': 'authenticated',
        }, key='', algorithm='none')
        with self.assertRaises(HTTPException):
            await validate_jwt_claims(unsigned)

    async def test_unsupported_algorithm_rejected(self):
        token = self.token(algorithm='HS512')
        with self.assertRaises(HTTPException):
            await validate_jwt_claims(token)

    async def test_invalid_signature_rejected(self):
        token = self.token(secret='b' * 64)
        with self.assertRaises(HTTPException):
            await validate_jwt_claims(token)

    async def test_invalid_timestamp_types_rejected(self):
        for value in (True, '300', 0):
            with self.subTest(value=value):
                with self.assertRaises(HTTPException):
                    await validate_jwt_claims(self.token(exp=value))

    async def test_valid_signed_claims_accepted(self):
        claims = await validate_jwt_claims(self.token())
        self.assertEqual(claims['sub'], '11111111-1111-1111-1111-111111111111')

    def test_mfa_requirements(self):
        now = int(time.time())
        self.assertFalse(aal2_claims({'aal': 'aal1'}))
        self.assertFalse(aal2_claims({'aal': 'aal2', 'amr': [{'method': 'password'}]}))
        self.assertTrue(aal2_claims({
            'aal': 'aal2',
            'amr': [{'method': 'totp', 'timestamp': now}],
        }))

    def test_missing_stale_and_future_auth_time_rejected(self):
        now = int(time.time())
        base = {'aal': 'aal2', 'amr': [{'method': 'totp'}]}
        self.assertFalse(is_fresh_mfa_claim(base, 600))
        self.assertFalse(is_fresh_mfa_claim({**base, 'auth_time': now - 601}, 600))
        self.assertFalse(is_fresh_mfa_claim({**base, 'auth_time': now + 1}, 600))
        self.assertFalse(is_fresh_mfa_claim({**base, 'auth_time': True}, 600))
        self.assertFalse(is_fresh_mfa_claim({**base, 'auth_time': '123'}, 600))
        self.assertFalse(is_fresh_mfa_claim({**base, 'auth_time': float('inf')}, 600))
        self.assertTrue(is_fresh_mfa_claim({**base, 'auth_time': now - 30}, 600))

    def test_invalid_freshness_configuration_rejected(self):
        now = int(time.time())
        claims = {'aal': 'aal2', 'amr': [{'method': 'mfa'}], 'auth_time': now}
        for value in (0, 601, True):
            self.assertFalse(is_fresh_mfa_claim(claims, value))

    def test_configured_freshness_age_is_bounded_and_fail_closed(self):
        os.environ['PLATFORM_FRESH_AUTH_MAX_AGE_SECONDS'] = '600'
        self.assertEqual(fresh_auth_max_age_seconds(), 600)
        for value in ('0', '601', 'not-an-integer'):
            with self.subTest(value=value):
                os.environ['PLATFORM_FRESH_AUTH_MAX_AGE_SECONDS'] = value
                with self.assertRaises(HTTPException):
                    fresh_auth_max_age_seconds()


class AdminPermissionRpcTests(unittest.IsolatedAsyncioTestCase):
    async def test_permission_rpc_accepts_only_boolean_true(self):
        identity = {'access_token': 'token'}
        for result, expected in ((True, True), (False, False)):
            response = Mock()
            response.is_error = False
            response.status_code = 200
            response.json.return_value = result
            client = Mock()
            client.post = AsyncMock(return_value=response)
            client.__aenter__ = AsyncMock(return_value=client)
            client.__aexit__ = AsyncMock(return_value=None)
            with patch('admin_auth.httpx.AsyncClient', return_value=client):
                os.environ['SUPABASE_URL'] = 'https://example.supabase.co'
                os.environ['SUPABASE_ANON_KEY'] = 'anon'
                self.assertEqual(await has_platform_permission('platform.metrics.read', identity), expected)

    async def test_permission_rpc_rejects_malformed_and_http_failure(self):
        identity = {'access_token': 'token'}
        response = Mock()
        response.is_error = False
        response.status_code = 200
        response.json.return_value = 'true'
        client = Mock()
        client.post = AsyncMock(return_value=response)
        client.__aenter__ = AsyncMock(return_value=client)
        client.__aexit__ = AsyncMock(return_value=None)
        with patch('admin_auth.httpx.AsyncClient', return_value=client):
            with self.assertRaises(HTTPException) as caught:
                await has_platform_permission('platform.metrics.read', identity)
        self.assertEqual(caught.exception.status_code, 403)

    async def test_permission_rpc_timeout_is_denied_closed(self):
        identity = {'access_token': 'token'}
        client = Mock()
        client.post = AsyncMock(side_effect=httpx.TimeoutException('timeout'))
        client.__aenter__ = AsyncMock(return_value=client)
        client.__aexit__ = AsyncMock(return_value=None)
        with patch('admin_auth.httpx.AsyncClient', return_value=client):
            os.environ['SUPABASE_URL'] = 'https://example.supabase.co'
            os.environ['SUPABASE_ANON_KEY'] = 'anon'
            with self.assertRaises(HTTPException) as caught:
                await has_platform_permission('platform.metrics.read', identity)
        self.assertEqual(caught.exception.status_code, 403)

    async def test_permission_denial_is_false(self):
        response = Mock()
        response.is_error = True
        response.status_code = 403
        client = Mock()
        client.post = AsyncMock(return_value=response)
        client.__aenter__ = AsyncMock(return_value=client)
        client.__aexit__ = AsyncMock(return_value=None)
        with patch('admin_auth.httpx.AsyncClient', return_value=client):
            os.environ['SUPABASE_URL'] = 'https://example.supabase.co'
            os.environ['SUPABASE_ANON_KEY'] = 'anon'
            self.assertFalse(await has_platform_permission(
                'platform.metrics.read',
                {'access_token': 'token'},
            ))

    async def test_permission_denial_logs_actor_without_access_token(self):
        response = Mock()
        response.is_error = False
        response.status_code = 200
        response.json.return_value = False
        client = Mock()
        client.post = AsyncMock(return_value=response)
        client.__aenter__ = AsyncMock(return_value=client)
        client.__aexit__ = AsyncMock(return_value=None)
        identity = {
            'access_token': 'sensitive-bearer-token',
            'user_id': '11111111-1111-1111-1111-111111111111',
        }

        with patch('admin_auth.httpx.AsyncClient', return_value=client):
            with patch('admin_auth.logger.warning') as warning:
                self.assertFalse(await has_platform_permission(
                    'platform.metrics.read',
                    identity,
                ))

        warning.assert_called_once()
        logged_values = repr(warning.call_args)
        self.assertIn(identity['user_id'], logged_values)
        self.assertIn('platform.metrics.read', logged_values)
        self.assertNotIn(identity['access_token'], logged_values)


if __name__ == '__main__':
    unittest.main()
