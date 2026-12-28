from __future__ import annotations

import hashlib
import logging
import os
import secrets
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Literal
from uuid import UUID, uuid4
from urllib.parse import quote

import httpx
from admin_auth import (
    AuthenticatedIdentity,
    authenticated_identity,
    fresh_auth_max_age_seconds,
    has_platform_permission,
    is_fresh_mfa_claim,
    require_platform_permission,
)
from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile
from pydantic import BaseModel, Field

logger = logging.getLogger(__name__)
router = APIRouter()

MAX_VERIFICATION_DOCUMENT_BYTES = 10 * 1024 * 1024
ALLOWED_DOCUMENT_TYPES = {
    'application/pdf': b'%PDF-',
    'image/jpeg': b'\xff\xd8\xff',
    'image/png': b'\x89PNG\r\n\x1a\n',
}
TEACHER_REVIEW_PERMISSION = 'platform.teacher_verification.review'
INSTITUTION_REVIEW_PERMISSION = 'platform.institution.review'
INSTITUTION_ADMIN_PERMISSION = 'platform.institution.admin.manage'
PLATFORM_APPROVAL_PERMISSION = 'platform.control.approve'

teacher_review_access = require_platform_permission(TEACHER_REVIEW_PERMISSION, require_fresh=True)
institution_review_access = require_platform_permission(INSTITUTION_REVIEW_PERMISSION, require_fresh=True)
institution_admin_access = require_platform_permission(INSTITUTION_ADMIN_PERMISSION, require_fresh=True)
platform_approval_access = require_platform_permission(PLATFORM_APPROVAL_PERMISSION, require_fresh=True)


async def verification_audit_access(
    identity: AuthenticatedIdentity = Depends(authenticated_identity),
) -> AuthenticatedIdentity:
    _require_fresh(identity)
    if not (
        await has_platform_permission(TEACHER_REVIEW_PERMISSION, identity)
        or await has_platform_permission(INSTITUTION_REVIEW_PERMISSION, identity)
        or await has_platform_permission(INSTITUTION_ADMIN_PERMISSION, identity)
    ):
        raise HTTPException(status_code=403, detail='Verification audit permission is required.')
    return identity


class TeacherApplicationSubmission(BaseModel):
    statement: str = Field(min_length=1, max_length=4000)


class InstitutionApplicationSubmission(BaseModel):
    name: str = Field(min_length=2, max_length=200)
    institution_type: Literal['school', 'college', 'university', 'organization', 'other']
    location: str = Field(min_length=2, max_length=500)
    contact_name: str = Field(min_length=1, max_length=160)
    contact_email: str = Field(min_length=5, max_length=254)
    contact_phone: str = Field(min_length=5, max_length=40)


class InstitutionUpdate(InstitutionApplicationSubmission):
    pass


class ReviewDecision(BaseModel):
    decision: Literal['approved', 'rejected']
    reason: str = Field(min_length=2, max_length=500)


class SuspensionRequest(BaseModel):
    reason: str = Field(min_length=2, max_length=500)


class InstitutionStatusRequest(BaseModel):
    suspended: bool
    reason: str = Field(min_length=2, max_length=500)


class InstitutionAdminRequest(BaseModel):
    user_id: UUID
    reason: str = Field(min_length=2, max_length=500)


class InvitationRequest(BaseModel):
    recipient_email: str = Field(min_length=5, max_length=254)


class InvitationRedeemRequest(BaseModel):
    token: str = Field(min_length=24, max_length=256)


def _supabase_url() -> str:
    value = os.getenv('SUPABASE_URL', '').strip().rstrip('/')
    if not value:
        raise HTTPException(status_code=503, detail='Verification service is not configured.')
    return value


def _anon_headers(identity: AuthenticatedIdentity) -> dict[str, str]:
    anon_key = os.getenv('SUPABASE_ANON_KEY', '').strip()
    if not anon_key:
        raise HTTPException(status_code=503, detail='Verification service is not configured.')
    return {
        'apikey': anon_key,
        'Authorization': f"Bearer {identity['access_token']}",
        'Content-Type': 'application/json',
    }


