"""Child data for module 08 (Faculty Profile) and module 09 (Programs Attended by Faculty).

The generic /api/records endpoints own the main record (header + one detail row). The data
that repeats per record lives here:

  Type 8 (Faculty Profile)     -> areas of specialisation, PhD-guide scope (school / dept / programme / domain)
  Type 9 (Programs Attended)   -> proofs (files and links, several types), funding rows

Every endpoint reuses the same helpers as records.py, so the rules are identical to any other
record: the caller needs a grant that covers the record, only Draft records can change, and every
change is written to the audit log.
"""
import base64
import binascii
import re
from datetime import date
from decimal import Decimal
from typing import List, Literal, Optional
from urllib.parse import quote
from uuid import UUID

from typing import Optional as Opt

from fastapi import APIRouter, Depends, HTTPException, Path, Query, Request, Response
from pydantic import Field

from .access import sql_scope
from .db import TYPES, audit, audit_context, connection
from .auth import require_staff
from .fields import StrictBody, safe_proof, sanitize_text_input
from .file_validation import validate_file_content
from .records import STATES, get_record, grant_for, header

router = APIRouter(prefix='/api/records', tags=['Faculty modules'])
list_router = APIRouter(prefix='/api/faculty', tags=['Faculty modules'])

FACULTY_PROFILE, FACULTY_PROGRAM = 8, 9

PROOF_TYPES = ('Certificate', 'Brochure', 'Invitation', 'Sanction Letter', 'Funding Proof', 'Other')
SPONSORING_BODIES = ('Institution', 'AICTE', 'University', 'Other')
SUPPORT_TYPES = ('Registration fee', 'Travel', 'Accommodation', 'Complete support')

MAX_SPECIALISATIONS = 30
MAX_GUIDE_SCOPES = 40
MAX_FUNDING = 20
MAX_PROOFS = 10
MAX_PREVIOUS_EXPERIENCE = 20
MAX_PHOTO_BYTES = 2 * 1024 * 1024


class SpecialisationList(StrictBody):
    items: List[str] = Field(max_length=MAX_SPECIALISATIONS)


class GuideScope(StrictBody):
    school_id: int = Field(gt=0)
    department_id: int = Field(gt=0)
    programme_id: Optional[int] = Field(default=None, gt=0)
    domain: Optional[str] = Field(default=None, max_length=200)


class GuideScopeList(StrictBody):
    items: List[GuideScope] = Field(max_length=MAX_GUIDE_SCOPES)


class ExperienceItem(StrictBody):
    employer: str = Field(min_length=1, max_length=200)
    role: str = Field(min_length=1, max_length=200)
    from_date: date
    to_date: Optional[date] = None


class ExperienceList(StrictBody):
    items: List[ExperienceItem] = Field(max_length=MAX_PREVIOUS_EXPERIENCE)


class PhotoBody(StrictBody):
    content_type: Literal['image/png', 'image/jpeg']
    content_base64: str = Field(min_length=4, max_length=4 * 1024 * 1024)


class FundingItem(StrictBody):
    sponsoring_body: Literal['Institution', 'AICTE', 'University', 'Other']
    # 'Membership fee' is no longer offered but stays valid so older records can still be saved.
    support_type: Literal['Registration fee', 'Travel', 'Accommodation', 'Complete support', 'Membership fee']
    amount: Decimal = Field(ge=0, lt=Decimal(10) ** 14, decimal_places=2)


class FundingList(StrictBody):
    items: List[FundingItem] = Field(max_length=MAX_FUNDING)


class ProofBody(StrictBody):
    proof_type: Literal['Certificate', 'Brochure', 'Invitation', 'Sanction Letter', 'Funding Proof', 'Other']
    kind: Literal['file', 'link']
    url: Optional[str] = Field(default=None, max_length=2048)
    filename: Optional[str] = Field(default=None, min_length=1, max_length=180)
    content_type: Optional[str] = Field(default=None, max_length=100)
    content_base64: Optional[str] = Field(default=None, min_length=4, max_length=4 * 1024 * 1024)


