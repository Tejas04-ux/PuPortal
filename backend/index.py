"""FastAPI application entry point with comprehensive security."""
import os
import secrets
from pathlib import Path
from dotenv import load_dotenv

# Load environment variables from .env file
env_path = Path(__file__).resolve().parent.parent / '.env'
load_dotenv(dotenv_path=env_path)

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from starlette.middleware.sessions import SessionMiddleware
from slowapi import Limiter, _rate_limit_exceeded_handler
from slowapi.util import get_remote_address
from slowapi.errors import RateLimitExceeded

from .db import lifespan
from .auth import router as auth_router
from .admin import router as admin_router
from .records import router as records_router
from .reports import router as reports_router

app = FastAPI(
    title='PUPortal Accreditation API',
    version='1.0.0',
    lifespan=lifespan,
)

# Rate limiting setup
limiter = Limiter(key_func=get_remote_address, default_limits=["200/minute"])
app.state.limiter = limiter
app.add_exception_handler(RateLimitExceeded, _rate_limit_exceeded_handler)

# CORS Configuration - Environment-specific origins
# IMPORTANT: CORS must be added BEFORE session middleware to handle preflight requests
ALLOWED_ORIGINS = os.getenv('CORS_ORIGINS', 'http://localhost:3000,http://127.0.0.1:3000').split(',')

app.add_middleware(
    CORSMiddleware,
    allow_origins=ALLOWED_ORIGINS,
    allow_credentials=True,
    allow_methods=['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allow_headers=['Authorization', 'Content-Type', 'X-CSRF-Token', 'Accept'],
    expose_headers=['Content-Disposition'],
    max_age=600
)

# Session middleware for CSRF tokens
# IMPORTANT: Must come AFTER CORS so it processes requests before CSRF middleware
SESSION_SECRET = os.getenv('SESSION_SECRET_KEY', secrets.token_hex(32))
app.add_middleware(
    SessionMiddleware,
    secret_key=SESSION_SECRET,
    session_cookie='pillai_session',
    max_age=28800,  # 8 hours
    same_site='lax',  # Changed from 'strict' to 'lax' for CORS compatibility
    https_only=os.getenv('ENVIRONMENT') == 'production'
)


# CSRF Protection Middleware
@app.middleware('http')
async def csrf_protection(request: Request, call_next):
    """Validate CSRF tokens for state-changing operations"""
    
    # Only check CSRF on state-changing methods
    if request.method in ['POST', 'PUT', 'PATCH', 'DELETE']:
        # Exempt endpoints that don't need CSRF
        # Note: /api/admin/staff is exempt because CMS Studio uses separate authentication
        # When CMS is integrated with backend auth, remove this exemption
        exempt_paths = [
            '/api/auth/login', 
            '/api/auth/csrf-token', 
            '/api/health', 
            '/api/status',
            '/api/admin/staff',  # CMS Studio endpoints (remove when CMS auth is integrated)
        ]
        
        if not any(request.url.path.startswith(path) for path in exempt_paths):
            token_from_header = request.headers.get('X-CSRF-Token')
            token_from_session = request.session.get('csrf_token')
            
            if not token_from_header or not token_from_session or token_from_header != token_from_session:
                return JSONResponse(
                    {'detail': 'CSRF token missing or invalid. Please refresh and try again.'},
                    status_code=403
                )
    
    response = await call_next(request)
    return response


# Security Headers Middleware
@app.middleware('http')
async def security_headers(request: Request, call_next):
    """Add comprehensive security headers to all responses"""
    
    # Check request size before processing
    if request.method in ('POST', 'PATCH', 'PUT', 'DELETE'):
        content_length = request.headers.get('content-length')
        if content_length:
            try:
                size = int(content_length)
                if size > 4_200_000:  # 4.2MB limit
                    return JSONResponse(
                        {'detail': 'Request payload too large. Maximum 4MB allowed.'},
                        status_code=413
                    )
            except ValueError:
                pass
    
    response = await call_next(request)
    
    # Basic security headers
    response.headers['X-Content-Type-Options'] = 'nosniff'
    response.headers['X-Frame-Options'] = 'DENY'
    response.headers['X-XSS-Protection'] = '1; mode=block'
    response.headers['Referrer-Policy'] = 'strict-origin-when-cross-origin'
    
    # Content Security Policy - Strict (no unsafe-inline or unsafe-eval)
    # For Next.js, inline scripts are unavoidable in development but should use nonces in production
    csp_directives = [
        "default-src 'self'",
        "script-src 'self'",  # Removed unsafe-inline and unsafe-eval for production security
        "style-src 'self'",   # Removed unsafe-inline - use external stylesheets
        "img-src 'self' data: https:",
        "font-src 'self' data:",
        "connect-src 'self' https://yvzawbvvkwrmkwtvbhkm.supabase.co",
        "frame-ancestors 'none'",
        "base-uri 'self'",
        "form-action 'self'",
        "object-src 'none'"  # Additional security: block plugins
    ]
    response.headers['Content-Security-Policy'] = '; '.join(csp_directives)
    
    # HSTS - Only in production
    if os.getenv('ENVIRONMENT') == 'production':
        response.headers['Strict-Transport-Security'] = 'max-age=31536000; includeSubDomains; preload'
    
    # Permissions Policy - Disable dangerous features
    response.headers['Permissions-Policy'] = 'geolocation=(), microphone=(), camera=(), payment=(), usb=()'
    
    # Cache Control - Sensitive endpoints should not cache
    if request.url.path not in ['/api/catalog', '/api/schema', '/api/health']:
        response.headers['Cache-Control'] = 'no-store, no-cache, must-revalidate, private'
        response.headers['Pragma'] = 'no-cache'
    
    return response


# CSRF Token Endpoint
@app.get('/api/csrf-token', tags=['Security'])
async def get_csrf_token(request: Request):
    """Get or generate CSRF token for the current session"""
    if 'csrf_token' not in request.session:
        request.session['csrf_token'] = secrets.token_urlsafe(32)
    return {'csrf_token': request.session['csrf_token']}


# Include routers
app.include_router(auth_router)
app.include_router(admin_router)
app.include_router(records_router)
app.include_router(reports_router)


@app.get('/api/health')
async def health():
    """Health check endpoint"""
    return {'status': 'ok', 'version': '1.0.0'}