def _service_headers() -> dict[str, str]:
    key = os.getenv('SUPABASE_SERVICE_ROLE_KEY', '').strip()
    if not key:
        raise HTTPException(status_code=503, detail='Verification service is not configured.')
    return {
        'apikey': key,
        'Authorization': f'Bearer {key}',
        'Content-Type': 'application/json',
    }


async def _request(
    method: str,
    path: str,
    *,
    identity: AuthenticatedIdentity | None = None,
    service: bool = False,
    params: dict[str, str] | None = None,
    json_body: Any = None,
    content: bytes | None = None,
    extra_headers: dict[str, str] | None = None,
) -> httpx.Response:
    if service:
        headers = _service_headers()
    elif identity is not None:
        headers = _anon_headers(identity)
    else:
        raise RuntimeError('A verified user identity is required for caller-scoped Supabase requests.')
    if extra_headers:
        headers.update(extra_headers)
    try:
        async with httpx.AsyncClient(timeout=30) as client:
            response = await client.request(
                method,
                f'{_supabase_url()}/{path.lstrip("/")}',
                params=params,
                json=json_body,
                content=content,
                headers=headers,
            )
    except (httpx.TimeoutException, httpx.ConnectError, httpx.RequestError) as error:
        logger.warning('Verification service request failed for %s.', path.split('?', 1)[0])
        raise HTTPException(status_code=503, detail='Verification service is temporarily unavailable.') from error
    return response


def _handle_database_error(response: httpx.Response) -> None:
    if response.status_code in (401, 403):
        raise HTTPException(status_code=403, detail='You are not authorized for this verification operation.')
    if response.status_code in (400, 409, 422):
        raise HTTPException(status_code=409, detail='The requested verification change was rejected.')
    logger.warning('Verification database operation failed with status %s.', response.status_code)
    raise HTTPException(status_code=502, detail='Verification data could not be loaded or saved.')


async def _rpc(
    name: str,
    identity: AuthenticatedIdentity,
    payload: dict[str, Any],
) -> Any:
    response = await _request(
        'POST',
        f'rest/v1/rpc/{name}',
        identity=identity,
        json_body=payload,
    )
    if response.is_error:
        _handle_database_error(response)
    try:
        return response.json()
    except (ValueError, TypeError):
        raise HTTPException(status_code=502, detail='Verification service returned malformed data.')


def _json(response: httpx.Response) -> Any:
    try:
        return response.json()
    except (ValueError, TypeError):
        raise HTTPException(status_code=502, detail='Verification service returned malformed data.')


def _require_fresh(identity: AuthenticatedIdentity) -> None:
    max_age = fresh_auth_max_age_seconds()
    if not is_fresh_mfa_claim(identity.get('claims', {}), max_age):
        raise HTTPException(status_code=403, detail='A fresh MFA-authenticated session is required.')


@router.get('/verification/teacher-application')
async def get_teacher_application(
    identity: AuthenticatedIdentity = Depends(authenticated_identity),
) -> dict[str, Any]:
    response = await _request(
        'GET',
        'rest/v1/teacher_verification_applications',
        identity=identity,
        params={
            'select': 'id,institution_id,details,status,submitted_at,reviewed_at,decision_reason',
            'order': 'submitted_at.desc.nullslast',
            'limit': '1',
        },
    )
    if response.is_error:
        _handle_database_error(response)
    rows = _json(response)
    return {'application': rows[0] if isinstance(rows, list) and rows else None}


@router.post('/verification/teacher-application')
async def submit_teacher_application(
    body: TeacherApplicationSubmission,
    identity: AuthenticatedIdentity = Depends(authenticated_identity),
) -> dict[str, Any]:
    application_id = await _rpc(
        'submit_teacher_verification_application',
        identity,
        {'p_statement': body.statement},
    )
    return {'application_id': application_id}


@router.post('/verification/institutions')
async def submit_institution_application(
    body: InstitutionApplicationSubmission,
    identity: AuthenticatedIdentity = Depends(authenticated_identity),
) -> dict[str, Any]:
    institution_id = await _rpc(
        'submit_institution_application',
        identity,
        {
            'p_name': body.name,
            'p_institution_type': body.institution_type,
            'p_location': body.location,
            'p_contact_name': body.contact_name,
            'p_contact_email': body.contact_email,
            'p_contact_phone': body.contact_phone,
        },
    )
    return {'institution_id': institution_id}


