import os
import time
import unittest
from unittest.mock import AsyncMock, Mock, patch

from fastapi.testclient import TestClient

import admin_auth
import main
import verification_routes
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


class VerificationRouteTests(unittest.TestCase):
    def setUp(self):
        self.client = TestClient(main.app)
        self.previous_freshness = os.environ.get('PLATFORM_FRESH_AUTH_MAX_AGE_SECONDS')
        os.environ['PLATFORM_FRESH_AUTH_MAX_AGE_SECONDS'] = '600'
        main.app.dependency_overrides[verification_routes.authenticated_identity] = lambda: IDENTITY

    def tearDown(self):
        main.app.dependency_overrides.clear()
        if self.previous_freshness is None:
            os.environ.pop('PLATFORM_FRESH_AUTH_MAX_AGE_SECONDS', None)
        else:
            os.environ['PLATFORM_FRESH_AUTH_MAX_AGE_SECONDS'] = self.previous_freshness

    def test_teacher_application_submission_uses_database_workflow(self):
        with patch.object(
            verification_routes,
            '_rpc',
            new=AsyncMock(return_value='application-id'),
        ) as rpc:
            response = self.client.post(
                '/verification/teacher-application',
                json={'statement': 'I teach mathematics.'},
            )

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), {'application_id': 'application-id'})
        self.assertEqual(
            rpc.await_args.args,
            (
                'submit_teacher_verification_application',
                IDENTITY,
                {'p_statement': 'I teach mathematics.'},
            ),
        )

    def test_teacher_review_queue_rejects_missing_permission_before_database_read(self):
        with patch.object(
            admin_auth,
            'has_platform_permission',
            new=AsyncMock(return_value=False),
        ), patch.object(verification_routes, '_request', new=AsyncMock()) as request:
            response = self.client.get('/admin/verification/teacher-applications')

        self.assertEqual(response.status_code, 403)
        request.assert_not_awaited()

    def test_teacher_review_queue_rejects_stale_mfa_before_database_read(self):
        stale_identity = AuthenticatedIdentity({
            **IDENTITY,
            'claims': {
                'aal': 'aal2',
                'amr': [{'method': 'totp'}],
                'auth_time': int(time.time()) - 601,
            },
        })
        main.app.dependency_overrides[verification_routes.authenticated_identity] = lambda: stale_identity
        with patch.object(
            admin_auth,
            'has_platform_permission',
            new=AsyncMock(return_value=True),
        ), patch.object(verification_routes, '_request', new=AsyncMock()) as request:
            response = self.client.get('/admin/verification/teacher-applications')

        self.assertEqual(response.status_code, 403)
        request.assert_not_awaited()

    def test_teacher_review_decision_passes_caller_token_to_database_workflow(self):
        with patch.object(
            admin_auth,
            'has_platform_permission',
            new=AsyncMock(return_value=True),
        ), patch.object(
            verification_routes,
            '_rpc',
            new=AsyncMock(return_value='application-id'),
        ) as rpc:
            response = self.client.post(
                '/admin/verification/teacher-applications/22222222-2222-2222-2222-222222222222/decision',
                json={'decision': 'approved', 'reason': 'Evidence checked.'},
            )

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()['status'], 'approved')
        self.assertEqual(
            rpc.await_args.args[0],
            'review_teacher_verification_application',
        )
        self.assertEqual(rpc.await_args.args[1], IDENTITY)

    def test_institution_admin_request_is_queued_for_two_person_approval(self):
        with patch.object(
            admin_auth,
            'has_platform_permission',
            new=AsyncMock(return_value=True),
        ), patch.object(
            verification_routes,
            '_rpc',
            new=AsyncMock(return_value='change-request-id'),
        ) as rpc:
            response = self.client.post(
                '/admin/verification/institutions/22222222-2222-2222-2222-222222222222/admins',
                json={
                    'user_id': '33333333-3333-3333-3333-333333333333',
                    'reason': 'Assign institution access.',
                },
            )

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), {
            'request_id': 'change-request-id',
            'status': 'pending_approval',
        })
        self.assertEqual(rpc.await_args.args[0], 'assign_institution_admin')

    def test_institution_admin_approval_uses_phase_four_approval_rpc(self):
        with patch.object(
            admin_auth,
            'has_platform_permission',
            new=AsyncMock(return_value=True),
        ), patch.object(
            verification_routes,
            '_rpc',
            new=AsyncMock(return_value='change-request-id'),
        ) as rpc:
            response = self.client.post(
                '/admin/verification/institution-admin-requests/22222222-2222-2222-2222-222222222222/decision',
                json={'decision': 'approved', 'reason': 'Reviewed independently.'},
            )

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()['decision'], 'approved')
        self.assertEqual(rpc.await_args.args[0], 'approve_platform_admin_change_request')

    def test_institution_admin_request_queue_requires_approval_permission(self):
        with patch.object(
            admin_auth,
            'has_platform_permission',
            new=AsyncMock(return_value=False),
        ), patch.object(verification_routes, '_rpc', new=AsyncMock()) as rpc:
            response = self.client.get('/admin/verification/institution-admin-requests')

        self.assertEqual(response.status_code, 403)
        rpc.assert_not_awaited()

    def test_suspended_teacher_queue_filters_suspended_accounts(self):
        response_from_db = Mock()
        response_from_db.is_error = False
        response_from_db.json.return_value = []
        with patch.object(
            admin_auth,
            'has_platform_permission',
            new=AsyncMock(return_value=True),
        ), patch.object(
            verification_routes,
            '_request',
            new=AsyncMock(return_value=response_from_db),
        ) as request:
            response = self.client.get('/admin/verification/teachers/suspended')

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), [])
        self.assertEqual(
            request.await_args.kwargs['params']['verification_status'],
            'eq.suspended',
        )
        self.assertTrue(request.await_args.kwargs['service'])

    def test_application_history_endpoint_filters_approved_teacher_applications(self):
        response_from_db = Mock()
        response_from_db.is_error = False
        response_from_db.json.return_value = []
        with patch.object(
            admin_auth,
            'has_platform_permission',
            new=AsyncMock(return_value=True),
        ), patch.object(
            verification_routes,
            '_request',
            new=AsyncMock(return_value=response_from_db),
        ) as request:
            response = self.client.get('/admin/verification/teacher-applications?status=approved')

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), [])
        self.assertEqual(request.await_args.kwargs['params']['status'], 'eq.approved')
        self.assertIn('reviewed_at,decision_reason', request.await_args.kwargs['params']['select'])

    def test_institution_queue_filters_suspended_institutions(self):
        response_from_db = Mock()
        response_from_db.is_error = False
        response_from_db.json.return_value = []
        with patch.object(
            admin_auth,
            'has_platform_permission',
            new=AsyncMock(return_value=True),
        ), patch.object(
            verification_routes,
            '_request',
            new=AsyncMock(return_value=response_from_db),
        ) as request:
            response = self.client.get('/admin/verification/institutions?status=suspended')

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), [])
        self.assertEqual(request.await_args.kwargs['params']['status'], 'eq.suspended')

    def test_teacher_reactivation_uses_audited_database_workflow(self):
        with patch.object(
            admin_auth,
            'has_platform_permission',
            new=AsyncMock(return_value=True),
        ), patch.object(
            verification_routes,
            '_rpc',
            new=AsyncMock(return_value='teacher-id'),
        ) as rpc:
            response = self.client.post(
                '/admin/verification/teachers/22222222-2222-2222-2222-222222222222/reactivate',
                json={'reason': 'Suspension review completed.'},
            )

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), {
            'teacher_id': 'teacher-id',
            'status': 'approved',
        })
        self.assertEqual(rpc.await_args.args[0], 'reactivate_suspended_teacher')
        self.assertEqual(rpc.await_args.args[2]['p_reason'], 'Suspension review completed.')

    def test_invalid_reason_is_rejected_by_request_schema(self):
        with patch.object(
            admin_auth,
            'has_platform_permission',
            new=AsyncMock(return_value=True),
        ), patch.object(verification_routes, '_rpc', new=AsyncMock()) as rpc:
            response = self.client.post(
                '/admin/verification/institutions/22222222-2222-2222-2222-222222222222/decision',
                json={'decision': 'approved', 'reason': ''},
            )

        self.assertEqual(response.status_code, 422)
        rpc.assert_not_awaited()

    def test_invalid_document_signature_is_rejected_before_storage(self):
        owner_response = Mock()
        owner_response.is_error = False
        owner_response.json.return_value = [{'id': 'application-id'}]
        with patch.object(
            verification_routes,
            '_request',
            new=AsyncMock(return_value=owner_response),
        ) as request:
            response = self.client.post(
                '/verification/documents',
                data={
                    'owner_type': 'teacher_application',
                    'owner_id': '22222222-2222-2222-2222-222222222222',
                },
                files={'file': ('evidence.png', b'not-a-png', 'image/png')},
            )

        self.assertEqual(response.status_code, 422)
        request.assert_awaited_once()
        self.assertFalse(request.await_args.kwargs.get('service', False))

    def test_document_upload_denies_owner_without_rls_visible_access(self):
        owner_response = Mock()
        owner_response.is_error = False
        owner_response.json.return_value = []
        with patch.object(
            verification_routes,
            '_request',
            new=AsyncMock(return_value=owner_response),
        ) as request:
            response = self.client.post(
                '/verification/documents',
                data={
                    'owner_type': 'institution',
                    'owner_id': '22222222-2222-2222-2222-222222222222',
                },
                files={'file': ('evidence.pdf', b'%PDF-1.7 valid content', 'application/pdf')},
            )

        self.assertEqual(response.status_code, 404)
        request.assert_awaited_once()
        self.assertFalse(request.await_args.kwargs.get('service', False))

    def test_signed_document_denies_missing_rls_visible_metadata(self):
        metadata_response = Mock()
        metadata_response.is_error = False
        metadata_response.json.return_value = []
        with patch.object(
            verification_routes,
            '_request',
            new=AsyncMock(return_value=metadata_response),
        ) as request:
            response = self.client.get(
                '/verification/documents/22222222-2222-2222-2222-222222222222/signed-url',
            )

        self.assertEqual(response.status_code, 404)
        request.assert_awaited_once()
        self.assertFalse(request.await_args.kwargs.get('service', False))
        self.assertEqual(request.await_args.kwargs['identity'], IDENTITY)

    def test_audit_history_requires_permission_and_fresh_mfa(self):
        with patch.object(
            verification_routes,
            'has_platform_permission',
            new=AsyncMock(return_value=False),
        ) as permission, patch.object(
            verification_routes,
            '_request',
            new=AsyncMock(),
        ) as request:
            response = self.client.get('/admin/verification/audit')

        self.assertEqual(response.status_code, 403)
        self.assertEqual(permission.await_count, 3)
        request.assert_not_awaited()

    def test_audit_history_rejects_stale_mfa_before_permission_lookup(self):
        stale_identity = AuthenticatedIdentity({
            **IDENTITY,
            'claims': {
                'aal': 'aal2',
                'amr': [{'method': 'totp'}],
                'auth_time': int(time.time()) - 601,
            },
        })
        main.app.dependency_overrides[verification_routes.authenticated_identity] = lambda: stale_identity
        with patch.object(
            verification_routes,
            'has_platform_permission',
            new=AsyncMock(),
        ) as permission, patch.object(
            verification_routes,
            '_request',
            new=AsyncMock(),
        ) as request:
            response = self.client.get('/admin/verification/audit')

        self.assertEqual(response.status_code, 403)
        permission.assert_not_awaited()
        request.assert_not_awaited()

    def test_audit_history_uses_caller_scoped_database_read(self):
        audit_response = Mock()
        audit_response.is_error = False
        audit_response.json.return_value = [{
            'action': 'teacher_application_approved',
            'reason': 'Evidence checked.',
        }]
        with patch.object(
            verification_routes,
            'has_platform_permission',
            new=AsyncMock(return_value=True),
        ), patch.object(
            verification_routes,
            '_request',
            new=AsyncMock(return_value=audit_response),
        ) as request:
            response = self.client.get('/admin/verification/audit')

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()[0]['action'], 'teacher_application_approved')
        self.assertEqual(request.await_args.args[:2], ('GET', 'rest/v1/verification_audit_log'))
        self.assertFalse(request.await_args.kwargs.get('service', False))
        self.assertEqual(request.await_args.kwargs['identity'], IDENTITY)

