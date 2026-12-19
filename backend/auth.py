import hashlib
import hmac
import secrets
import re
from dataclasses import dataclass
from datetime import date
from typing import List, Optional

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from pydantic import BaseModel, ConfigDict, Field, field_validator
from starlette.concurrency import run_in_threadpool

from .access import GRANTS
from .db import audit, client_ip, connection

router = APIRouter(prefix='/api/auth', tags=['Staff authentication'])
bearer = HTTPBearer(auto_error=False)
ACTIVE = '''u.account_status='Active' AND (u.joining_date IS NULL OR u.joining_date <= CURRENT_DATE)
    AND (u.leaving_date IS NULL OR u.leaving_date >= CURRENT_DATE)'''


@router.get('/csrf-token')
async def get_csrf_token(request: Request):
    """Generate and return CSRF token for authenticated sessions"""
    if 'csrf_token' not in request.session:
        request.session['csrf_token'] = secrets.token_hex(32)
    return {'csrf_token': request.session['csrf_token']}


class Login(BaseModel):
    model_config = ConfigDict(extra='forbid')
    email: str = Field(min_length=3, max_length=254)
    password: str = Field(min_length=1, max_length=128)


class PasswordChange(BaseModel):
    model_config = ConfigDict(extra='forbid')
    current_password: str = Field(min_length=1, max_length=128)
    new_password: str = Field(min_length=12, max_length=128)
    
    @field_validator('new_password')
    @classmethod
    def validate_password_strength(cls, v: str) -> str:
        """Enforce strong password requirements"""
        errors = []
        
        if len(v) < 12:
            errors.append("at least 12 characters")
        if not re.search(r'[A-Z]', v):
            errors.append("one uppercase letter")
        if not re.search(r'[a-z]', v):
            errors.append("one lowercase letter")
        if not re.search(r'[0-9]', v):
            errors.append("one number")
        if not re.search(r'[!@#$%^&*(),.?":{}|<>_\-+=\[\]\\\/~`]', v):
            errors.append("one special character")
        
        # Check for common weak passwords
        weak_passwords = [
            'password', 'pillai', 'admin', 'university', 'portal',
            '123456', 'qwerty', 'welcome', 'letmein'
        ]
        if any(weak in v.lower() for weak in weak_passwords):
            errors.append("avoid common words")
        
        # Check for sequential characters
        for i in range(len(v) - 2):
            if v[i:i+3].isdigit():
                try:
                    if int(v[i+1]) == int(v[i]) + 1 and int(v[i+2]) == int(v[i+1]) + 1:
                        errors.append("avoid sequential numbers")
                        break
                except ValueError:
                    pass
        
        if errors:
            raise ValueError(f"Password must contain {', '.join(errors)}")
        
        return v


@dataclass
class Staff:
    id: int
    name: str
    email: str
    school_id: Optional[int]
    department_id: Optional[int]
    needs_reset: bool
    token_hash: str
    session_id: str
    grants: list


def password_digest(password, salt):
    return hashlib.scrypt(password.encode(), salt=salt, n=2**15, r=8, p=1, maxmem=64*1024*1024).hex()


def hash_password(password):
    salt = secrets.token_bytes(16)
    return f'{salt.hex()}:{password_digest(password, salt)}'


def verify_password(password, stored):
    if stored:
        salt, digest = stored.split(':', 1)
    else:
        salt, digest = '00' * 16, '00' * 64
    return hmac.compare_digest(password_digest(password, bytes.fromhex(salt)), digest) and bool(stored)


def digest_token(token):
    return hashlib.sha256(token.encode()).hexdigest()


def profile(staff):
    return {'id': staff.id, 'name': staff.name, 'email': staff.email, 'school_id': staff.school_id,
            'department_id': staff.department_id, 'password_reset_required': staff.needs_reset,
            'roles': sorted({grant['name'] for grant in staff.grants}),
            'add_types': sorted({int(type_id) for grant in staff.grants for type_id, flags in grant['permissions'].items()
                                 if grant['name'] not in ('Reviewer','IQAC Member') and flags.get('can_add')})}