@router.get('/verification/institutions')
async def get_managed_institutions(
    identity: AuthenticatedIdentity = Depends(authenticated_identity),
) -> list[dict[str, Any]]:
    response = await _request(
        'GET',
        'rest/v1/institutions',
        identity=identity,
        params={
            'select': 'id,name,institution_type,location,contact_name,contact_email,contact_phone,status,submitted_by,decision_reason',
            'order': 'submitted_at.desc',
        },
    )
    if response.is_error:
        _handle_database_error(response)
    rows = _json(response)
    if not isinstance(rows, list):
        raise HTTPException(status_code=502, detail='Verification service returned malformed data.')
    return rows


@router.patch('/verification/institutions/{institution_id}')
async def update_managed_institution(
    institution_id: UUID,
    body: InstitutionUpdate,
    identity: AuthenticatedIdentity = Depends(authenticated_identity),
) -> dict[str, Any]:
    result = await _rpc(
        'update_managed_institution',
        identity,
        {
            'p_institution_id': str(institution_id),
            'p_name': body.name,
            'p_institution_type': body.institution_type,
            'p_location': body.location,
            'p_contact_name': body.contact_name,
            'p_contact_email': body.contact_email,
            'p_contact_phone': body.contact_phone,
        },
    )
    return {'institution_id': result}


@router.post('/verification/institutions/{institution_id}/invitations')
async def create_teacher_invitation(
    institution_id: UUID,
    body: InvitationRequest,
    identity: AuthenticatedIdentity = Depends(authenticated_identity),
) -> dict[str, Any]:
    token = secrets.token_urlsafe(32)
    token_hash = hashlib.sha256(token.encode('utf-8')).hexdigest()
    await _rpc(
        'create_institution_teacher_invitation',
        identity,
        {
            'p_institution_id': str(institution_id),
            'p_recipient_email': body.recipient_email,
            'p_token_hash': token_hash,
            'p_expires_at': (datetime.now(timezone.utc) + timedelta(days=7)).isoformat(),
        },
    )
    return {'token': token, 'expires_in_days': 7}


@router.post('/verification/invitations/redeem')
async def redeem_teacher_invitation(
    body: InvitationRedeemRequest,
    identity: AuthenticatedIdentity = Depends(authenticated_identity),
) -> dict[str, Any]:
    token_hash = hashlib.sha256(body.token.encode('utf-8')).hexdigest()
    application_id = await _rpc(
        'redeem_institution_teacher_invitation',
        identity,
        {'p_token_hash': token_hash},
    )
    return {'application_id': application_id}