def clean_text(value: str, label: str, limit: int = 200) -> str:
    try:
        text = sanitize_text_input(value, limit)
    except ValueError as error:
        raise HTTPException(422, f'{label}: {error}') from error
    if not text:
        raise HTTPException(422, f'{label} cannot be empty.')
    return text


async def readable_record(conn, staff, record_id, type_id, lock=False):
    row = await get_record(conn, staff, record_id, lock)
    if row['type_id'] != type_id:
        raise HTTPException(404, 'This record has no such details.')
    return row


async def editable_record(conn, staff, record_id, type_id):
    """Lock the record and confirm the caller may edit it. Same rules as PATCH /api/records/{id}."""
    row = await readable_record(conn, staff, record_id, type_id, lock=True)
    role = grant_for(staff, row, 'edit')
    if row['status'] != 'Draft':
        raise HTTPException(409, 'Only drafts can be edited.')
    return row, role


async def record_change(conn, request, staff, row, role, field, old=None, new=None):
    await audit_context(conn, request, staff, role['role_id'])
    await conn.execute('UPDATE records SET edited_by=$2 WHERE id=$1', row['id'], staff.id)
    await audit(conn, request, 'Edited', staff, role['role_id'], row, field=field, old=old, new=new)


def scope_json(row):
    return {key: row[key] for key in ('id', 'school_id', 'department_id', 'programme_id', 'domain')}


def funding_json(row):
    return {'id': row['id'], 'sponsoring_body': row['sponsoring_body'], 'support_type': row['support_type'],
            'amount': str(row['amount'])}


def proof_json(row):
    return {'id': row['id'], 'proof_type': row['proof_type'], 'kind': row['kind'], 'url': row['url'],
            'filename': row['filename'], 'content_type': row['content_type'], 'size': row['size'],
            'added_on': row['added_on']}


def experience_json(row):
    return {'employer': row['employer'], 'role': row['role'], 'from_date': row['from_date'].isoformat(),
            'to_date': row['to_date'].isoformat() if row['to_date'] else None}


async def load_experience(conn, record_id):
    rows = await conn.fetch('SELECT employer,role,from_date,to_date FROM faculty_previous_experience WHERE record_id=$1 ORDER BY from_date DESC,id', record_id)
    return [experience_json(row) for row in rows]


async def load_specialisations(conn, record_id):
    rows = await conn.fetch('SELECT specialisation FROM faculty_specialisations WHERE record_id=$1 ORDER BY id', record_id)
    return [row['specialisation'] for row in rows]


async def load_scopes(conn, record_id):
    rows = await conn.fetch('''SELECT id,school_id,department_id,programme_id,domain
        FROM faculty_guide_scopes WHERE record_id=$1 ORDER BY id''', record_id)
    return [scope_json(row) for row in rows]


async def load_funding(conn, record_id):
    rows = await conn.fetch('SELECT id,sponsoring_body,support_type,amount FROM faculty_program_funding WHERE record_id=$1 ORDER BY id', record_id)
    return [funding_json(row) for row in rows]


async def load_proofs(conn, record_id):
    rows = await conn.fetch('''SELECT id,proof_type,kind,url,filename,content_type,added_on,
        CASE WHEN content IS NULL THEN NULL ELSE octet_length(content) END AS size
        FROM faculty_program_proofs WHERE record_id=$1 ORDER BY id''', record_id)
    return [proof_json(row) for row in rows]


