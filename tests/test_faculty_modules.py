"""Modules 08 (Faculty Profile) and 09 (Programs Attended by Faculty).

Catalog checks always run. The API tests need a PostgreSQL database that was created from
public/accreditation.sql (or migrated with database/migrations/2026-12-18_faculty_modules.sql):

    TEST_DATABASE_URL=postgresql://user:pass@localhost/dbname python -m unittest tests.test_faculty_modules

They create and delete their own rows inside the database named by TEST_DATABASE_URL, so use a
scratch database, not production.
"""
import asyncio
import base64
import os
import unittest
from uuid import uuid4

import asyncpg
from fastapi.testclient import TestClient

from backend.auth import hash_password
from backend.db import TYPES, configure_connection

PASSWORD = 'Str0ng!Passw0rd#x'
PDF = b'%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\ntrailer\n<< /Root 1 0 R >>\n%%EOF\n'


PNG = b'\x89PNG\r\n\x1a\n' + b'\x00\x00\x00\rIHDR' + b'\x00\x00\x00\x01\x00\x00\x00\x01' + b'\x08\x02\x00\x00\x00' + b'\x00' * 20 + b'\x00\x00\x00\x00IEND\xaeB`\x82'


def b64(data):
    return base64.b64encode(data).decode()


class CatalogTests(unittest.TestCase):
    def test_faculty_profile_fields_follow_the_meeting_notes(self):
        keys = [c['key'] for c in TYPES[8]['columns']]
        for needed in ('employee_id', 'name', 'photo', 'gender', 'date_of_birth', 'email', 'phone', 'designation', 'employment_type', 'cadre',
                       'teaching_experience', 'industry_experience', 'research_experience', 'employment_status', 'university_approval_status',
                       'university_approval_reference_number', 'joining_date', 'date_of_last_promotion', 'leaving_date', 'phd', 'phd_university',
                       'phd_award_year', 'recognised_phd_guide', 'number_of_research_scholars_registered', 'additional_responsibilities',
                       'orcid_id', 'scopus_id', 'google_scholar_id'):
            self.assertIn(needed, keys)
        by_key = {c['key']: c for c in TYPES[8]['columns']}
        self.assertEqual(by_key['employment_type']['options'], ['Permanent', 'Contractual', 'Visiting'])
        self.assertEqual(by_key['cadre']['options'], ['Professor', 'Assistant Professor', 'Ad-hoc', 'Visiting'])
        self.assertEqual(by_key['employment_status']['options'], ['Active', 'Resigned', 'Retired'])
        self.assertEqual(by_key['designation']['options'], [])  # free text
        self.assertEqual({k for k, c in by_key.items() if c['restricted']}, {'date_of_birth', 'email', 'phone'})

    def test_programs_attended_fields_follow_the_meeting_notes(self):
        by_key = {c['key']: c for c in TYPES[9]['columns']}
        self.assertEqual(by_key['type']['options'],
                         ['Workshop', 'Seminar', 'STTP', 'FDP', 'Conference', 'Certificate Program'])
        self.assertNotIn('Orientation', by_key['type']['options'])
        for moved in ('sponsoring_body_for_the_support', 'support_type', 'amount_supported'):
            self.assertNotIn(moved, by_key)  # now rows in faculty_program_funding

    def test_columns_and_fields_still_line_up(self):
        for type_id in (8, 9):
            self.assertEqual(len(TYPES[type_id]['columns']), len(TYPES[type_id]['fields']))


DATABASE_URL = os.getenv('TEST_DATABASE_URL')