async def current_staff(credentials: Optional[HTTPAuthorizationCredentials] = Depends(bearer), conn=Depends(connection)):
    if credentials is None or len(credentials.credentials) != 43:
        raise HTTPException(401, 'Sign in with a staff account.', headers={'WWW-Authenticate': 'Bearer'})
    token_hash = digest_token(credentials.credentials)
    row = await conn.fetchrow(f'''SELECT u.id, concat_ws(' ',u.first_name,u.last_name) AS name, u.official_email,
        u.school_id, u.department_id, u.password_reset_required
        FROM staff_sessions s JOIN users u ON u.id=s.user_id
        WHERE s.token_hash=$1 AND s.expires_at>now() AND {ACTIVE}''', token_hash)
    if row is None:
        raise HTTPException(401, 'Your session has expired. Sign in again.', headers={'WWW-Authenticate': 'Bearer'})
    return Staff(row['id'], row['name'], row['official_email'], row['school_id'], row['department_id'],
                 bool(row['password_reset_required']), token_hash, digest_token('audit:' + token_hash)[:20],
                 await conn.fetch(GRANTS,row['id']))


async def require_staff(staff=Depends(current_staff)):
    if staff.needs_reset:
        raise HTTPException(403, 'Change your password before opening accreditation records.')
    return staff


RATE_LIMIT = '''INSERT INTO sign_in_limits(bucket,attempts,expires_at) VALUES ($1,1,now()+interval '15 minutes')
    ON CONFLICT (bucket) DO UPDATE SET
      attempts=CASE WHEN sign_in_limits.expires_at <= now() THEN 1 ELSE least(sign_in_limits.attempts+1,201) END,
      expires_at=CASE WHEN sign_in_limits.expires_at <= now() THEN excluded.expires_at ELSE sign_in_limits.expires_at END
    RETURNING attempts'''


async def check_account_lockout(conn, user_id: int):
    """Check if account is locked due to failed login attempts"""
    lockout = await conn.fetchrow('''
        SELECT locked_until, failed_attempts, locked_by_admin
        FROM account_lockouts
        WHERE user_id = $1 AND (locked_until > now() OR locked_by_admin = true)
    ''', user_id)
    
    if lockout:
        if lockout['locked_by_admin']:
            raise HTTPException(403, 'Account locked by administrator. Contact support.')
        
        import datetime
        remaining = lockout['locked_until'] - datetime.datetime.now(datetime.timezone.utc)
        minutes = int(remaining.total_seconds() / 60)
        raise HTTPException(429, f'Account locked. Try again in {minutes} minutes.', 
                          headers={'Retry-After': str(int(remaining.total_seconds()))})


async def record_failed_login(conn, user_id: int):
    """Record failed login and lock account if threshold exceeded"""
    await conn.fetchrow('''
        INSERT INTO account_lockouts (user_id, locked_until, failed_attempts, last_attempt_at)
        VALUES ($1, now() + interval '1 hour', 1, now())
        ON CONFLICT (user_id) DO UPDATE SET
            failed_attempts = CASE 
                WHEN account_lockouts.last_attempt_at < now() - interval '1 hour' THEN 1
                ELSE account_lockouts.failed_attempts + 1 END,
            last_attempt_at = now(),
            locked_until = CASE 
                WHEN account_lockouts.failed_attempts + 1 >= 10 THEN now() + interval '24 hours'
                WHEN account_lockouts.failed_attempts + 1 >= 5 THEN now() + interval '1 hour'
                ELSE now() + interval '15 minutes' END
        RETURNING failed_attempts, locked_until
    ''', user_id)


async def clear_account_lockout(conn, user_id: int):
    """Clear lockout on successful login"""
    await conn.execute('DELETE FROM account_lockouts WHERE user_id = $1', user_id)