@router.get('/{record_id}/related')
async def related(record_id: UUID, staff=Depends(require_staff), conn=Depends(connection)):
    """Child data for a Faculty Profile (8) or a Programs Attended record (9)."""
    rid = record_id
    async with conn.transaction(isolation='repeatable_read'):
        row = await get_record(conn, staff, rid)
        grant_for(staff, row, 'can_view')
        if row['type_id'] == FACULTY_PROFILE:
            return {'specialisations': await load_specialisations(conn, rid), 'guide_scopes': await load_scopes(conn, rid),
                    'previous_experience': await load_experience(conn, rid),
                    'has_photo': bool(await conn.fetchval('SELECT EXISTS (SELECT 1 FROM faculty_profile_photos WHERE record_id=$1)', rid))}
        if row['type_id'] == FACULTY_PROGRAM:
            return {'proofs': await load_proofs(conn, rid), 'funding': await load_funding(conn, rid)}
    raise HTTPException(404, 'This record type has no related details.')


@router.put('/{record_id}/specialisations')
async def save_specialisations(record_id: UUID, data: SpecialisationList, request: Request,
                               staff=Depends(require_staff), conn=Depends(connection)):
    rid = record_id
    seen, items = set(), []
    for value in data.items:
        text = clean_text(value, 'Specialisation')
        if text.casefold() not in seen:
            seen.add(text.casefold())
            items.append(text)
    async with conn.transaction():
        row, role = await editable_record(conn, staff, rid, FACULTY_PROFILE)
        old = await load_specialisations(conn, rid)
        await conn.execute('DELETE FROM faculty_specialisations WHERE record_id=$1', rid)
        if items:
            await conn.executemany('INSERT INTO faculty_specialisations(record_id,specialisation) VALUES ($1,$2)',
                                   [(rid, item) for item in items])
        if old != items:
            await record_change(conn, request, staff, row, role, 'specialisations', {'items': old}, {'items': items})
    return {'specialisations': items}


@router.put('/{record_id}/guide-scopes')
async def save_guide_scopes(record_id: UUID, data: GuideScopeList, request: Request,
                            staff=Depends(require_staff), conn=Depends(connection)):
    rid = record_id
    items, seen = [], set()
    for scope in data.items:
        domain = clean_text(scope.domain, 'Domain') if scope.domain else None
        key = (scope.school_id, scope.department_id, scope.programme_id, (domain or '').casefold())
        if key not in seen:
            seen.add(key)
            items.append((scope.school_id, scope.department_id, scope.programme_id, domain))
    async with conn.transaction():
        row, role = await editable_record(conn, staff, rid, FACULTY_PROFILE)
        for school_id, department_id, programme_id, _ in items:
            valid = await conn.fetchval('''SELECT EXISTS (SELECT 1 FROM departments d JOIN schools s ON s.id=d.school_id
                WHERE s.active AND d.active AND d.id=$1 AND s.id=$2
                  AND ($3::bigint IS NULL OR EXISTS (SELECT 1 FROM programmes p WHERE p.id=$3 AND p.department_id=d.id)))''',
                department_id, school_id, programme_id)
            if not valid:
                raise HTTPException(422, 'Choose an active school and department, and a programme from that department.')
        old = await load_scopes(conn, rid)
        await conn.execute('DELETE FROM faculty_guide_scopes WHERE record_id=$1', rid)
        if items:
            await conn.executemany('''INSERT INTO faculty_guide_scopes(record_id,school_id,department_id,programme_id,domain)
                VALUES ($1,$2,$3,$4,$5)''', [(rid, *item) for item in items])
        new = await load_scopes(conn, rid)
        strip = lambda rows: [{k: v for k, v in r.items() if k != 'id'} for r in rows]
        if strip(old) != strip(new):
            await record_change(conn, request, staff, row, role, 'guide_scopes', {'items': strip(old)}, {'items': strip(new)})
    return {'guide_scopes': new}