@unittest.skipUnless(DATABASE_URL, 'set TEST_DATABASE_URL to run the API tests')
class FacultyApiTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tag = uuid4().hex[:8]
        cls.ids = asyncio.run(cls.seed())
        os.environ['DATABASE_URL'] = DATABASE_URL
        from api.index import app
        cls.client = TestClient(app)
        cls.client.__enter__()
        cls.coord = cls.login(f'coord-{cls.tag}@test.example')
        cls.other = cls.login(f'other-{cls.tag}@test.example')

    @classmethod
    def tearDownClass(cls):
        cls.client.__exit__(None, None, None)
        asyncio.run(cls.cleanup())

    @classmethod
    async def connect(cls):
        conn = await asyncpg.connect(DATABASE_URL, server_settings={'search_path': 'accreditation,pg_catalog'})
        await configure_connection(conn)
        return conn

    @classmethod
    async def seed(cls):
        conn = await cls.connect()
        try:
            t = cls.tag
            school = await conn.fetchval('INSERT INTO schools(name,code) VALUES ($1,$2) RETURNING id', f'School {t}', f'S{t}')
            other_school = await conn.fetchval('INSERT INTO schools(name,code) VALUES ($1,$2) RETURNING id', f'Other {t}', f'O{t}')
            dept = await conn.fetchval('INSERT INTO departments(school_id,name,code) VALUES ($1,$2,$3) RETURNING id', school, f'Dept {t}', 'D1')
            dept2 = await conn.fetchval('INSERT INTO departments(school_id,name,code) VALUES ($1,$2,$3) RETURNING id', school, f'Dept2 {t}', 'D2')
            other_dept = await conn.fetchval('INSERT INTO departments(school_id,name,code) VALUES ($1,$2,$3) RETURNING id', other_school, f'OD {t}', 'D1')
            prog = await conn.fetchval("INSERT INTO programmes(department_id,name,code,level) VALUES ($1,$2,$3,'UG') RETURNING id", dept, f'Prog {t}', f'P{t}')
            year = await conn.fetchval("INSERT INTO academic_years(label,start_date,end_date,financial_year_label) VALUES ($1,'2090-06-01','2091-05-31','x') RETURNING id", f'AY{t}')
            role = await conn.fetchval("SELECT id FROM roles WHERE name='Department Coordinator'")
            admin = await conn.fetchval("SELECT id FROM users ORDER BY id LIMIT 1")
            users = []
            for name, sch, dep in (('coord', school, dept), ('other', other_school, other_dept)):
                uid = await conn.fetchval('''INSERT INTO users(employee_id,first_name,last_name,staff_type,official_email,account_status,school_id,department_id,password_reset_required)
                    VALUES ($1,'T','U','Non-teaching',$2,'Active',$3,$4,false) RETURNING id''', f'{name}{t}', f'{name}-{t}@test.example', sch, dep)
                await conn.execute('INSERT INTO staff_credentials(user_id,password_hash) VALUES ($1,$2)', uid, hash_password(PASSWORD))
                await conn.execute('''INSERT INTO user_role_assignments(user_id,role_id,school_id,department_id,valid_from,assigned_by)
                    VALUES ($1,$2,$3,$4,CURRENT_DATE,$5)''', uid, role, sch, dep, admin or uid)
                users.append(uid)
            return dict(school=school, other_school=other_school, dept=dept, dept2=dept2, other_dept=other_dept,
                        prog=prog, year=year, users=users)
        finally:
            await conn.close()

    @classmethod
    async def cleanup(cls):
        conn = await cls.connect()
        try:
            # The workflow trigger only allows deleting drafts, and one test leaves a submitted record behind.
            async with conn.transaction():
                await conn.execute('ALTER TABLE records DISABLE TRIGGER record_workflow')
                await conn.execute("SELECT set_config('app.reason', 'test cleanup', true)")
                await conn.execute('DELETE FROM records WHERE school_id=$1', cls.ids['school'])  # children cascade
                await conn.execute('ALTER TABLE records ENABLE TRIGGER record_workflow')
        finally:
            await conn.close()

    @classmethod
    def login(cls, email):
        response = cls.client.post('/api/auth/login', json={'email': email, 'password': PASSWORD})
        assert response.status_code == 200, response.text
        return {'Authorization': 'Bearer ' + response.json()['access_token']}

    def record(self, type_id, details, headers=None):
        i = self.ids
        body = {'type_id': type_id, 'academic_year_id': i['year'], 'school_id': i['school'],
                'department_id': i['dept'], 'details': details}
        response = self.client.post('/api/records', json=body, headers=headers or self.coord)
        self.assertEqual(response.status_code, 201, response.text)
        return response.json()['id']

    # ------------------------------------------------------------------ module 08
    def test_faculty_profile_with_specialisations_and_guide_scope(self):
        rid = self.record(8, {'name': {'first': 'Asha', 'last': 'Rao'}, 'designation': 'Senior Lecturer (Selection Grade)',
                              'employment_type': 'Permanent', 'cadre': 'Assistant Professor', 'phd': True,
                              'recognised_phd_guide': True, 'number_of_research_scholars_registered': 2})
        detail = self.client.get(f'/api/records/{rid}', headers=self.coord).json()
        self.assertEqual(detail['details']['designation'], 'Senior Lecturer (Selection Grade)')

        saved = self.client.put(f'/api/records/{rid}/specialisations', headers=self.coord,
                                json={'items': ['Machine Learning', ' machine learning ', 'Cloud', 'IoT']})
        self.assertEqual(saved.status_code, 200, saved.text)
        self.assertEqual(saved.json()['specialisations'], ['Machine Learning', 'Cloud', 'IoT'])  # trimmed, de-duplicated

        i = self.ids
        scopes = [{'school_id': i['school'], 'department_id': i['dept'], 'programme_id': i['prog'], 'domain': 'AI'},
                  {'school_id': i['school'], 'department_id': i['dept2'], 'domain': 'Data Science'}]
        saved = self.client.put(f'/api/records/{rid}/guide-scopes', headers=self.coord, json={'items': scopes})
        self.assertEqual(saved.status_code, 200, saved.text)
        related = self.client.get(f'/api/records/{rid}/related', headers=self.coord).json()
        self.assertEqual(len(related['guide_scopes']), 2)
        self.assertEqual(related['specialisations'], ['Machine Learning', 'Cloud', 'IoT'])

        # replacing the list replaces the rows
        self.client.put(f'/api/records/{rid}/specialisations', headers=self.coord, json={'items': ['Cloud']})
        self.assertEqual(self.client.get(f'/api/records/{rid}/related', headers=self.coord).json()['specialisations'], ['Cloud'])

    def test_profile_rejects_values_outside_the_notes(self):
        i = self.ids
        for details in ({'cadre': 'Associate Professor'}, {'employment_type': 'Full-time'}, {'email': 'a@b.c'}):
            body = {'type_id': 8, 'academic_year_id': i['year'], 'school_id': i['school'], 'department_id': i['dept'], 'details': details}
            self.assertEqual(self.client.post('/api/records', json=body, headers=self.coord).status_code, 422, details)

    def test_guide_scope_must_be_a_real_department_and_programme_pair(self):
        rid = self.record(8, {'phd': True})
        i = self.ids
        for scope in ({'school_id': i['school'], 'department_id': i['other_dept']},                      # dept belongs to another school
                      {'school_id': i['school'], 'department_id': i['dept2'], 'programme_id': i['prog']}):  # programme belongs to dept 1
            response = self.client.put(f'/api/records/{rid}/guide-scopes', headers=self.coord, json={'items': [scope]})
            self.assertEqual(response.status_code, 422, response.text)

    def test_profile_child_data_is_locked_after_submit(self):
        rid = self.record(8, {'phd': False})
        self.assertEqual(self.client.post(f'/api/records/{rid}/submit', headers=self.coord).status_code, 200)
        response = self.client.put(f'/api/records/{rid}/specialisations', headers=self.coord, json={'items': ['AI']})
        self.assertEqual(response.status_code, 409)

    def test_child_endpoints_respect_record_type_and_scope(self):
        profile = self.record(8, {'phd': False})
        program = self.record(9, {'program_title': 'FDP'})
        self.assertEqual(self.client.put(f'/api/records/{program}/specialisations', headers=self.coord, json={'items': []}).status_code, 404)
        self.assertEqual(self.client.put(f'/api/records/{profile}/funding', headers=self.coord, json={'items': []}).status_code, 404)
        # a coordinator from another school cannot even see the record
        self.assertEqual(self.client.get(f'/api/records/{profile}/related', headers=self.other).status_code, 404)
        self.assertEqual(self.client.put(f'/api/records/{profile}/specialisations', headers=self.other, json={'items': ['x']}).status_code, 404)
        self.assertEqual(self.client.get(f'/api/records/{profile}/related').status_code, 401)

    # ------------------------------------------------------------------ module 09
    def test_program_with_mixed_proofs_and_funding(self):
        rid = self.record(9, {'program_title': 'FDP on AI', 'type': 'Certificate Program', 'funded_by_the_organiser': False,
                              'financial_support_given': True})
        file_proof = self.client.post(f'/api/records/{rid}/proofs', headers=self.coord, json={
            'proof_type': 'Certificate', 'kind': 'file', 'filename': 'cert.pdf', 'content_type': 'application/pdf', 'content_base64': b64(PDF)})
        self.assertEqual(file_proof.status_code, 201, file_proof.text)
        self.assertEqual(file_proof.json()['size'], len(PDF))
        link_proof = self.client.post(f'/api/records/{rid}/proofs', headers=self.coord, json={
            'proof_type': 'Brochure', 'kind': 'link', 'url': 'https://example.com/brochure.pdf'})
        self.assertEqual(link_proof.status_code, 201, link_proof.text)
        png = self.client.post(f'/api/records/{rid}/proofs', headers=self.coord, json={
            'proof_type': 'Sanction Letter', 'kind': 'file', 'filename': 'sanction.png', 'content_type': 'image/png',
            'content_base64': b64(PNG)})
        self.assertEqual(png.status_code, 201, png.text)

        funding = [{'sponsoring_body': 'AICTE', 'support_type': 'Registration fee', 'amount': '1500.50'},
                   {'sponsoring_body': 'Institution', 'support_type': 'Travel', 'amount': '3200'}]
        saved = self.client.put(f'/api/records/{rid}/funding', headers=self.coord, json={'items': funding})
        self.assertEqual(saved.status_code, 200, saved.text)

        related = self.client.get(f'/api/records/{rid}/related', headers=self.coord).json()
        self.assertEqual([p['proof_type'] for p in related['proofs']], ['Certificate', 'Brochure', 'Sanction Letter'])
        self.assertEqual([p['kind'] for p in related['proofs']], ['file', 'link', 'file'])
        self.assertEqual([f['amount'] for f in related['funding']], ['1500.50', '3200.00'])

        download = self.client.get(f"/api/records/{rid}/proofs/{file_proof.json()['id']}/download", headers=self.coord)
        self.assertEqual(download.content, PDF)
        self.assertEqual(self.client.get(f"/api/records/{rid}/proofs/{link_proof.json()['id']}/download", headers=self.coord).status_code, 404)

        gone = self.client.delete(f"/api/records/{rid}/proofs/{link_proof.json()['id']}", headers=self.coord)
        self.assertEqual(gone.status_code, 204)
        self.assertEqual(len(self.client.get(f'/api/records/{rid}/related', headers=self.coord).json()['proofs']), 2)

    def test_bad_proofs_are_rejected(self):
        rid = self.record(9, {'program_title': 'Bad proofs'})
        url = f'/api/records/{rid}/proofs'
        bad = [
            {'proof_type': 'Certificate', 'kind': 'link', 'url': 'javascript:alert(1)'},
            {'proof_type': 'Certificate', 'kind': 'link', 'url': 'https://u:p@example.com/x'},
            {'proof_type': 'Certificate', 'kind': 'link'},
            {'proof_type': 'Orientation', 'kind': 'link', 'url': 'https://example.com'},
            {'proof_type': 'Certificate', 'kind': 'file', 'filename': 'x.pdf', 'content_type': 'application/pdf', 'content_base64': b64(b'not a pdf')},
            {'proof_type': 'Certificate', 'kind': 'file', 'filename': 'x.exe', 'content_type': 'application/x-msdownload', 'content_base64': b64(b'MZ....')},
            {'proof_type': 'Certificate', 'kind': 'file', 'filename': '../x.pdf', 'content_type': 'application/pdf', 'content_base64': b64(PDF)},
            {'proof_type': 'Certificate', 'kind': 'file', 'filename': 'x.pdf', 'content_type': 'application/pdf', 'content_base64': b64(PDF), 'url': 'https://example.com'},
        ]
        for body in bad:
            self.assertEqual(self.client.post(url, json=body, headers=self.coord).status_code, 422, body)

    def test_proof_limit(self):
        rid = self.record(9, {'program_title': 'Many proofs'})
        for n in range(10):
            ok = self.client.post(f'/api/records/{rid}/proofs', headers=self.coord,
                                  json={'proof_type': 'Other', 'kind': 'link', 'url': f'https://example.com/{n}'})
            self.assertEqual(ok.status_code, 201)
        over = self.client.post(f'/api/records/{rid}/proofs', headers=self.coord,
                                json={'proof_type': 'Other', 'kind': 'link', 'url': 'https://example.com/11'})
        self.assertEqual(over.status_code, 422)

    def test_funding_validation(self):
        rid = self.record(9, {'program_title': 'Funding'})
        url = f'/api/records/{rid}/funding'
        for item in ({'sponsoring_body': 'Nobody', 'support_type': 'Travel', 'amount': '1'},
                     {'sponsoring_body': 'AICTE', 'support_type': 'Lunch', 'amount': '1'},
                     {'sponsoring_body': 'AICTE', 'support_type': 'Travel', 'amount': '-5'},
                     {'sponsoring_body': 'AICTE', 'support_type': 'Travel', 'amount': '1.234'}):
            self.assertEqual(self.client.put(url, json={'items': [item]}, headers=self.coord).status_code, 422, item)

    def test_orientation_is_no_longer_a_program_type(self):
        i = self.ids
        body = {'type_id': 9, 'academic_year_id': i['year'], 'school_id': i['school'], 'department_id': i['dept'],
                'details': {'type': 'Orientation'}}
        self.assertEqual(self.client.post('/api/records', json=body, headers=self.coord).status_code, 422)

    def test_list_shows_titles_within_scope(self):
        mine = self.record(9, {'program_title': 'Listed FDP', 'faculty_name': 'Dr. Lister', 'type': 'FDP'})
        listing = self.client.get('/api/faculty/9/list', headers=self.coord)
        self.assertEqual(listing.status_code, 200, listing.text)
        row = next(item for item in listing.json()['items'] if item['id'] == mine)
        self.assertEqual(row['summary'], {'faculty_name': 'Dr. Lister', 'program_title': 'Listed FDP', 'type': 'FDP', 'start_date': None})
        self.assertEqual(row['status'], 'Draft')
        self.assertIn('submit', row['actions'])
        self.assertTrue(all(item['id'] != mine for item in self.client.get('/api/faculty/9/list', headers=self.other).json()['items']))
        self.assertEqual(self.client.get('/api/faculty/3/list', headers=self.coord).status_code, 422)  # only modules 8 and 9
        self.assertEqual(self.client.get('/api/faculty/9/list').status_code, 401)

    def test_restricted_values_stay_hidden_from_the_list_and_detail(self):
        rid = self.record(8, {'phd': False})
        summary = self.client.get('/api/faculty/8/list', headers=self.coord).json()['items'][0]['summary']
        self.assertIn('employee_id', summary)  # shown in the table (marked *)
        for hidden in ('date_of_birth', 'email', 'phone'):
            self.assertNotIn(hidden, summary)
        body = {'type_id': 8, 'academic_year_id': self.ids['year'], 'school_id': self.ids['school'],
                'department_id': self.ids['dept'], 'details': {'date_of_birth': '1980-01-01'}}
        self.assertEqual(self.client.post('/api/records', json=body, headers=self.coord).status_code, 403)  # role may not edit restricted fields
        detail = self.client.get(f'/api/records/{rid}', headers=self.coord).json()
        self.assertNotIn('date_of_birth', detail['details'])
        self.assertFalse(detail['can_see_restricted'])

    def test_child_changes_are_audited_and_deleted_with_the_record(self):
        rid = self.record(9, {'program_title': 'Audited'})
        self.client.put(f'/api/records/{rid}/funding', headers=self.coord,
                        json={'items': [{'sponsoring_body': 'AICTE', 'support_type': 'Travel', 'amount': '10'}]})
        self.client.post(f'/api/records/{rid}/proofs', headers=self.coord,
                         json={'proof_type': 'Other', 'kind': 'link', 'url': 'https://example.com/a'})

        async def check():
            conn = await self.connect()
            try:
                return await conn.fetch("SELECT field_changed FROM audit_log WHERE record_reference=$1 AND action='Edited' AND field_changed IS NOT NULL", __import__('uuid').UUID(rid))
            finally:
                await conn.close()
        fields = {r['field_changed'] for r in asyncio.run(check())}
        self.assertTrue({'funding', 'proof_added'} <= fields, fields)

        deleted = self.client.request('DELETE', f'/api/records/{rid}', headers=self.coord, json={'reason': 'test cleanup'})
        self.assertEqual(deleted.status_code, 204, deleted.text)

        async def leftovers():
            conn = await self.connect()
            try:
                u = __import__('uuid').UUID(rid)
                return (await conn.fetchval('SELECT count(*) FROM faculty_program_funding WHERE record_id=$1', u),
                        await conn.fetchval('SELECT count(*) FROM faculty_program_proofs WHERE record_id=$1', u))
            finally:
                await conn.close()
        self.assertEqual(asyncio.run(leftovers()), (0, 0))


if __name__ == '__main__':
    unittest.main()
