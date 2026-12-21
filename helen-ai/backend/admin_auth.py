from __future__ import annotations

import json
import logging
import math
import os
import time
from typing import Any

import httpx
import jwt
from fastapi import Depends, Header, HTTPException

logger = logging.getLogger(__name__)


class AuthenticatedIdentity(dict):
    pass


async def fetch_jwks(supabase_url: str) -> dict[str, Any]:
    try:
        async with httpx.AsyncClient(timeout=5.0) as client:
            response = await client.get(f'{supabase_url}/auth/v1/.well-known/jwks.json')
        if response.is_error:
            raise HTTPException(status_code=401, detail='The access token signing keys could not be verified.')
        jwks = response.json()
        if not isinstance(jwks, dict) or not isinstance(jwks.get('keys'), list):
            raise HTTPException(status_code=401, detail='The access token signing keys are invalid.')
        return jwks
    except HTTPException:
        raise
    except (httpx.TimeoutException, httpx.ConnectError, httpx.RequestError):
        raise HTTPException(status_code=401, detail='The access token could not be verified.')
    except (json.JSONDecodeError, ValueError, TypeError):
        raise HTTPException(status_code=401, detail='The access token signing keys are malformed.')


def _validate_numeric_timestamp(claims: dict[str, Any], name: str, now: int) -> int:
    value = claims.get(name)
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        raise HTTPException(status_code=401, detail=f'The access token {name} claim is invalid.')
    if not math.isfinite(value):
        raise HTTPException(status_code=401, detail=f'The access token {name} claim is invalid.')
    value = int(value)
    if value != claims[name]:
        raise HTTPException(status_code=401, detail=f'The access token {name} claim is invalid.')
    if value < 1 or value > now + 31_536_000:
        raise HTTPException(status_code=401, detail=f'The access token {name} claim is invalid.')
    return value


async def validate_jwt_claims(token: str, expected_subject: str | None = None) -> dict[str, Any]:
    try:
        unverified = jwt.decode(
            token,
            options={'verify_signature': False, 'verify_exp': False, 'verify_aud': False, 'verify_iss': False},
        )
    except jwt.PyJWTError:
        raise HTTPException(status_code=401, detail='The access token is malformed.')
    if not isinstance(unverified, dict):
        raise HTTPException(status_code=401, detail='The access token is malformed.')

    try:
        header = jwt.get_unverified_header(token)
    except jwt.PyJWTError:
        raise HTTPException(status_code=401, detail='The access token is malformed.')
    algorithm = header.get('alg')
    if algorithm in (None, 'none') or not isinstance(algorithm, str):
        raise HTTPException(status_code=401, detail='The access token signing algorithm is unsupported.')
    if algorithm not in ('HS256', 'RS256', 'RS384', 'RS512', 'PS256', 'PS384', 'PS512', 'ES256', 'ES384', 'ES512'):
        raise HTTPException(status_code=401, detail='The access token signing algorithm is unsupported.')

    supabase_url = os.getenv('SUPABASE_URL', '').rstrip('/')
    if not supabase_url:
        raise HTTPException(status_code=503, detail='Authentication service is unavailable.')
    try:
        if algorithm == 'HS256':
            signing_key = os.getenv('SUPABASE_JWT_SECRET', '')
            if not signing_key:
                raise HTTPException(status_code=401, detail='The access token signing key is unavailable.')
        else:
            jwks = await fetch_jwks(supabase_url)
            signing_keys = jwt.PyJWKSet.from_dict(jwks).keys
            kid = header.get('kid')
            candidates = [
                item for item in signing_keys
                if getattr(item, 'algorithm_name', algorithm) == algorithm
                and (kid is None or getattr(item, 'key_id', None) == kid)
            ]
            if not candidates:
                raise HTTPException(status_code=401, detail='The access token signing key is unavailable.')
            signing_key = candidates[0].key
        claims = jwt.decode(
            token,
            signing_key,
            algorithms=[algorithm],
            issuer=os.getenv('SUPABASE_JWT_ISSUER', '').strip()
            or f'{supabase_url}/auth/v1',
            audience=os.getenv('SUPABASE_JWT_AUDIENCE', 'authenticated').strip(),
            options={
                'require': ['sub', 'exp', 'iat', 'iss', 'aud'],
                'verify_signature': True,
                'verify_exp': True,
                'verify_iat': True,
                'verify_iss': True,
                'verify_aud': True,
            },
        )
    except HTTPException:
        raise
    except (jwt.PyJWTError, KeyError, TypeError, ValueError, OverflowError):
        raise HTTPException(status_code=401, detail='The access token signature or claims are invalid.')

    now = int(time.time())
    subject = claims.get('sub')
    expires_at = _validate_numeric_timestamp(claims, 'exp', now)
    issued_at = _validate_numeric_timestamp(claims, 'iat', now)
    issuer = claims.get('iss')
    audience = claims.get('aud')

    if not isinstance(subject, str) or not subject:
        raise HTTPException(status_code=401, detail='The access token subject is invalid.')
    if expected_subject is not None and subject != expected_subject:
        raise HTTPException(status_code=401, detail='The access token subject is invalid.')
    if expires_at <= now:
        raise HTTPException(status_code=401, detail='Your session expired. Sign in and try again.')
    if issued_at > now + 30 or issued_at < now - 31_536_000:
        raise HTTPException(status_code=401, detail='The access token is invalid.')
    if issued_at > expires_at:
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
    mfa_methods = {'totp', 'phone', 'webauthn'}
    return any(
        isinstance(entry, dict) and entry.get('method') in mfa_methods
        for entry in amr
    )


