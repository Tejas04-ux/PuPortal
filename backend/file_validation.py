"""
File content validation and security checks for uploads
Validates that file contents match declared MIME types and checks for malicious content
"""
import io
import mimetypes
from typing import Tuple

from fastapi import HTTPException


def validate_file_content(content: bytes, declared_type: str, filename: str) -> Tuple[bool, str]:
    """
    Validate uploaded file content for security
    
    Args:
        content: Raw file bytes
        declared_type: MIME type from client
        filename: Original filename
        
    Returns:
        Tuple of (is_valid, error_message)
        
    Raises:
        HTTPException: If file is invalid or contains malicious content
    """
    
    # Check file size
    if len(content) == 0:
        raise HTTPException(422, 'File is empty')
    
    if len(content) > 3_145_728:  # 3MB
        raise HTTPException(422, 'File too large. Maximum size is 3MB')
    
    # Validate filename
    if not filename or len(filename) > 255:
        raise HTTPException(422, 'Invalid filename')
    
    # Check for path traversal attempts in filename
    if '/' in filename or '\\' in filename or '..' in filename:
        raise HTTPException(422, 'Invalid filename: path traversal detected')
    
    # Null bytes are only invalid in a filename or a text file. Binary formats (PNG, JPEG, PDF)
    # legitimately contain them, so file content is checked per type in validate_text().
    if '\x00' in filename:
        raise HTTPException(422, 'Invalid filename: null bytes detected')
    
    # Validate declared MIME type
    allowed_types = {
        'application/pdf': validate_pdf,
        'image/png': validate_image,
        'image/jpeg': validate_image,
        'text/plain': validate_text
    }
    
    if declared_type not in allowed_types:
        raise HTTPException(422, f'File type not allowed: {declared_type}')
    
    # Magic byte verification
    magic_signatures = {
        'application/pdf': [b'%PDF-'],
        'image/png': [b'\x89PNG\r\n\x1a\n'],
        'image/jpeg': [b'\xff\xd8\xff'],
        'text/plain': []  # Text files don't have magic bytes
    }
    
    expected_magic = magic_signatures.get(declared_type, [])
    if expected_magic:
        matches = any(content.startswith(magic) for magic in expected_magic)
        if not matches:
            raise HTTPException(422, f'File content does not match declared type: {declared_type}')
    
    # Type-specific validation
    validator = allowed_types[declared_type]
    validator(content, filename)
    
    return True, ''


def validate_pdf(content: bytes, filename: str):
    """Validate PDF file for security issues"""
    
    # Check PDF header
    if not content.startswith(b'%PDF-'):
        raise HTTPException(422, 'Invalid PDF file: missing header')
    
    # Check for encrypted PDFs (can be used to hide content)
    if b'/Encrypt' in content[:10000]:
        raise HTTPException(422, 'Encrypted PDFs are not allowed')
    
    # Check for JavaScript in PDF (can be malicious)
    dangerous_keywords = [b'/JavaScript', b'/JS', b'/Launch', b'/GoToR', b'/URI']
    for keyword in dangerous_keywords:
        if keyword in content:
            raise HTTPException(422, 'PDF contains potentially dangerous content (JavaScript/External links)')
    
    # Check for suspicious file size (potential PDF bomb)
    # PDF bombs use compression to create huge files from small input
    if len(content) < 1000 and content.count(b'stream') > 100:
        raise HTTPException(422, 'Suspicious PDF structure detected')
    
    return True


def validate_image(content: bytes, filename: str):
    """Validate image file for security issues"""
    
    # Check PNG signature
    if content.startswith(b'\x89PNG'):
        # PNG validation
        if not (b'IHDR' in content[:100] and b'IEND' in content[-100:]):
            raise HTTPException(422, 'Invalid PNG structure')
        
        # Check for excessive dimensions (image bomb)
        # PNG IHDR is at bytes 16-24 (width and height are 4 bytes each)
        if len(content) > 24:
            width = int.from_bytes(content[16:20], 'big')
            height = int.from_bytes(content[20:24], 'big')
            
            if width * height > 25_000_000:  # 25 megapixels
                raise HTTPException(422, 'Image dimensions too large (max 25 megapixels)')
            
            if width > 10000 or height > 10000:
                raise HTTPException(422, 'Image dimensions exceed maximum (10000px)')
    
    # Check JPEG signature
    elif content.startswith(b'\xff\xd8\xff'):
        # JPEG validation
        if not content.endswith(b'\xff\xd9'):
            raise HTTPException(422, 'Invalid JPEG structure: missing end marker')
        
        # Check for EXIF data that could contain malicious code
        # (Just warn, don't reject - EXIF is common and usually safe)
        if b'Exif' in content[:1000]:
            # Could strip EXIF here if needed
            pass
    
    else:
        raise HTTPException(422, 'Unknown image format')
    
    return True


def validate_text(content: bytes, filename: str):
    """Validate text file for security issues"""
    
    try:
        # Attempt to decode as UTF-8
        text = content.decode('utf-8')
    except UnicodeDecodeError:
        raise HTTPException(422, 'Text file must be valid UTF-8')
    
    # Check for excessively long lines (potential DOS)
    lines = text.split('\n')
    if any(len(line) > 10000 for line in lines):
        raise HTTPException(422, 'Text file contains excessively long lines')
    
    # Check for control characters (except common ones)
    allowed_control = {'\n', '\r', '\t'}
    for char in text:
        if ord(char) < 32 and char not in allowed_control:
            raise HTTPException(422, 'Text file contains invalid control characters')
    
    # Check for null bytes
    if '\x00' in text:
        raise HTTPException(422, 'Text file contains null bytes')
    
    return True


def get_safe_content_type(filename: str) -> str:
    """
    Determine safe content type based on file extension
    Never trust client-provided content types
    """
    
    extension_map = {
        '.pdf': 'application/pdf',
        '.png': 'image/png',
        '.jpg': 'image/jpeg',
        '.jpeg': 'image/jpeg',
        '.txt': 'text/plain'
    }
    
    # Get extension from filename
    ext = None
    if '.' in filename:
        ext = '.' + filename.rsplit('.', 1)[1].lower()
    
    return extension_map.get(ext, 'application/octet-stream')