@router.post('/verification/documents')
async def upload_verification_document(
    owner_type: Literal['teacher_application', 'institution'] = Form(...),
    owner_id: UUID = Form(...),
    file: UploadFile = File(...),
    identity: AuthenticatedIdentity = Depends(authenticated_identity),
) -> dict[str, Any]:
    content_type = (file.content_type or '').lower()
    signature = ALLOWED_DOCUMENT_TYPES.get(content_type)
    filename = Path(file.filename or '').name.strip()
    if not signature or not filename or len(filename) > 180:
        raise HTTPException(status_code=422, detail='Use a PDF, JPEG, or PNG verification document.')
    if owner_type == 'teacher_application':
        owner_resource = 'rest/v1/teacher_verification_applications'
        owner_params = {
            'id': f'eq.{owner_id}',
            'teacher_id': f'eq.{identity["user_id"]}',
            'status': 'in.(draft,pending)',
            'select': 'id',
            'limit': '1',
        }
    else:
        owner_resource = 'rest/v1/institutions'
        owner_params = {
            'id': f'eq.{owner_id}',
            'status': 'in.(pending,approved)',
            'select': 'id',
            'limit': '1',
        }
    owner_response = await _request(
        'GET',
        owner_resource,
        identity=identity,
        params=owner_params,
    )
    if owner_response.is_error:
        _handle_database_error(owner_response)
    owner_rows = _json(owner_response)
    if not isinstance(owner_rows, list) or not owner_rows:
        raise HTTPException(status_code=404, detail='Verification document owner not found or access denied.')
    contents = await file.read(MAX_VERIFICATION_DOCUMENT_BYTES + 1)
    if len(contents) > MAX_VERIFICATION_DOCUMENT_BYTES:
        raise HTTPException(status_code=413, detail='Verification documents must be 10 MB or smaller.')
    if not contents.startswith(signature):
        raise HTTPException(status_code=422, detail='The document content does not match its file type.')

    object_path = f"{identity['user_id']}/{owner_type}/{owner_id}/{uuid4()}"
    storage_path = f'storage/v1/object/verification-documents/{quote(object_path, safe="/")}'
    upload_response = await _request(
        'POST',
        storage_path,
        service=True,
        content=contents,
        extra_headers={
            'Content-Type': content_type,
            'x-upsert': 'false',
        },
    )
    if upload_response.is_error:
        logger.warning('Verification document storage rejected an upload (status %s).', upload_response.status_code)
        raise HTTPException(status_code=502, detail='The verification document could not be stored.')

    try:
        document_id = await _rpc(
            'record_verification_document',
            identity,
            {
                'p_owner_type': owner_type,
                'p_owner_id': str(owner_id),
                'p_object_path': object_path,
                'p_original_filename': filename,
                'p_content_type': content_type,
                'p_byte_size': len(contents),
            },
        )
    except HTTPException:
        delete_response = await _request(
            'DELETE',
            storage_path,
            service=True,
        )
        if delete_response.is_error:
            logger.error('An unregistered verification file could not be removed from private storage.')
        raise
    return {'document_id': document_id, 'filename': filename}


@router.get('/verification/documents/{document_id}/signed-url')
async def get_verification_document_url(
    document_id: UUID,
    identity: AuthenticatedIdentity = Depends(authenticated_identity),
) -> dict[str, str]:
    metadata_response = await _request(
        'GET',
        'rest/v1/verification_documents',
        identity=identity,
        params={
            'id': f'eq.{document_id}',
            'select': 'object_path,owner_type,owner_id,uploaded_by',
            'limit': '1',
        },
    )
    if metadata_response.is_error:
        _handle_database_error(metadata_response)
    metadata_rows = _json(metadata_response)
    if not isinstance(metadata_rows, list) or not metadata_rows:
        raise HTTPException(status_code=404, detail='Verification document not found or access denied.')
    metadata = metadata_rows[0]
    object_path = metadata.get('object_path')
    if not isinstance(object_path, str) or not object_path:
        raise HTTPException(status_code=502, detail='Verification document metadata is malformed.')
    if metadata.get('uploaded_by') != identity['user_id']:
        _require_fresh(identity)

    response = await _request(
        'POST',
        f"storage/v1/object/sign/verification-documents/{quote(object_path, safe='/')}",
        service=True,
        json_body={'expiresIn': 120},
    )
    if response.is_error:
        logger.warning('Private verification document signing failed with status %s.', response.status_code)
        raise HTTPException(status_code=502, detail='The verification document could not be opened.')
    result = _json(response)
    signed_path = result.get('signedURL') if isinstance(result, dict) else None
    if not isinstance(signed_path, str) or not signed_path:
        raise HTTPException(status_code=502, detail='The verification document could not be opened.')
    if signed_path.startswith('http://') or signed_path.startswith('https://'):
        url = signed_path
    elif signed_path.startswith('/object/'):
        url = f'{_supabase_url()}/storage/v1{signed_path}'
    else:
        url = f"{_supabase_url()}/{signed_path.lstrip('/')}"
    return {'url': url}