@router.put('/{record_id}/previous-experience')
async def save_previous_experience(record_id: UUID, data: ExperienceList, request: Request,
                                   staff=Depends(require_staff), conn=Depends(connection)):
    rid = record_id
    items = []
    for item in data.items:
        if item.to_date and item.to_date < item.from_date:
            raise HTTPException(422, 'Previous experience: the end date cannot be before the start date.')
        items.append((clean_text(item.employer, 'Employer'), clean_text(item.role, 'Role'), item.from_date, item.to_date))
    async with conn.transaction():
        row, role = await editable_record(conn, staff, rid, FACULTY_PROFILE)
        old = await load_experience(conn, rid)
        await conn.execute('DELETE FROM faculty_previous_experience WHERE record_id=$1', rid)
        if items:
            await conn.executemany('INSERT INTO faculty_previous_experience(record_id,employer,role,from_date,to_date) VALUES ($1,$2,$3,$4,$5)',
                                   [(rid, *item) for item in items])
        new = await load_experience(conn, rid)
        if old != new:
            await record_change(conn, request, staff, row, role, 'previous_experience', {'items': old}, {'items': new})
    return {'previous_experience': new}


@router.put('/{record_id}/photo')
async def save_photo(record_id: UUID, data: PhotoBody, request: Request,
                     staff=Depends(require_staff), conn=Depends(connection)):
    try:
        content = base64.b64decode(data.content_base64, validate=True)
    except (ValueError, binascii.Error):
        raise HTTPException(422, 'The photo is not valid base64.')
    if len(content) > MAX_PHOTO_BYTES:
        raise HTTPException(422, 'The photo must be 2 MB or smaller.')
    validate_file_content(content, data.content_type, 'photo.png' if data.content_type == 'image/png' else 'photo.jpg')
    async with conn.transaction():
        row, role = await editable_record(conn, staff, record_id, FACULTY_PROFILE)
        await conn.execute('''INSERT INTO faculty_profile_photos(record_id,content_type,content) VALUES ($1,$2,$3)
            ON CONFLICT (record_id) DO UPDATE SET content_type=EXCLUDED.content_type, content=EXCLUDED.content, updated_on=now()''',
                           record_id, data.content_type, content)
        await record_change(conn, request, staff, row, role, 'photo', new={'size': len(content)})
    return {'has_photo': True}


