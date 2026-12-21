import os
import time
import unittest
from unittest.mock import AsyncMock, Mock, patch

from fastapi import HTTPException
from fastapi.testclient import TestClient

import admin_auth
import main
from admin_auth import AuthenticatedIdentity


ADMIN_IDENTITY = AuthenticatedIdentity(
    user_id='11111111-1111-1111-1111-111111111111',
    email='admin@example.test',
    access_token='local-test-token',
    aal='aal2',
    amr=[{'method': 'totp'}],
    claims={
        'aal': 'aal2',
        'amr': [{'method': 'totp'}],
        'auth_time': int(time.time()),
    },
)
METRICS = {
    'total_users': 10,
    'students': 5,
    'teachers': 3,
    'parents': 2,
    'verified_teachers': None,
    'pending_teachers': None,
    'teacher_verification_supported': False,
    'institutions_represented': 2,
}


class AdminDashboardRouteTests(unittest.TestCase):
    def setUp(self):
        self.client = TestClient(main.app)
        self.previous_freshness = os.environ.get('PLATFORM_FRESH_AUTH_MAX_AGE_SECONDS')
        os.environ['PLATFORM_FRESH_AUTH_MAX_AGE_SECONDS'] = '600'
        main.app.dependency_overrides[main.authenticated_identity] = lambda: ADMIN_IDENTITY

    def tearDown(self):
        main.app.dependency_overrides.clear()
        if self.previous_freshness is None:
            os.environ.pop('PLATFORM_FRESH_AUTH_MAX_AGE_SECONDS', None)
        else:
            os.environ['PLATFORM_FRESH_AUTH_MAX_AGE_SECONDS'] = self.previous_freshness

    def test_dashboard_metrics_requires_both_permissions_and_fresh_mfa(self):
        with patch.object(
            admin_auth,
            'has_platform_permission',
            new=AsyncMock(return_value=True),
        ) as permission_check, patch.object(
            main,
            'load_admin_dashboard_metrics',
            new=AsyncMock(return_value=main.AdminDashboardMetrics(**METRICS)),
        ):
            response = self.client.get('/admin/dashboard')

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), METRICS)
        checked = [call.args[0] for call in permission_check.await_args_list]
        self.assertEqual(checked, ['platform.dashboard.read', 'platform.metrics.read'])

    def test_dashboard_rejects_missing_dashboard_permission(self):
        with patch.object(
            admin_auth,
            'has_platform_permission',
            new=AsyncMock(return_value=False),
        ):
            response = self.client.get('/admin/dashboard')

        self.assertEqual(response.status_code, 403)

    def test_dashboard_rejects_missing_metrics_permission(self):
        with patch.object(
            admin_auth,
            'has_platform_permission',
            new=AsyncMock(side_effect=[True, False]),
        ):
            response = self.client.get('/admin/dashboard')

        self.assertEqual(response.status_code, 403)

    def test_dashboard_rejects_stale_mfa(self):
        stale_identity = AuthenticatedIdentity({
            **ADMIN_IDENTITY,
            'claims': {
                'aal': 'aal2',
                'amr': [{'method': 'totp'}],
                'auth_time': int(time.time()) - 601,
            },
        })
        main.app.dependency_overrides[main.authenticated_identity] = lambda: stale_identity
        with patch.object(
            admin_auth,
            'has_platform_permission',
            new=AsyncMock(return_value=True),
        ), patch.object(
            main,
            'load_admin_dashboard_metrics',
            new=AsyncMock(),
        ) as load_metrics:
            response = self.client.get('/admin/dashboard')

        self.assertEqual(response.status_code, 403)
        load_metrics.assert_not_awaited()

    def test_dashboard_activity_requires_audit_permission(self):
        with patch.object(
            admin_auth,
            'has_platform_permission',
            new=AsyncMock(side_effect=[True, False]),
        ), patch.object(main, 'request_supabase', new=AsyncMock()) as request:
            response = self.client.get('/admin/dashboard/activity')

        self.assertEqual(response.status_code, 403)
        request.assert_not_awaited()

    def test_dashboard_activity_rejects_missing_dashboard_permission(self):
        with patch.object(
            admin_auth,
            'has_platform_permission',
            new=AsyncMock(return_value=False),
        ), patch.object(main, 'request_supabase', new=AsyncMock()) as request:
            response = self.client.get('/admin/dashboard/activity')

        self.assertEqual(response.status_code, 403)
        request.assert_not_awaited()

    def test_dashboard_activity_rejects_stale_mfa(self):
        stale_identity = AuthenticatedIdentity({
            **ADMIN_IDENTITY,
            'claims': {
                'aal': 'aal2',
                'amr': [{'method': 'totp'}],
                'auth_time': int(time.time()) - 601,
            },
        })
        main.app.dependency_overrides[main.authenticated_identity] = lambda: stale_identity
        with patch.object(
            admin_auth,
            'has_platform_permission',
            new=AsyncMock(return_value=True),
        ), patch.object(main, 'request_supabase', new=AsyncMock()) as request:
            response = self.client.get('/admin/dashboard/activity')

        self.assertEqual(response.status_code, 403)
        request.assert_not_awaited()

    def test_dashboard_activity_returns_only_safe_audit_fields(self):
        raw_audit_row = {
            'action': 'permission_granted',
            'permission': 'platform.dashboard.read',
            'created_at': '2026-01-01T00:00:00Z',
            'actor_user_id': 'actor-id',
            'target_user_id': 'target-id',
            'reason': 'private reason',
            'correlation_id': 'correlation-id',
        }
        response_from_db = Mock()
        response_from_db.is_error = False
        response_from_db.json.return_value = [raw_audit_row]

        def fake_required_env(name: str) -> str:
            return {
                'SUPABASE_URL': 'https://example.test',
                'SUPABASE_ANON_KEY': 'local-anon-key',
            }[name]

        with patch.object(
            admin_auth,
            'has_platform_permission',
            new=AsyncMock(return_value=True),
        ), patch.object(main, 'required_env', side_effect=fake_required_env), patch.object(
            main,
            'request_supabase',
            new=AsyncMock(return_value=response_from_db),
        ) as request:
            response = self.client.get('/admin/dashboard/activity')

        self.assertEqual(response.status_code, 200)
        self.assertEqual(
            response.json(),
            [{
                'action': 'permission_granted',
                'permission': 'platform.dashboard.read',
                'created_at': '2026-01-01T00:00:00Z',
            }],
        )
        self.assertNotIn('actor_user_id', response.text)
        self.assertNotIn('target_user_id', response.text)
        self.assertNotIn('private reason', response.text)
        self.assertEqual(
            request.await_args.kwargs['json']['p_limit'],
            10,
        )

    def test_database_metric_failure_is_not_replaced_with_fabricated_values(self):
        with patch.object(
            admin_auth,
            'has_platform_permission',
            new=AsyncMock(return_value=True),
        ), patch.object(
            main,
            'load_admin_dashboard_metrics',
            new=AsyncMock(side_effect=HTTPException(
                status_code=502,
                detail='Admin dashboard metrics are unavailable.',
            )),
        ):
            response = self.client.get('/admin/dashboard')

        self.assertEqual(response.status_code, 502)
        self.assertEqual(response.json()['detail'], 'Admin dashboard metrics are unavailable.')


