import os
import time
import unittest
from unittest.mock import AsyncMock, Mock, patch

from fastapi import HTTPException
from fastapi.testclient import TestClient

import admin_auth
import admin_management_routes
import main
from admin_auth import AuthenticatedIdentity


IDENTITY = AuthenticatedIdentity(
    user_id='11111111-1111-1111-1111-111111111111',
    email='reviewer@example.test',
    access_token='test-token',
    claims={
        'aal': 'aal2',
        'amr': [{'method': 'totp'}],
        'auth_time': int(time.time()),
    },
)


class AdminManagementRouteTests(unittest.TestCase):
    def setUp(self):
        self.client = TestClient(main.app)
        self.previous_freshness = os.environ.get('PLATFORM_FRESH_AUTH_MAX_AGE_SECONDS')
        os.environ['PLATFORM_FRESH_AUTH_MAX_AGE_SECONDS'] = '600'
        main.app.dependency_overrides[admin_auth.authenticated_identity] = lambda: IDENTITY

    def tearDown(self):
        main.app.dependency_overrides.clear()
        if self.previous_freshness is None:
            os.environ.pop('PLATFORM_FRESH_AUTH_MAX_AGE_SECONDS', None)
        else:
            os.environ['PLATFORM_FRESH_AUTH_MAX_AGE_SECONDS'] = self.previous_freshness

    def test_user_search_requires_permission_and_passes_bounded_filters(self):
        with patch.object(
            admin_auth,
            'has_platform_permission',
            new=AsyncMock(return_value=True),
        ), patch.object(
            admin_management_routes,
            '_rpc',
            new=AsyncMock(return_value={'total': 0, 'items': []}),
        ) as rpc:
            response = self.client.get('/admin/users?role=teacher&sort=oldest&limit=10')

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), {'total': 0, 'items': []})
        self.assertEqual(rpc.await_args.args[0], 'admin_list_platform_users')
        self.assertEqual(rpc.await_args.args[2], {
            'p_search': None,
            'p_role': 'teacher',
            'p_status': None,
            'p_sort': 'oldest',
            'p_limit': 10,
            'p_offset': 0,
        })

    def test_permission_request_denies_actor_without_grant_permission(self):
        with patch.object(
            admin_auth,
            'has_platform_permission',
            new=AsyncMock(return_value=False),
        ), patch.object(admin_management_routes, '_rpc', new=AsyncMock()) as rpc:
            response = self.client.post(
                '/admin/permissions/requests',
                json={
                    'target_user_id': '22222222-2222-2222-2222-222222222222',
                    'change_type': 'grant_permission',
                    'permission': 'platform.user.read',
                    'reason': 'Request directory access.',
                },
            )

        self.assertEqual(response.status_code, 403)
        rpc.assert_not_awaited()

    def test_generic_permission_request_cannot_bypass_institution_approval_flow(self):
        with patch.object(admin_management_routes, '_rpc', new=AsyncMock()) as rpc:
            response = self.client.post(
                '/admin/permissions/requests',
                json={
                    'target_user_id': '22222222-2222-2222-2222-222222222222',
                    'change_type': 'grant_permission',
                    'permission': 'platform.institution.admin.manage',
                    'reason': 'Request institution access.',
                },
            )

        self.assertEqual(response.status_code, 422)
        self.assertIn('institution-specific approval workflow', response.json()['detail'])
        rpc.assert_not_awaited()

    def test_database_status_failure_restores_previous_auth_ban_state(self):
        auth_account = Mock()
        auth_account.is_error = False
        auth_account.json.return_value = {'user': {'banned_until': None}}
        successful_update = Mock()
        successful_update.is_error = False
        with patch.object(
            admin_auth,
            'has_platform_permission',
            new=AsyncMock(return_value=True),
        ), patch.object(
            admin_management_routes,
            '_request',
            new=AsyncMock(side_effect=[auth_account, successful_update, successful_update]),
        ) as request, patch.object(
            admin_management_routes,
            '_rpc',
            new=AsyncMock(side_effect=HTTPException(status_code=409, detail='Rejected.')),
        ):
            response = self.client.post(
                '/admin/users/22222222-2222-2222-2222-222222222222/status',
                json={'suspended': True, 'reason': 'Policy violation.'},
            )

        self.assertEqual(response.status_code, 409)
        self.assertEqual(request.await_count, 3)
        self.assertEqual(request.await_args_list[1].args[:2], (
            'PUT',
            'auth/v1/admin/users/22222222-2222-2222-2222-222222222222',
        ))
        self.assertEqual(request.await_args_list[2].kwargs['json_body'], {'ban_duration': 'none'})
