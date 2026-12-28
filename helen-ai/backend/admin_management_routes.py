from __future__ import annotations

import logging
import math
from datetime import datetime, timezone
from typing import Any, Literal
from uuid import UUID

from admin_auth import (
    AuthenticatedIdentity,
    authenticated_identity,
    fresh_auth_max_age_seconds,
    has_platform_permission,
    is_fresh_mfa_claim,
    require_platform_permission,
)
from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field
from verification_routes import (
    _request,
    _rpc,
    _json,
)

logger = logging.getLogger(__name__)
router = APIRouter()

user_read_access = require_platform_permission('platform.user.read', require_fresh=True)
user_manage_access = require_platform_permission('platform.user.manage', require_fresh=True)
platform_approval_access = require_platform_permission('platform.control.approve', require_fresh=True)
dashboard_access = require_platform_permission('platform.dashboard.read', require_fresh=True)
metrics_access = require_platform_permission('platform.metrics.read', require_fresh=True)

PlatformPermission = Literal[
    'platform.control.grant',
    'platform.control.revoke',
    'platform.control.approve',
    'platform.audit.read',
    'platform.metrics.read',
    'platform.dashboard.read',
    'platform.teacher_verification.review',
    'platform.institution.review',
    'platform.institution.admin.manage',
    'platform.user.read',
    'platform.user.manage',
]


class AccountStatusRequest(BaseModel):
    suspended: bool
    reason: str = Field(min_length=2, max_length=500)


class PermissionRequest(BaseModel):
    target_user_id: UUID
    change_type: Literal['grant_permission', 'revoke_permission']
    permission: PlatformPermission
    reason: str = Field(min_length=2, max_length=500)


class PermissionDecision(BaseModel):
    decision: Literal['approved', 'rejected']
    reason: str = Field(min_length=2, max_length=500)


async def _request_permission(
    permission: str,
    identity: AuthenticatedIdentity,
) -> None:
    max_age = fresh_auth_max_age_seconds()
    if not is_fresh_mfa_claim(identity.get('claims', {}), max_age):
        raise HTTPException(status_code=403, detail='A fresh MFA-authenticated session is required.')
    if not await has_platform_permission(permission, identity):
        raise HTTPException(status_code=403, detail='You do not have permission for this operation.')


def _validate_object_response(value: Any, key: str) -> dict[str, Any]:
    if not isinstance(value, dict) or not isinstance(value.get(key), list):
        raise HTTPException(status_code=502, detail='Administrative data is malformed.')
    return value


@router.get('/admin/dashboard/summary')
async def get_admin_dashboard_summary(
    identity: AuthenticatedIdentity = Depends(dashboard_access),
    _metrics_identity: AuthenticatedIdentity = Depends(metrics_access),
) -> dict[str, Any]:
    result = await _rpc('admin_dashboard_summary', identity, {})
    if not isinstance(result, dict):
        raise HTTPException(status_code=502, detail='Platform dashboard data is malformed.')
    return result


@router.get('/admin/users')
async def list_platform_users(
    search: str | None = Query(default=None, max_length=120),
    role: Literal['student', 'parent', 'teacher', 'institution_admin', 'admin'] | None = None,
    status: Literal['active', 'suspended'] | None = None,
    sort: Literal['newest', 'oldest'] = 'newest',
    limit: int = Query(default=25, ge=1, le=100),
    offset: int = Query(default=0, ge=0, le=100000),
    identity: AuthenticatedIdentity = Depends(user_read_access),
) -> dict[str, Any]:
    result = await _rpc(
        'admin_list_platform_users',
        identity,
        {
            'p_search': search,
            'p_role': role,
            'p_status': status,
            'p_sort': sort,
            'p_limit': limit,
            'p_offset': offset,
        },
    )
    if (
        not isinstance(result, dict)
        or not isinstance(result.get('total'), int)
        or not isinstance(result.get('items'), list)
        or any(not isinstance(item, dict) for item in result['items'])
    ):
        raise HTTPException(status_code=502, detail='Administrative user data is malformed.')
    return result


@router.get('/admin/users/{user_id}/relationships')
async def get_platform_user_relationships(
    user_id: UUID,
    identity: AuthenticatedIdentity = Depends(user_read_access),
) -> dict[str, Any]:
    result = await _rpc(
        'admin_user_relationships',
        identity,
        {'p_user_id': str(user_id)},
    )
    return _validate_object_response(result, 'relationships')


@router.get('/admin/users/{user_id}/activity')
async def get_platform_user_history(
    user_id: UUID,
    limit: int = Query(default=50, ge=1, le=100),
    identity: AuthenticatedIdentity = Depends(user_read_access),
) -> dict[str, Any]:
    result = await _rpc(
        'admin_user_history',
        identity,
        {'p_user_id': str(user_id), 'p_limit': limit},
    )
    return _validate_object_response(result, 'history')