def is_fresh_mfa_claim(claims: dict[str, Any], max_age_seconds: int = 600) -> bool:
    if not isinstance(max_age_seconds, int) or isinstance(max_age_seconds, bool):
        return False
    if max_age_seconds < 1 or max_age_seconds > 600:
        return False
    if not aal2_claims(claims):
        return False
    auth_time = claims.get('auth_time')
    if isinstance(auth_time, bool) or not isinstance(auth_time, (int, float)):
        return False
    if not math.isfinite(auth_time):
        return False
    if not float(auth_time).is_integer():
        return False
    now = int(time.time())
    auth_time = int(auth_time)
    if auth_time > now:
        return False
    return now - auth_time <= max_age_seconds


def fresh_auth_max_age_seconds() -> int:
    raw_max_age = os.getenv('PLATFORM_FRESH_AUTH_MAX_AGE_SECONDS', '600')
    try:
        max_age = int(raw_max_age)
    except (TypeError, ValueError):
        raise HTTPException(status_code=503, detail='Fresh authentication configuration is invalid.')
    if str(max_age) != str(raw_max_age).strip() or not 1 <= max_age <= 600:
        raise HTTPException(status_code=503, detail='Fresh authentication configuration is invalid.')
    return max_age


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

    try:
        async with httpx.AsyncClient(timeout=15) as client:
            response = await client.get(
                f'{supabase_url}/auth/v1/user',
                headers={'apikey': anon_key, 'Authorization': f'Bearer {token}'},
            )
    except (httpx.TimeoutException, httpx.ConnectError, httpx.RequestError):
        raise HTTPException(status_code=401, detail='The access token could not be verified.')
    if response.is_error:
        raise HTTPException(status_code=401, detail='Your session expired. Sign in and try again.')
    try:
        auth_user = response.json()
    except (json.JSONDecodeError, ValueError, TypeError):
        raise HTTPException(status_code=401, detail='The authentication response is malformed.')
    if not isinstance(auth_user, dict):
        raise HTTPException(status_code=401, detail='The authentication response is malformed.')
    user_id = auth_user.get('id')
    if not isinstance(user_id, str) or not user_id:
        raise HTTPException(status_code=401, detail='Your session could not be verified.')

    claims = await validate_jwt_claims(token, expected_subject=user_id)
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
    try:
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
    except (httpx.TimeoutException, httpx.ConnectError, httpx.RequestError):
        logger.warning(
            'Platform permission check unavailable: actor=%s permission=%s',
            identity.get('user_id', 'unknown'),
            permission,
        )
        raise HTTPException(status_code=403, detail='Platform authorization could not be verified.')
    if response.is_error:
        if response.status_code in (401, 403):
            logger.warning(
                'Platform permission denied: actor=%s permission=%s',
                identity.get('user_id', 'unknown'),
                permission,
            )
            return False
        raise HTTPException(status_code=502, detail='Could not verify platform authorization.')
    try:
        result = response.json()
    except (json.JSONDecodeError, ValueError, TypeError):
        raise HTTPException(status_code=403, detail='Platform authorization response is malformed.')
    if not isinstance(result, bool):
        logger.warning(
            'Platform permission response invalid: actor=%s permission=%s',
            identity.get('user_id', 'unknown'),
            permission,
        )
        raise HTTPException(status_code=403, detail='Platform authorization response is malformed.')
    if not result:
        logger.warning(
            'Platform permission denied: actor=%s permission=%s',
            identity.get('user_id', 'unknown'),
            permission,
        )
    return result


def require_platform_permission(permission: str, require_fresh: bool = False):
    async def dependency(
        identity: AuthenticatedIdentity = Depends(authenticated_identity),
    ) -> AuthenticatedIdentity:
        if not await has_platform_permission(permission, identity):
            raise HTTPException(status_code=403, detail='You do not have permission for this operation.')
        if require_fresh:
            max_age = fresh_auth_max_age_seconds()
            if not is_fresh_mfa_claim(identity['claims'], max_age):
                raise HTTPException(
                    status_code=403,
                    detail='A fresh MFA-authenticated session is required.',
                )
        return identity
    return dependency
