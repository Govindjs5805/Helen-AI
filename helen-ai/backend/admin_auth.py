from __future__ import annotations

import base64
import json
import os
import time
from typing import Any

import httpx
from fastapi import Depends, Header, HTTPException


class AuthenticatedIdentity(dict):
    pass


def decode_jwt_claims(token: str) -> dict[str, Any]:
    try:
        payload_part = token.split('.')[1]
        payload_part += '=' * (-len(payload_part) % 4)
        payload = json.loads(base64.urlsafe_b64decode(payload_part.encode('ascii')))
    except (ValueError, KeyError, json.JSONDecodeError, UnicodeDecodeError, IndexError):
        raise HTTPException(status_code=401, detail='The access token is invalid.')
    if not isinstance(payload, dict):
        raise HTTPException(status_code=401, detail='The access token is invalid.')
    return payload


def validate_jwt_claims(token: str, expected_subject: str | None = None) -> dict[str, Any]:
    claims = decode_jwt_claims(token)
    now = int(time.time())
    subject = claims.get('sub')
    expires_at = claims.get('exp')
    issued_at = claims.get('iat')
    issuer = claims.get('iss')
    audience = claims.get('aud')

    if not isinstance(subject, str) or not subject:
        raise HTTPException(status_code=401, detail='The access token subject is invalid.')
    if expected_subject is not None and subject != expected_subject:
        raise HTTPException(status_code=401, detail='The access token subject is invalid.')
    if not isinstance(expires_at, (int, float)) or expires_at <= now:
        raise HTTPException(status_code=401, detail='Your session expired. Sign in and try again.')
    if issued_at is not None and (not isinstance(issued_at, (int, float)) or issued_at > now + 30):
        raise HTTPException(status_code=401, detail='The access token is invalid.')

    supabase_url = os.getenv('SUPABASE_URL', '').rstrip('/')
    expected_issuer = os.getenv('SUPABASE_JWT_ISSUER', '').strip() or (
        f'{supabase_url}/auth/v1' if supabase_url else ''
    )
    if expected_issuer and issuer != expected_issuer:
        raise HTTPException(status_code=401, detail='The access token issuer is invalid.')
    if not issuer:
        raise HTTPException(status_code=401, detail='The access token issuer is invalid.')

    expected_audience = os.getenv('SUPABASE_JWT_AUDIENCE', 'authenticated').strip()
    audiences = audience if isinstance(audience, list) else [audience]
    if expected_audience not in audiences:
        raise HTTPException(status_code=401, detail='The access token audience is invalid.')
    return claims


def aal2_claims(claims: dict[str, Any]) -> bool:
    if claims.get('aal') != 'aal2':
        return False
    amr = claims.get('amr')
    if not isinstance(amr, list):
        return False
    return any(isinstance(entry, dict) and entry.get('method') == 'mfa' for entry in amr)


def is_fresh_mfa_claim(claims: dict[str, Any], max_age_seconds: int = 600) -> bool:
    if not aal2_claims(claims):
        return False
    auth_time = claims.get('auth_time')
    if not isinstance(auth_time, (int, float)):
        amr = claims.get('amr')
        if isinstance(amr, list):
            timestamps = [
                entry.get('timestamp')
                for entry in amr
                if isinstance(entry, dict) and isinstance(entry.get('timestamp'), (int, float))
            ]
            auth_time = max(timestamps) if timestamps else None
    if not isinstance(auth_time, (int, float)):
        return False
    now = int(time.time())
    return 0 <= now - int(auth_time) <= max_age_seconds


async def validate_supabase_bearer_token(
    authorization: str | None,
) -> tuple[str, dict[str, Any], dict[str, Any]]:
    if not authorization or not authorization.lower().startswith('bearer '):
        raise HTTPException(status_code=401, detail='Please sign in again to continue.')
    token = authorization.split(' ', 1)[1].strip()
    if not token:
        raise HTTPException(status_code=401, detail='Please sign in again to continue.')

    supabase_url = os.getenv('SUPABASE_URL', '').rstrip('/')
    anon_key = os.getenv('SUPABASE_ANON_KEY', '')
    if not supabase_url or not anon_key:
        raise HTTPException(status_code=503, detail='Authentication service is unavailable.')

    async with httpx.AsyncClient(timeout=15) as client:
        response = await client.get(
            f'{supabase_url}/auth/v1/user',
            headers={'apikey': anon_key, 'Authorization': f'Bearer {token}'},
        )
    if response.is_error:
        raise HTTPException(status_code=401, detail='Your session expired. Sign in and try again.')
    auth_user = response.json()
    user_id = auth_user.get('id')
    if not isinstance(user_id, str) or not user_id:
        raise HTTPException(status_code=401, detail='Your session could not be verified.')

    claims = validate_jwt_claims(token, expected_subject=user_id)
    return token, auth_user, claims


async def authenticated_identity(
    authorization: str | None = Header(default=None),
) -> AuthenticatedIdentity:
    token, auth_user, claims = await validate_supabase_bearer_token(authorization)
    return AuthenticatedIdentity(
        user_id=auth_user['id'],
        email=auth_user.get('email') or '',
        aal=claims.get('aal'),
        amr=claims.get('amr') if isinstance(claims.get('amr'), list) else [],
        access_token=token,
        claims=claims,
    )


async def has_platform_permission(
    permission: str,
    identity: AuthenticatedIdentity,
) -> bool:
    supabase_url = os.getenv('SUPABASE_URL', '').rstrip('/')
    anon_key = os.getenv('SUPABASE_ANON_KEY', '')
    token = identity['access_token']
    async with httpx.AsyncClient(timeout=15) as client:
        response = await client.post(
            f'{supabase_url}/rest/v1/rpc/has_platform_permission',
            headers={
                'apikey': anon_key,
                'Authorization': f'Bearer {token}',
                'Content-Type': 'application/json',
            },
            json={'p_permission': permission},
        )
    if response.is_error:
        if response.status_code in (401, 403):
            return False
        raise HTTPException(status_code=502, detail='Could not verify platform authorization.')
    return response.json() is True


def require_platform_permission(permission: str, require_fresh: bool = False):
    async def dependency(
        identity: AuthenticatedIdentity = Depends(authenticated_identity),
    ) -> AuthenticatedIdentity:
        if not await has_platform_permission(permission, identity):
            raise HTTPException(status_code=403, detail='You do not have permission for this operation.')
        if require_fresh:
            max_age = int(os.getenv('PLATFORM_FRESH_AUTH_MAX_AGE_SECONDS', '600'))
            if not is_fresh_mfa_claim(identity['claims'], max_age):
                raise HTTPException(
                    status_code=403,
                    detail='A fresh MFA-authenticated session is required.',
                )
        return identity
    return dependency