@router.get('/admin/verification/teacher-applications')
async def list_teacher_applications(
    status: Literal['pending', 'approved', 'rejected'] = 'pending',
    _identity: AuthenticatedIdentity = Depends(teacher_review_access),
) -> list[dict[str, Any]]:
    response = await _request(
        'GET',
        'rest/v1/teacher_verification_applications',
        service=True,
        params={
            'status': f'eq.{status}',
            'select': 'id,teacher_id,institution_id,details,status,submitted_at,reviewed_at,decision_reason',
            'order': 'submitted_at.desc',
            'limit': '100',
        },
    )
    if response.is_error:
        _handle_database_error(response)
    rows = _json(response)
    if not isinstance(rows, list):
        raise HTTPException(status_code=502, detail='Teacher applications are unavailable.')
    if not rows:
        return []
    ids = ','.join(str(row['teacher_id']) for row in rows if isinstance(row, dict))
    profiles_response = await _request(
        'GET',
        'rest/v1/profiles',
        service=True,
        params={
            'id': f'in.({ids})',
            'select': 'id,full_name,email',
        },
    )
    if profiles_response.is_error:
        _handle_database_error(profiles_response)
    profiles = _json(profiles_response)
    profile_map = {
        row['id']: row for row in profiles
        if isinstance(row, dict) and isinstance(row.get('id'), str)
    } if isinstance(profiles, list) else {}
    return [
        {**row, 'teacher': profile_map.get(row['teacher_id'], {})}
        for row in rows
        if isinstance(row, dict) and isinstance(row.get('teacher_id'), str)
    ]


@router.get('/admin/verification/institutions')
async def list_institution_applications(
    status: Literal['pending', 'approved', 'rejected', 'suspended'] = 'pending',
    _identity: AuthenticatedIdentity = Depends(institution_review_access),
) -> list[dict[str, Any]]:
    response = await _request(
        'GET',
        'rest/v1/institutions',
        service=True,
        params={
            'status': f'eq.{status}',
            'select': 'id,name,institution_type,location,contact_name,contact_email,contact_phone,status,submitted_by,submitted_at,decided_at,decision_reason',
            'order': 'submitted_at.desc',
            'limit': '100',
        },
    )
    if response.is_error:
        _handle_database_error(response)
    rows = _json(response)
    if not isinstance(rows, list):
        raise HTTPException(status_code=502, detail='Institution applications are unavailable.')
    return rows


@router.get('/admin/verification/teachers')
async def list_verified_teachers(
    _identity: AuthenticatedIdentity = Depends(teacher_review_access),
) -> list[dict[str, Any]]:
    return await _list_teachers_by_status('approved')


@router.get('/admin/verification/teachers/suspended')
async def list_suspended_teachers(
    _identity: AuthenticatedIdentity = Depends(teacher_review_access),
) -> list[dict[str, Any]]:
    return await _list_teachers_by_status('suspended')


async def _list_teachers_by_status(status: Literal['approved', 'suspended']) -> list[dict[str, Any]]:
    response = await _request(
        'GET',
        'rest/v1/teacher_profiles',
        service=True,
        params={
            'verification_status': f'eq.{status}',
            'select': 'id,institute_name,place,designation,institution_id,verification_status',
            'order': 'verification_updated_at.desc',
            'limit': '100',
        },
    )
    if response.is_error:
        _handle_database_error(response)
    rows = _json(response)
    if not isinstance(rows, list):
        raise HTTPException(status_code=502, detail='Teacher records are unavailable.')
    if not rows:
        return []
    ids = ','.join(str(row['id']) for row in rows if isinstance(row, dict))
    profiles_response = await _request(
        'GET',
        'rest/v1/profiles',
        service=True,
        params={'id': f'in.({ids})', 'select': 'id,full_name,email'},
    )
    if profiles_response.is_error:
        _handle_database_error(profiles_response)
    profiles = _json(profiles_response)
    profile_map = {
        row['id']: row for row in profiles
        if isinstance(row, dict) and isinstance(row.get('id'), str)
    } if isinstance(profiles, list) else {}
    return [
        {**row, 'teacher': profile_map.get(row['id'], {})}
        for row in rows
        if isinstance(row, dict) and isinstance(row.get('id'), str)
    ]