@router.post('/admin/users/{user_id}/status')
async def set_platform_user_status(
    user_id: UUID,
    body: AccountStatusRequest,
    identity: AuthenticatedIdentity = Depends(user_manage_access),
) -> dict[str, str]:
    auth_user_path = f'auth/v1/admin/users/{user_id}'
    auth_user_response = await _request('GET', auth_user_path, service=True)
    if auth_user_response.status_code == 404:
        raise HTTPException(status_code=404, detail='Account not found.')
    if auth_user_response.is_error:
        logger.warning('Could not inspect the auth account before a status change (status %s).', auth_user_response.status_code)
        raise HTTPException(status_code=502, detail='The account status service is unavailable.')
    auth_user = _json(auth_user_response)
    if isinstance(auth_user, dict) and isinstance(auth_user.get('user'), dict):
        auth_user = auth_user['user']
    if not isinstance(auth_user, dict):
        raise HTTPException(status_code=502, detail='The account status service returned malformed data.')

    previous_ban_duration = _remaining_ban_duration(auth_user.get('banned_until'))
    ban_duration = '876000h' if body.suspended else 'none'
    update_response = await _request(
        'PUT',
        auth_user_path,
        service=True,
        json_body={'ban_duration': ban_duration},
    )
    if update_response.is_error:
        logger.warning('The auth service rejected an account status change (status %s).', update_response.status_code)
        raise HTTPException(status_code=502, detail='The account status could not be changed.')

    try:
        result = await _rpc(
            'admin_set_account_status',
            identity,
            {
                'p_user_id': str(user_id),
                'p_suspended': body.suspended,
                'p_reason': body.reason,
            },
        )
    except HTTPException as error:
        restore_response = await _request(
            'PUT',
            auth_user_path,
            service=True,
            json_body={'ban_duration': previous_ban_duration},
        )
        if restore_response.is_error:
            logger.error(
                'Auth account rollback failed after a database status error (status %s).',
                restore_response.status_code,
            )
            raise HTTPException(
                status_code=502,
                detail='Account status reconciliation failed; operator review is required.',
            ) from error
        raise

    expected_status = 'suspended' if body.suspended else 'active'
    if result != expected_status:
        logger.error('Database returned an unexpected account status after an auth update.')
        raise HTTPException(
            status_code=502,
            detail='The account status could not be confirmed; operator review is required.',
        )
    return {'user_id': str(user_id), 'status': expected_status}


def _remaining_ban_duration(value: Any) -> str:
    if value is None:
        return 'none'
    if not isinstance(value, str):
        raise HTTPException(status_code=502, detail='The account status service returned malformed data.')
    try:
        banned_until = datetime.fromisoformat(value.replace('Z', '+00:00'))
    except ValueError as error:
        raise HTTPException(status_code=502, detail='The account status service returned malformed data.') from error
    if banned_until.tzinfo is None:
        banned_until = banned_until.replace(tzinfo=timezone.utc)
    seconds = math.ceil((banned_until - datetime.now(timezone.utc)).total_seconds())
    return f'{seconds}s' if seconds > 0 else 'none'


@router.get('/admin/activity')
async def list_platform_activity(
    identity: AuthenticatedIdentity = Depends(require_platform_permission(
        'platform.audit.read',
        require_fresh=True,
    )),
    limit: int = Query(default=50, ge=1, le=100),
) -> dict[str, Any]:
    result = await _rpc('admin_recent_activity', identity, {'p_limit': limit})
    return _validate_object_response(result, 'activities')


@router.get('/admin/permissions')
async def get_platform_control_snapshot(
    identity: AuthenticatedIdentity = Depends(platform_approval_access),
) -> dict[str, Any]:
    result = await _rpc('admin_platform_control_snapshot', identity, {})
    if (
        not isinstance(result, dict)
        or not isinstance(result.get('grants'), list)
        or not isinstance(result.get('requests'), list)
    ):
        raise HTTPException(status_code=502, detail='Platform permission data is malformed.')
    return result


@router.post('/admin/permissions/requests')
async def request_platform_permission_change(
    body: PermissionRequest,
    identity: AuthenticatedIdentity = Depends(authenticated_identity),
) -> dict[str, str]:
    if body.permission == 'platform.institution.admin.manage':
        raise HTTPException(
            status_code=422,
            detail='Institution administrator changes must use the institution-specific approval workflow.',
        )
    permission_check = (
        'platform.control.revoke'
        if body.change_type == 'revoke_permission'
        else 'platform.control.grant'
    )
    await _request_permission(permission_check, identity)
    result = await _rpc(
        'request_platform_admin_change',
        identity,
        {
            'p_target_user_id': str(body.target_user_id),
            'p_change_type': body.change_type,
            'p_permission': body.permission,
            'p_reason': body.reason,
        },
    )
    if not isinstance(result, str):
        raise HTTPException(status_code=502, detail='The permission request response is malformed.')
    return {'request_id': result, 'status': 'pending'}


@router.post('/admin/permissions/requests/{request_id}/decision')
async def decide_platform_permission_request(
    request_id: UUID,
    body: PermissionDecision,
    identity: AuthenticatedIdentity = Depends(platform_approval_access),
) -> dict[str, str]:
    rpc_name = (
        'approve_platform_admin_change_request'
        if body.decision == 'approved'
        else 'reject_platform_admin_change_request'
    )
    result = await _rpc(
        rpc_name,
        identity,
        {'p_request_id': str(request_id), 'p_reason': body.reason},
    )
    if not isinstance(result, str):
        raise HTTPException(status_code=502, detail='The permission decision response is malformed.')
    return {'request_id': result, 'decision': body.decision}
