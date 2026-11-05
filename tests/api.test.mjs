// Copyright (c) 2026 Janat Yasser. All rights reserved.
//
// End-to-end tests for the PHP API. Needs a fresh database with one admin:
//
//   mysql -u root -p < database/schema.sql
//   ADMIN_NAME=Admin ADMIN_EMAIL=admin@test.dev ADMIN_PASSWORD=adminpass123 php database/setup.php
//   php -S localhost:8000          # from the project folder
//   node tests/api.test.mjs http://localhost:8000 admin@test.dev adminpass123
//
// Node 18+ (uses the built-in fetch and test runner).

import { test } from 'node:test';
import assert from 'node:assert/strict';

const [BASE = 'http://localhost:8000', ADMIN_EMAIL = 'admin@test.dev', ADMIN_PASS = 'adminpass123'] = process.argv.slice(2);

/** A tiny client that keeps its own session cookie, like one browser. */
function client() {
  let cookie = '';
  return async function call(path, body) {
    const res = await fetch(`${BASE}/api/${path}`, {
      method: body === undefined ? 'GET' : 'POST',
      headers: { 'Content-Type': 'application/json', ...(cookie && { Cookie: cookie }) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const set = res.headers.get('set-cookie');
    if (set) cookie = set.split(';')[0];
    const text = await res.text();
    let json;
    try { json = JSON.parse(text); } catch { json = { raw: text }; }
    return { status: res.status, ...json };
  };
}

async function signIn(email, password) {
  const c = client();
  const r = await c('auth.php?action=login', { email, password });
  assert.equal(r.status, 200, `sign in as ${email}: ${r.error}`);
  return c;
}

/** New accounts must change their one-time password before anything else works. */
async function firstSignIn(email, temp, newPassword) {
  const c = await signIn(email, temp);
  const blocked = await c('classes.php?action=list');
  assert.equal(blocked.status, 403, 'a pending password blocks the API');
  const changed = await c('auth.php?action=change_password', { current_password: temp, new_password: newPassword });
  assert.equal(changed.status, 200, changed.error);
  return c;
}

const today = new Date().toISOString().slice(0, 10);
const daysAgo = (n) => new Date(Date.now() - n * 864e5).toISOString().slice(0, 10);
const tag = Date.now().toString(36);

test('Attendly API', async (t) => {
  const admin = await signIn(ADMIN_EMAIL, ADMIN_PASS);

  await t.test('wrong password and anonymous calls are refused', async () => {
    const r = await client()('auth.php?action=login', { email: ADMIN_EMAIL, password: 'nope-nope-nope' });
    assert.equal(r.status, 401);
    assert.equal((await client()('classes.php?action=list')).status, 401);
  });

  // Two teachers, three students
  const make = async (body) => {
    const r = await admin('auth.php?action=register', body);
    assert.equal(r.status, 200, r.error);
    assert.ok(r.data.temporary_password.length >= 12, 'one-time password is generated');
    return r.data;
  };
  const tA = await make({ role: 'teacher', name: 'Teacher A', email: `ta-${tag}@test.dev`, department: 'CS' });
  const tB = await make({ role: 'teacher', name: 'Teacher B', email: `tb-${tag}@test.dev` });
  const s1 = await make({ role: 'student', name: "Seán O'Brien", email: `s1-${tag}@test.dev`, student_number: `N1-${tag}` });
  const s2 = await make({ role: 'student', name: 'Student Two', email: `s2-${tag}@test.dev`, student_number: `N2-${tag}` });
  const s3 = await make({ role: 'student', name: 'Student Three', email: `s3-${tag}@test.dev`, student_number: `N3-${tag}` });

  await t.test('duplicate email or student number is refused', async () => {
    const r = await admin('auth.php?action=register', { role: 'student', name: 'X', email: `s1-${tag}@test.dev`, student_number: 'other' });
    assert.equal(r.status, 400);
  });

  const teacherA = await firstSignIn(tA.email, tA.temporary_password, 'teacher-a-password');
  const teacherB = await firstSignIn(tB.email, tB.temporary_password, 'teacher-b-password');
  const student1 = await firstSignIn(s1.email, s1.temporary_password, 'student-1-password');

  await t.test('names are stored as typed, not HTML-encoded', async () => {
    const r = await admin(`students.php?action=get&id=${s1.id}`);
    assert.equal(r.data.name, "Seán O'Brien");
  });

  const cls = await teacherA('classes.php?action=create', { name: 'Machine Learning', schedule: 'Mon 10:00', absence_limit: 25 });
  assert.equal(cls.status, 200, cls.error);
  const classId = cls.data.id;

  await t.test('teachers only manage their own classes', async () => {
    for (const s of [s1, s2, s3]) {
      assert.equal((await teacherA('classes.php?action=enroll', { class_id: classId, student_id: s.id })).status, 200);
    }
    assert.equal((await teacherB('classes.php?action=enroll', { class_id: classId, student_id: s1.id })).status, 403);
    assert.equal((await teacherB('attendance.php?action=mark', { class_id: classId, student_id: s1.id, status: 'present' })).status, 403);
    assert.equal((await teacherB(`attendance.php?action=get_class_attendance&class_id=${classId}`)).status, 403);
    assert.equal((await teacherB(`classes.php?action=get&id=${classId}`)).status, 403);
    assert.equal((await teacherB('classes.php?action=list')).data.length, 0);
  });

  await t.test('students can not take attendance or see other students', async () => {
    assert.equal((await student1('attendance.php?action=mark', { class_id: classId, student_id: s1.id, status: 'present' })).status, 403);
    assert.equal((await student1(`students.php?action=get&id=${s2.id}`)).status, 403);
    assert.equal((await student1(`attendance.php?action=get_student_attendance&student_id=${s2.id}`)).status, 403);
    const own = await student1(`classes.php?action=get&id=${classId}`);
    assert.equal(own.status, 200);
    assert.equal(own.data.students, undefined, 'students do not get the class roster');
  });

  await t.test('one absence on day one does not drop or flag a student', async () => {
    const r = await teacherA('attendance.php?action=save_session', {
      class_id: classId, date: daysAgo(3),
      marks: [{ student_id: s1.id, status: 'absent' }, { student_id: s2.id, status: 'present' }, { student_id: s3.id, status: 'present' }],
    });
    assert.equal(r.status, 200, r.error);
    const c = await teacherA(`classes.php?action=get&id=${classId}`);
    const one = c.data.students.find((s) => s.id === s1.id);
    assert.equal(one.enrollment_status, 'active');
    assert.notEqual(one.standing.standing, 'over_limit');
  });

  await t.test('after enough sessions a student over the limit is flagged, not dropped', async () => {
    for (const [d, st] of [[daysAgo(2), 'absent'], [daysAgo(1), 'present'], [today, 'absent']]) {
      const r = await teacherA('attendance.php?action=save_session', {
        class_id: classId, date: d,
        marks: [{ student_id: s1.id, status: st }, { student_id: s2.id, status: 'present' }, { student_id: s3.id, status: 'excused' }],
      });
      assert.equal(r.status, 200, r.error);
    }
    const c = await teacherA(`classes.php?action=get&id=${classId}`);
    const one = c.data.students.find((s) => s.id === s1.id);
    assert.equal(c.data.session_count, 4);
    assert.equal(one.standing.absence_rate, 75);
    assert.equal(one.standing.standing, 'over_limit');
    assert.equal(one.enrollment_status, 'active');
    const three = c.data.students.find((s) => s.id === s3.id);
    assert.equal(three.standing.absence_rate, 0, 'excused sessions do not count as absences');

    const ov = await admin('attendance.php?action=overview');
    assert.ok(ov.data.at_risk.some((r) => r.student_id === s1.id && r.class_id === classId));
  });

  await t.test('save_session rejects students who are not enrolled and future dates', async () => {
    const other = await make({ role: 'student', name: 'Outsider', email: `o-${tag}@test.dev`, student_number: `NO-${tag}` });
    let r = await teacherA('attendance.php?action=save_session', { class_id: classId, date: today, marks: [{ student_id: other.id, status: 'present' }] });
    assert.equal(r.status, 400);
    r = await teacherA('attendance.php?action=save_session', { class_id: classId, date: '2999-01-01', marks: [{ student_id: s1.id, status: 'present' }] });
    assert.equal(r.status, 400);
  });

  await t.test('a student sees their own record and standing', async () => {
    const r = await student1('students.php?action=get');
    assert.equal(r.status, 200);
    assert.equal(r.data.classes[0].standing.absent, 3);
    const a = await student1('attendance.php?action=get_student_attendance');
    assert.equal(a.data.length, 4);
  });

  await t.test('excusing and cancelling a session', async () => {
    const recs = await teacherA(`attendance.php?action=get_class_attendance&class_id=${classId}&date=${today}`);
    const rec = recs.data.find((r) => r.student_id === s1.id);
    assert.equal((await teacherB('attendance.php?action=excuse', { attendance_id: rec.id })).status, 403);
    assert.equal((await teacherA('attendance.php?action=excuse', { attendance_id: rec.id, notes: 'Doctor note' })).status, 200);
    const cancel = await teacherA('attendance.php?action=cancel_session', { class_id: classId, date: daysAgo(2) });
    assert.equal(cancel.data.excused, 1);
    const c = await teacherA(`classes.php?action=get&id=${classId}`);
    assert.equal(c.data.students.find((s) => s.id === s1.id).standing.absent, 1);
  });

  await t.test('admin can reset a password; the old one stops working', async () => {
    const r = await admin('auth.php?action=reset_password', { user_id: s2.user_id });
    assert.equal(r.status, 200);
    const again = await client()('auth.php?action=login', { email: s2.email, password: s2.temporary_password });
    assert.equal(again.status, 401);
    await signIn(s2.email, r.data.temporary_password);
  });

  await t.test('only admins delete; deleting a student removes their attendance', async () => {
    assert.equal((await teacherA('students.php?action=delete', { id: s3.id })).status, 403);
    assert.equal((await admin('students.php?action=delete', { id: s3.id })).status, 200);
    const recs = await teacherA(`attendance.php?action=get_class_attendance&class_id=${classId}`);
    assert.ok(!recs.data.some((r) => r.student_id === s3.id));
  });

  await t.test('sign out ends the session', async () => {
    assert.equal((await teacherA('auth.php?action=logout', {})).status, 200);
    assert.equal((await teacherA('classes.php?action=list')).status, 401);
  });
});