@router.get('/{record_id}/photo')
async def get_photo(record_id: UUID, staff=Depends(require_staff), conn=Depends(connection)):
    async with conn.transaction(isolation='repeatable_read'):
        row = await readable_record(conn, staff, record_id, FACULTY_PROFILE)
        grant_for(staff, row, 'can_view')
        photo = await conn.fetchrow('SELECT content_type,content FROM faculty_profile_photos WHERE record_id=$1', record_id)
    if photo is None:
        raise HTTPException(404, 'No photo.')
    return Response(photo['content'], media_type=photo['content_type'], headers={'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'private, no-store'})


@router.put('/{record_id}/funding')
async def save_funding(record_id: UUID, data: FundingList, request: Request,
                       staff=Depends(require_staff), conn=Depends(connection)):
    rid = record_id
    async with conn.transaction():
        row, role = await editable_record(conn, staff, rid, FACULTY_PROGRAM)
        old = await load_funding(conn, rid)
        await conn.execute('DELETE FROM faculty_program_funding WHERE record_id=$1', rid)
        if data.items:
            await conn.executemany('''INSERT INTO faculty_program_funding(record_id,sponsoring_body,support_type,amount)
                VALUES ($1,$2,$3,$4)''', [(rid, i.sponsoring_body, i.support_type, i.amount) for i in data.items])
        new = await load_funding(conn, rid)
        strip = lambda rows: [{k: v for k, v in r.items() if k != 'id'} for r in rows]
        if strip(old) != strip(new):
            await record_change(conn, request, staff, row, role, 'funding', {'items': strip(old)}, {'items': strip(new)})
    return {'funding': new}


@router.post('/{record_id}/proofs', status_code=201)
async def add_proof(record_id: UUID, data: ProofBody, request: Request,
                    staff=Depends(require_staff), conn=Depends(connection)):
    """Add one proof (an uploaded file or a link). A program can have up to 10, of any mix of types."""
    rid = record_id
    url = filename = content_type = content = None
    if data.kind == 'link':
        if not data.url or data.filename or data.content_type or data.content_base64:
            raise HTTPException(422, 'A link proof needs only a URL.')
        url = safe_proof(data.url)
    else:
        if data.url or not (data.filename and data.content_type and data.content_base64):
            raise HTTPException(422, 'A file proof needs a filename, content type and file content.')
        filename, content_type = data.filename, data.content_type
        if any(ord(c) < 32 for c in filename):
            raise HTTPException(422, 'Use a valid filename.')
        try:
            content = base64.b64decode(data.content_base64, validate=True)
        except (ValueError, binascii.Error):
            raise HTTPException(422, 'The file is not valid base64.')
        validate_file_content(content, content_type, filename)
    async with conn.transaction():
        row, role = await editable_record(conn, staff, rid, FACULTY_PROGRAM)
        count = await conn.fetchval('SELECT count(*) FROM faculty_program_proofs WHERE record_id=$1', rid)
        if count >= MAX_PROOFS:
            raise HTTPException(422, f'A program can have at most {MAX_PROOFS} proofs.')
        saved = await conn.fetchrow('''INSERT INTO faculty_program_proofs(record_id,proof_type,kind,url,filename,content_type,content)
            VALUES ($1,$2,$3,$4,$5,$6,$7)
            RETURNING id,proof_type,kind,url,filename,content_type,added_on,
                      CASE WHEN content IS NULL THEN NULL ELSE octet_length(content) END AS size''',
            rid, data.proof_type, data.kind, url, filename, content_type, content)
        await record_change(conn, request, staff, row, role, 'proof_added',
                            new={'proof_type': data.proof_type, 'kind': data.kind, 'name': filename or url})
    return proof_json(saved)


@router.delete('/{record_id}/proofs/{proof_id}', status_code=204)
async def delete_proof(record_id: UUID, proof_id: int, request: Request,
                       staff=Depends(require_staff), conn=Depends(connection)):
    rid = record_id
    async with conn.transaction():
        row, role = await editable_record(conn, staff, rid, FACULTY_PROGRAM)
        removed = await conn.fetchrow('DELETE FROM faculty_program_proofs WHERE id=$1 AND record_id=$2 RETURNING proof_type,kind,url,filename',
                                      proof_id, rid)
        if removed is None:
            raise HTTPException(404, 'Proof not found.')
        await record_change(conn, request, staff, row, role, 'proof_removed',
                            old={'proof_type': removed['proof_type'], 'kind': removed['kind'],
                                 'name': removed['filename'] or removed['url']})
    return Response(status_code=204)


@router.get('/{record_id}/proofs/{proof_id}/download')
async def download_proof(record_id: UUID, proof_id: int, request: Request,
                         staff=Depends(require_staff), conn=Depends(connection)):
    rid = record_id
    async with conn.transaction(isolation='repeatable_read'):
        row = await readable_record(conn, staff, rid, FACULTY_PROGRAM)
        role = grant_for(staff, row, 'can_view')
        proof = await conn.fetchrow('SELECT kind,filename,content FROM faculty_program_proofs WHERE id=$1 AND record_id=$2', proof_id, rid)
        if proof is None or proof['kind'] != 'file':
            raise HTTPException(404, 'This proof has no uploaded file.')
        await audit(conn, request, 'Viewed', staff, role['role_id'], row, field='proof_file')
    return Response(proof['content'], media_type='application/octet-stream', headers={
        'Content-Disposition': "attachment; filename*=UTF-8''" + quote(proof['filename'], safe=''),
        'X-Content-Type-Options': 'nosniff',
    })



# Columns shown in the list for each module. Never restricted columns.
# These are the fields marked * in the requirements (employee id is no longer restricted).
LIST_COLUMNS = {FACULTY_PROFILE: ('employee_id', 'name', 'cadre', 'employment_status', 'university_approval_reference_number',
                                  'joining_date', 'phd'),
                FACULTY_PROGRAM: ('faculty_name', 'faculty_employee_id', 'program_title', 'type', 'role', 'location',
                                  'key_learning_or_outcome')}


@list_router.get('/{type_id}/list')
async def list_with_titles(type_id: int = Path(..., ge=8, le=9), academic_year_id: Opt[int] = Query(None, gt=0),
                           status: Opt[STATES] = None, limit: int = Query(50, ge=1, le=100), offset: int = Query(0, ge=0),
                           staff=Depends(require_staff), conn=Depends(connection)):
    """Like GET /api/records, plus the few detail columns needed to recognise each row. Same scope rules."""
    table = '"' + TYPES[type_id]['table'] + '"'
    rows = await conn.fetch(f'''SELECT r.*, s.name AS school, d.name AS department, y.label AS academic_year,
        EXISTS (SELECT 1 FROM record_reviewers rr WHERE rr.record_id=r.id AND rr.user_id=$2) AS assigned,
        to_jsonb(t) AS detail,
        (SELECT coalesce(array_agg(fs.specialisation ORDER BY fs.id), ARRAY[]::text[]) FROM faculty_specialisations fs WHERE fs.record_id=r.id) AS specialisations,
        (SELECT count(*) FROM faculty_program_proofs fp WHERE fp.record_id=r.id) AS proof_count
        FROM records r JOIN schools s ON s.id=r.school_id JOIN departments d ON d.id=r.department_id
        JOIN academic_years y ON y.id=r.academic_year_id LEFT JOIN {table} t ON t.record_id=r.id
        WHERE {sql_scope(1, 2)} AND r.type_id=$3 AND ($4::bigint IS NULL OR r.academic_year_id=$4)
          AND ($5::record_status IS NULL OR r.status=$5) ORDER BY r.edited_on DESC,r.id DESC LIMIT $6 OFFSET $7''',
        [dict(g) for g in staff.grants], staff.id, type_id, academic_year_id, status, limit + 1, offset)
    keep = LIST_COLUMNS[type_id]
    items = []
    for row in rows[:limit]:
        detail = row['detail'] or {}
        items.append({**header(staff, row), 'school': row['school'], 'department': row['department'],
                      'academic_year': row['academic_year'],
                      'summary': {**{key: detail.get(key) for key in keep}, 'specialisations': list(row['specialisations']),
                                  'proof_count': row['proof_count']}})
    return {'items': items, 'has_more': len(rows) > limit}


@list_router.get('/profiles')
async def profile_directory(staff=Depends(require_staff), conn=Depends(connection)):
    """Faculty profiles the caller may see, so a program can be linked to a faculty member by name."""
    rows = await conn.fetch(f'''SELECT r.id, t.employee_id, t.name
        FROM records r JOIN faculty_profiles t ON t.record_id=r.id
        WHERE {sql_scope(1, 2)} AND r.type_id=8 ORDER BY r.edited_on DESC LIMIT 2000''',
        [dict(g) for g in staff.grants], staff.id)
    return {'items': [{'id': str(row['id']), 'employee_id': row['employee_id'], 'name': row['name']} for row in rows]}


# ------------------------------------------------------------------ quick-add schools / departments / programmes
class NewSchool(StrictBody):
    name: str = Field(min_length=2, max_length=120)


class NewDepartment(StrictBody):
    school_id: int = Field(gt=0)
    name: str = Field(min_length=2, max_length=120)


class NewProgramme(StrictBody):
    department_id: int = Field(gt=0)
    name: str = Field(min_length=2, max_length=120)
    level: Optional[Literal['UG', 'PG', 'PhD', 'Diploma']] = None


def adding_grant(staff):
    """The caller must be allowed to add faculty records (module 08 or 09)."""
    for grant in staff.grants:
        if grant['name'] in ('Reviewer', 'IQAC Member'):
            continue
        if any(grant['permissions'].get(str(t), {}).get('can_add') for t in (FACULTY_PROFILE, FACULTY_PROGRAM)):
            return grant
    raise HTTPException(403, 'Your role cannot add schools, departments or programmes.')


async def free_code(conn, table: str, column: str, base: str, extra: str = '', params=()):
    base = (re.sub(r'[^A-Z0-9]+', '', base.upper()) or 'NEW')[:10]
    taken = {r[0] for r in await conn.fetch(f'SELECT {column} FROM {table} WHERE {column} LIKE $1 {extra}', base + '%', *params)}
    code, n = base, 1
    while code in taken:
        n += 1
        code = f'{base}{n}'
    return code


@list_router.post('/master/school', status_code=201)
async def quick_add_school(data: NewSchool, request: Request, staff=Depends(require_staff), conn=Depends(connection)):
    grant = adding_grant(staff)
    name = clean_text(data.name, 'School name', 120)
    async with conn.transaction():
        if await conn.fetchval('SELECT 1 FROM schools WHERE lower(name)=lower($1)', name):
            raise HTTPException(409, 'A school with this name already exists.')
        code = await free_code(conn, 'schools', 'code', ''.join(w[0] for w in name.split()) if len(name.split()) > 1 else name)
        new_id = await conn.fetchval('INSERT INTO schools(name,code) VALUES ($1,$2) RETURNING id', name, code)
        await audit_context(conn, request, staff, grant['role_id'])
        await audit(conn, request, 'Created', staff, grant['role_id'], field='schools', new={'id': new_id, 'name': name})
    return {'id': new_id, 'name': name}


@list_router.post('/master/department', status_code=201)
async def quick_add_department(data: NewDepartment, request: Request, staff=Depends(require_staff), conn=Depends(connection)):
    grant = adding_grant(staff)
    name = clean_text(data.name, 'Department name', 120)
    async with conn.transaction():
        if not await conn.fetchval('SELECT 1 FROM schools WHERE id=$1 AND active', data.school_id):
            raise HTTPException(422, 'Choose an active school first.')
        if await conn.fetchval('SELECT 1 FROM departments WHERE school_id=$1 AND lower(name)=lower($2)', data.school_id, name):
            raise HTTPException(409, 'This school already has a department with that name.')
        code = await free_code(conn, 'departments', 'code', ''.join(w[0] for w in name.split()) if len(name.split()) > 1 else name,
                               'AND school_id=$2', (data.school_id,))
        new_id = await conn.fetchval('INSERT INTO departments(school_id,name,code) VALUES ($1,$2,$3) RETURNING id', data.school_id, name, code)
        await audit_context(conn, request, staff, grant['role_id'])
        await audit(conn, request, 'Created', staff, grant['role_id'], field='departments', new={'id': new_id, 'name': name})
    return {'id': new_id, 'name': name, 'school_id': data.school_id}


@list_router.post('/master/programme', status_code=201)
async def quick_add_programme(data: NewProgramme, request: Request, staff=Depends(require_staff), conn=Depends(connection)):
    grant = adding_grant(staff)
    name = clean_text(data.name, 'Programme name', 120)
    async with conn.transaction():
        if not await conn.fetchval('SELECT 1 FROM departments d JOIN schools s ON s.id=d.school_id WHERE d.id=$1 AND d.active AND s.active', data.department_id):
            raise HTTPException(422, 'Choose an active department first.')
        if await conn.fetchval('SELECT 1 FROM programmes WHERE department_id=$1 AND lower(name)=lower($2)', data.department_id, name):
            raise HTTPException(409, 'This department already has a programme with that name.')
        code = await free_code(conn, 'programmes', 'code', 'P' + (''.join(w[0] for w in name.split()) if len(name.split()) > 1 else name))
        new_id = await conn.fetchval("INSERT INTO programmes(department_id,name,code,level,status) VALUES ($1,$2,$3,$4,'Active') RETURNING id",
                                     data.department_id, name, code, data.level)
        await audit_context(conn, request, staff, grant['role_id'])
        await audit(conn, request, 'Created', staff, grant['role_id'], field='programmes', new={'id': new_id, 'name': name})
    return {'id': new_id, 'name': name, 'department_id': data.department_id}