@router.get('/admin/verification/institutions/managed')
async def list_managed_institutions(
    _identity: AuthenticatedIdentity = Depends(institution_review_access),
) -> list[dict[str, Any]]:
    response = await _request(
        'GET',
        'rest/v1/institutions',
        service=True,
        params={
            'status': 'in.(approved,suspended)',
            'select': 'id,name,institution_type,location,contact_name,contact_email,contact_phone,status,submitted_by,decision_reason',
            'order': 'updated_at.desc',
            'limit': '100',
        },
    )
    if response.is_error:
        _handle_database_error(response)
    rows = _json(response)
    if not isinstance(rows, list):
        raise HTTPException(status_code=502, detail='Institution records are unavailable.')
    return rows


@router.get('/admin/verification/institutions/assignable')
async def list_assignable_institutions(
    _identity: AuthenticatedIdentity = Depends(institution_admin_access),
) -> list[dict[str, Any]]:
    response = await _request(
        'GET',
        'rest/v1/institutions',
        service=True,
        params={
            'status': 'eq.approved',
            'select': 'id,name,institution_type,location,contact_name,contact_email,contact_phone,status,submitted_by,decision_reason',
            'order': 'name.asc',
            'limit': '100',
        },
    )
    if response.is_error:
        _handle_database_error(response)
    rows = _json(response)
    if not isinstance(rows, list):
        raise HTTPException(status_code=502, detail='Approved institutions are unavailable.')
    return rows


@router.get('/admin/verification/institutions/{institution_id}/admins')
async def list_institution_admins(
    institution_id: UUID,
    _identity: AuthenticatedIdentity = Depends(institution_admin_access),
) -> list[dict[str, Any]]:
    response = await _request(
        'GET',
        'rest/v1/institution_admins',
        service=True,
        params={
            'institution_id': f'eq.{institution_id}',
            'revoked_at': 'is.null',
            'select': 'id,user_id,assigned_by,assigned_at',
            'order': 'assigned_at.asc',
        },
    )
    if response.is_error:
        _handle_database_error(response)
    rows = _json(response)
    if not isinstance(rows, list):
        raise HTTPException(status_code=502, detail='Institution administrators are unavailable.')
    return rows


@router.get('/admin/verification/institution-admin-requests')
async def list_institution_admin_requests(
    identity: AuthenticatedIdentity = Depends(platform_approval_access),
) -> list[dict[str, Any]]:
    rows = await _rpc('list_institution_admin_change_requests', identity, {})
    if not isinstance(rows, list):
        raise HTTPException(status_code=502, detail='Institution administrator requests are unavailable.')
    return rows


@router.post('/admin/verification/institution-admin-requests/{request_id}/decision')
async def decide_institution_admin_request(
    request_id: UUID,
    body: ReviewDecision,
    identity: AuthenticatedIdentity = Depends(platform_approval_access),
) -> dict[str, Any]:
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
    return {'request_id': result, 'decision': body.decision}


@router.get('/admin/verification/documents')
async def list_verification_documents(
    owner_type: Literal['teacher_application', 'institution'],
    owner_id: UUID,
    identity: AuthenticatedIdentity = Depends(authenticated_identity),
) -> list[dict[str, Any]]:
    _require_fresh(identity)
    permission = TEACHER_REVIEW_PERMISSION if owner_type == 'teacher_application' else INSTITUTION_REVIEW_PERMISSION
    if not await has_platform_permission(permission, identity):
        raise HTTPException(status_code=403, detail='You are not authorized to review these documents.')
    response = await _request(
        'GET',
        'rest/v1/verification_documents',
        service=True,
        params={
            'owner_type': f'eq.{owner_type}',
            'owner_id': f'eq.{owner_id}',
            'select': 'id,original_filename,content_type,byte_size,created_at',
            'order': 'created_at.asc',
        },
    )
    if response.is_error:
        _handle_database_error(response)
    rows = _json(response)
    if not isinstance(rows, list):
        raise HTTPException(status_code=502, detail='Verification documents are unavailable.')
    return rows