@router.post('/login')
async def login(data: Login, request: Request, response: Response, conn=Depends(connection)):
    """Authenticate user and create session with HttpOnly cookie"""
    import asyncio
    
    email = data.email.strip().lower()
    email_bucket = 'email:' + digest_token(email)
    ip_bucket = 'ip:' + str(client_ip(request) or 'unknown')
    
    # Rate limiting
    if await conn.fetchval(RATE_LIMIT, ip_bucket) > 200 or await conn.fetchval(RATE_LIMIT, email_bucket) > 6:
        raise HTTPException(429, 'Too many sign-in attempts. Try again in 15 minutes.', headers={'Retry-After': '900'})
    
    # Fetch user (always do this even if email doesn't exist)
    row = await conn.fetchrow(f'''SELECT u.id, c.password_hash FROM users u JOIN staff_credentials c ON c.user_id=u.id
        WHERE lower(u.official_email)=$1 AND {ACTIVE}''', email)
    
    # Check account lockout BEFORE attempting password verification
    if row:
        await check_account_lockout(conn, row['id'])
    
    # Always compute password hash to prevent timing attacks
    dummy_hash = 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855'  # SHA256 of empty string
    password_hash = row['password_hash'] if row else dummy_hash
    
    # Verify password
    is_valid = await run_in_threadpool(verify_password, data.password, password_hash if row else None)
    
    # Add uniform delay to prevent timing attacks (500ms)
    await asyncio.sleep(0.5)

    if not is_valid or not row:
        if row:
            await record_failed_login(conn, row['id'])
            await audit(conn, request, 'Failed Login', user_id=row['id'])
        else:
            await audit(conn, request, 'Failed Login', user_id=None)
        raise HTTPException(401, 'Invalid credentials. Please check your email and password.')
    
    # Generate secure token
    token = secrets.token_urlsafe(32)
    token_hash = digest_token(token)
    
    async with conn.transaction():
        # Verify user is still active
        

        authorized = await conn.fetchval(f'''SELECT u.id FROM users u JOIN staff_credentials c ON c.user_id=u.id
            WHERE u.id=$1 AND c.password_hash=$2 AND {ACTIVE} FOR UPDATE OF u''', row['id'], row['password_hash'])
        if not authorized:
            raise HTTPException(401, 'Invalid credentials. Please check your email and password.')
        await clear_account_lockout(conn, row['id'])
        # Update last login
        await conn.execute('UPDATE users SET last_login=now() WHERE id=$1', row['id'])
        
        # Clean up old sessions
        await conn.execute('DELETE FROM staff_sessions WHERE user_id=$1 AND expires_at <= now()', row['id'])
        
        # Clear rate limit for successful login
        await conn.execute('DELETE FROM sign_in_limits WHERE bucket=$1', email_bucket)
        
        # Create new session
        await conn.execute("INSERT INTO staff_sessions(token_hash,user_id,expires_at) VALUES($1,$2,now()+interval '8 hours')",
                           token_hash, row['id'])
        
        # Audit log
        await audit(conn, request, 'Login', Staff(row['id'], '', email, None, None, False, token_hash,
                                                 digest_token('audit:' + token_hash)[:20], []))
    
    # Set HttpOnly cookie
    import os
    response.set_cookie(
        key='session_token',
        value=token,
        httponly=True,  # Prevents JavaScript access
        secure=os.getenv('ENVIRONMENT') == 'production',  # HTTPS only in production
        samesite='strict',  # CSRF protection
        max_age=28800,  # 8 hours
        path='/'
    )
    
    return {
        'message': 'Login successful',
        'expires_in': 28800,
        'access_token': token,  # Also return for backward compatibility
        'token_type': 'bearer'
    }


@router.get('/me')
async def me(staff=Depends(current_staff)):
    return profile(staff)

@router.post('/refresh', status_code=204)
async def refresh_session(staff=Depends(current_staff), conn=Depends(connection)):
    """Refresh session expiration on user activity (sliding window)"""
    updated = await conn.fetchval('''
        UPDATE staff_sessions
        SET expires_at = now() + interval '8 hours'
        WHERE token_hash = $1 AND expires_at > now()
        RETURNING user_id
    ''', staff.token_hash)

    if not updated:
        raise HTTPException(401, 'Session expired. Please log in again.')

    return Response(status_code=204)


@router.post('/logout', status_code=204)
async def logout(staff=Depends(current_staff), conn=Depends(connection)):
    await conn.execute('DELETE FROM staff_sessions WHERE token_hash=$1', staff.token_hash)
    return Response(status_code=204)


@router.post('/password', status_code=204)
async def change_password(data: PasswordChange, request: Request, staff=Depends(current_staff), conn=Depends(connection)):
    if data.current_password == data.new_password:
        raise HTTPException(422, 'Choose a different password.')
    digest = await conn.fetchval('SELECT password_hash FROM staff_credentials WHERE user_id=$1', staff.id)
    if not await run_in_threadpool(verify_password, data.current_password, digest):
        raise HTTPException(401, 'The current password did not match.')
    password_hash = await run_in_threadpool(hash_password, data.new_password)
    async with conn.transaction():
        await conn.fetchval('SELECT id FROM users WHERE id=$1 FOR UPDATE', staff.id)
        changed = await conn.fetchval('UPDATE staff_credentials SET password_hash=$1 WHERE user_id=$2 AND password_hash=$3 RETURNING user_id',
                                      password_hash, staff.id, digest)
        if not changed:
            raise HTTPException(409, 'The password was changed in another session.')
        await conn.execute('UPDATE users SET password_reset_required=false, edited_by=$1, edited_on=now() WHERE id=$1', staff.id)
        await conn.execute('DELETE FROM staff_sessions WHERE user_id=$1', staff.id)
        await audit(conn, request, 'Edited', staff, field='password_changed')
    return Response(status_code=204)