class DashboardAggregationTests(unittest.IsolatedAsyncioTestCase):
    async def test_institution_count_normalizes_names_and_ignores_empty_values(self):
        response = Mock()
        response.is_error = False
        response.json.return_value = [
            {'institute_name': '  Example School  '},
            {'institute_name': 'example school'},
            {'institute_name': '   '},
            {'institute_name': None},
        ]
        with patch.object(main, 'required_env', return_value='https://example.test'), patch.object(
            main,
            'service_headers',
            return_value={},
        ), patch.object(
            main,
            'request_supabase',
            new=AsyncMock(return_value=response),
        ) as request:
            count = await main._count_distinct_institutions(Mock(), 4)

        self.assertEqual(count, 1)
        self.assertEqual(request.await_args.kwargs['params']['order'], 'id.asc')

    async def test_institution_count_rejects_malformed_rows(self):
        response = Mock()
        response.is_error = False
        response.json.return_value = ['not-an-object']
        with patch.object(main, 'required_env', return_value='https://example.test'), patch.object(
            main,
            'service_headers',
            return_value={},
        ), patch.object(
            main,
            'request_supabase',
            new=AsyncMock(return_value=response),
        ):
            with self.assertRaises(HTTPException) as raised:
                await main._count_distinct_institutions(Mock(), 1)

        self.assertEqual(raised.exception.status_code, 502)


if __name__ == '__main__':
    unittest.main()