@router.get('/admin/verification/audit')
async def list_verification_audit(
    identity: AuthenticatedIdentity = Depends(verification_audit_access),
) -> list[dict[str, Any]]:
    response = await _request(
        'GET',
        'rest/v1/verification_audit_log',
        identity=identity,
        params={
            'select': 'actor_user_id,target_type,target_id,action,previous_status,new_status,reason,correlation_id,created_at',
            'order': 'created_at.desc',
            'limit': '100',
        },
    )
    if response.is_error:
        _handle_database_error(response)
    rows = _json(response)
    if not isinstance(rows, list):
        raise HTTPException(status_code=502, detail='Verification audit history is unavailable.')
    return rows


@router.post('/admin/verification/teacher-applications/{application_id}/decision')
async def decide_teacher_application(
    application_id: UUID,
    body: ReviewDecision,
    identity: AuthenticatedIdentity = Depends(teacher_review_access),
) -> dict[str, Any]:
    result = await _rpc(
        'review_teacher_verification_application',
        identity,
        {
            'p_application_id': str(application_id),
            'p_decision': body.decision,
            'p_reason': body.reason,
        },
    )
    return {'application_id': result, 'status': body.decision}


@router.post('/admin/verification/teachers/{teacher_id}/suspend')
async def suspend_teacher(
    teacher_id: UUID,
    body: SuspensionRequest,
    identity: AuthenticatedIdentity = Depends(teacher_review_access),
) -> dict[str, Any]:
    result = await _rpc(
        'suspend_verified_teacher',
        identity,
        {'p_teacher_id': str(teacher_id), 'p_reason': body.reason},
    )
    return {'teacher_id': result, 'status': 'suspended'}


@router.post('/admin/verification/teachers/{teacher_id}/reactivate')
async def reactivate_teacher(
    teacher_id: UUID,
    body: SuspensionRequest,
    identity: AuthenticatedIdentity = Depends(teacher_review_access),
) -> dict[str, Any]:
    result = await _rpc(
        'reactivate_suspended_teacher',
        identity,
        {'p_teacher_id': str(teacher_id), 'p_reason': body.reason},
    )
    return {'teacher_id': result, 'status': 'approved'}


@router.post('/admin/verification/institutions/{institution_id}/decision')
async def decide_institution_application(
    institution_id: UUID,
    body: ReviewDecision,
    identity: AuthenticatedIdentity = Depends(institution_review_access),
) -> dict[str, Any]:
    result = await _rpc(
        'review_institution_application',
        identity,
        {
            'p_institution_id': str(institution_id),
            'p_decision': body.decision,
            'p_reason': body.reason,
        },
    )
    return {'institution_id': result, 'status': body.decision}


@router.post('/admin/verification/institutions/{institution_id}/status')
async def change_institution_status(
    institution_id: UUID,
    body: InstitutionStatusRequest,
    identity: AuthenticatedIdentity = Depends(institution_review_access),
) -> dict[str, Any]:
    result = await _rpc(
        'set_institution_suspension',
        identity,
        {
            'p_institution_id': str(institution_id),
            'p_suspend': body.suspended,
            'p_reason': body.reason,
        },
    )
    return {'institution_id': result, 'status': 'suspended' if body.suspended else 'approved'}


@router.post('/admin/verification/institutions/{institution_id}/admins')
async def assign_institution_admin(
    institution_id: UUID,
    body: InstitutionAdminRequest,
    identity: AuthenticatedIdentity = Depends(institution_admin_access),
) -> dict[str, Any]:
    result = await _rpc(
        'assign_institution_admin',
        identity,
        {
            'p_institution_id': str(institution_id),
            'p_user_id': str(body.user_id),
            'p_reason': body.reason,
        },
    )
    return {'request_id': result, 'status': 'pending_approval'}


@router.post('/admin/verification/institutions/{institution_id}/admins/{user_id}/revoke')
async def revoke_institution_admin(
    institution_id: UUID,
    user_id: UUID,
    body: SuspensionRequest,
    identity: AuthenticatedIdentity = Depends(institution_admin_access),
) -> dict[str, Any]:
    result = await _rpc(
        'revoke_institution_admin',
        identity,
        {
            'p_institution_id': str(institution_id),
            'p_user_id': str(user_id),
            'p_reason': body.reason,
        },
    )
    return {'request_id': result, 'status': 'pending_approval'}

