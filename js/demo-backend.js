// Copyright (c) 2026 Janat Yasser. All rights reserved.
// Demo backend: the same endpoints and rules as the PHP API in api/, running
// in the browser on sample data. Used when the app isn't served by PHP
// (for example on GitHub Pages). Nothing leaves the browser.
//
// Passwords are stored as PBKDF2-SHA256 hashes, never as plain text.

const DemoBackend = (() => {
    const DATA_KEY = 'attendly-demo-v1';
    const SESSION_KEY = 'attendly-demo-session';
    const STATUSES = ['present', 'absent', 'excused'];

    const DEMO_ACCOUNTS = [
        { role: 'admin', email: 'admin@attendly.demo', password: 'demo-admin' },
        { role: 'teacher', email: 'layla.haddad@attendly.demo', password: 'demo-teacher' },
        { role: 'student', email: 'mariam.adel@attendly.demo', password: 'demo-student' },
    ];

    // ------------------------------------------------------------ storage (falls back to memory)

    const memory = {};
    const store = {
        get(k) { try { return localStorage.getItem(k); } catch { return memory[k] ?? null; } },
        set(k, v) { try { localStorage.setItem(k, v); } catch { memory[k] = v; } },
        del(k) { try { localStorage.removeItem(k); } catch { delete memory[k]; } },
    };

    let db = null;

    function save() { store.set(DATA_KEY, JSON.stringify(db)); }

    async function load() {
        if (db) return db;
        try { db = JSON.parse(store.get(DATA_KEY)); } catch { db = null; }
        if (!db || db.version !== 1) {
            db = await seed();
            save();
        }
        return db;
    }

    // ------------------------------------------------------------ passwords

    const enc = new TextEncoder();
    const b64 = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf)));
    const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

    async function pbkdf2(password, salt, iterations) {
        const key = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']);
        return crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations }, key, 256);
    }

    async function hashPassword(password) {
        const salt = crypto.getRandomValues(new Uint8Array(16));
        const iterations = 60000;
        return `pbkdf2$${iterations}$${b64(salt)}$${b64(await pbkdf2(password, salt, iterations))}`;
    }

    async function verifyPassword(password, stored) {
        if (!stored) return false;
        const [, iter, salt, hash] = stored.split('$');
        const got = b64(await pbkdf2(password, unb64(salt), Number(iter)));
        return got === hash;
    }

    function generatePassword(length = 12) {
        const alphabet = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
        const bytes = crypto.getRandomValues(new Uint32Array(length));
        return Array.from(bytes, (b) => alphabet[b % alphabet.length]).join('');
    }

    // ------------------------------------------------------------ helpers mirroring config.php

    class ApiError extends Error {
        constructor(message, status = 400) { super(message); this.status = status; }
    }
    const fail = (message, status = 400) => { throw new ApiError(message, status); };

    const now = () => new Date().toISOString().slice(0, 19).replace('T', ' ');
    const today = () => Fmt.today();
    const isDate = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !isNaN(new Date(s + 'T00:00:00'));
    const intParam = (v) => { const n = Number(v); return Number.isInteger(n) && n > 0 ? n : null; };
    const clean = (v, max = 255) => (typeof v === 'string' || typeof v === 'number' ? String(v) : '').trim().replace(/[\x00-\x1F\x7F]/g, '').slice(0, max);
    const isEmail = (s) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s);
    const nextId = (table) => (db.seq[table] = (db.seq[table] || 0) + 1);

    const userById = (id) => db.users.find((u) => u.id === id);
    const teacherOf = (user) => db.teachers.find((t) => t.user_id === user.id);
    const studentOf = (user) => db.students.find((s) => s.user_id === user.id);
    const classById = (id) => db.classes.find((c) => c.id === id);
    const teacherById = (id) => db.teachers.find((t) => t.id === id);
    const studentById = (id) => db.students.find((s) => s.id === id);
    const activeEnrollment = (classId, studentId) => db.enrollments.find((e) => e.class_id === classId && e.student_id === studentId && e.status === 'active');

    function sessionsOf(classId) {
        return new Set(db.attendance.filter((a) => a.class_id === classId).map((a) => a.date)).size;
    }

    function standingFrom(present, absent, excused, classSessions, absenceLimit) {
        const counted = present + absent;
        const rate = counted ? Math.round((absent / counted) * 1000) / 10 : 0;
        const enough = classSessions >= CONFIG.MIN_SESSIONS_FOR_LIMIT;
        let standing = 'ok';
        if (enough && rate >= absenceLimit) standing = 'over_limit';
        else if (counted && rate >= absenceLimit * 0.8) standing = 'at_risk';
        return { present, absent, excused, absence_rate: rate, absence_limit: absenceLimit, class_sessions: classSessions, standing };
    }

    function standing(classId, studentId) {
        const recs = db.attendance.filter((a) => a.class_id === classId && a.student_id === studentId);
        const count = (s) => recs.filter((a) => a.status === s).length;
        return standingFrom(count('present'), count('absent'), count('excused'), sessionsOf(classId), classById(classId).absence_limit);
    }

    // ------------------------------------------------------------ session

    function currentUser() {
        const raw = store.get(SESSION_KEY);
        if (!raw) return null;
        const s = JSON.parse(raw);
        if (Date.now() - s.last > 3600 * 1000) { store.del(SESSION_KEY); return null; }
        s.last = Date.now();
        store.set(SESSION_KEY, JSON.stringify(s));
        return userById(s.user_id) || null;
    }

    function requireAuth(roles = [], allowPending = false) {
        const u = currentUser();
        if (!u) fail('Please sign in', 401);
        if (u.must_change_password && !allowPending) fail('Please choose a new password first', 403);
        if (roles.length && !roles.includes(u.role)) fail('You do not have permission to do that', 403);
        return u;
    }

    function requireClassAccess(user, classId) {
        const id = intParam(classId);
        if (!id) fail('Class ID is required');
        const c = classById(id);
        if (!c) fail('Class not found', 404);
        if (user.role === 'admin') return c;
        if (user.role === 'teacher' && c.teacher_id === teacherOf(user)?.id) return c;
        fail('You do not teach this class', 403);
    }

    function profile(u) {
        const p = { id: u.id, email: u.email, role: u.role, name: u.name, must_change_password: !!u.must_change_password };
        if (u.role === 'student') p.student_id = studentOf(u)?.id;
        if (u.role === 'teacher') p.teacher_id = teacherOf(u)?.id;
        return p;
    }

    // ------------------------------------------------------------ endpoints

    const routes = {
        'auth.php': {
            async login(q, b) {
                const email = clean(b.email).toLowerCase();
                if (!email || !b.password) fail('Email and password are required');
                const u = db.users.find((x) => x.email === email);
                if (!u || !(await verifyPassword(String(b.password), u.password))) fail('Invalid email or password', 401);
                store.set(SESSION_KEY, JSON.stringify({ user_id: u.id, last: Date.now() }));
                return ok(profile(u), 'Signed in');
            },
            logout() { store.del(SESSION_KEY); return ok(null, 'Signed out'); },
            check() {
                const u = currentUser();
                return u ? { success: true, authenticated: true, user: profile(u) } : { success: true, authenticated: false };
            },
            async register(q, b) {
                requireAuth(['admin']);
                const email = clean(b.email).toLowerCase(), role = clean(b.role), name = clean(b.name, 120), phone = clean(b.phone, 40);
                if (!name || !email || !role) fail('Name, email and role are required');
                if (!isEmail(email)) fail('That email address is not valid');
                if (!['admin', 'teacher', 'student'].includes(role)) fail('Invalid role');
                const number = clean(b.student_number, 40);
                if (role === 'student' && !number) fail('Student number is required');
                if (db.users.some((u) => u.email === email)) fail('An account with that email already exists');
                if (role === 'student' && db.students.some((s) => s.student_id === number)) fail('That student number is already in use');

                const temp = generatePassword();
                const user = { id: nextId('users'), email, role, name, password: await hashPassword(temp), must_change_password: true, created_at: now() };
                db.users.push(user);
                let recordId = null;
                if (role === 'student') {
                    recordId = nextId('students');
                    db.students.push({ id: recordId, user_id: user.id, student_id: number, name, email, phone, created_at: now() });
                } else if (role === 'teacher') {
                    recordId = nextId('teachers');
                    db.teachers.push({ id: recordId, user_id: user.id, name, email, department: clean(b.department, 120), phone, created_at: now() });
                }
                save();
                return ok({ user_id: user.id, id: recordId, email, role, temporary_password: temp }, 'Account created');
            },
            async reset_password(q, b) {
                const admin = requireAuth(['admin']);
                const id = intParam(b.user_id);
                if (!id) fail('User ID is required');
                if (id === admin.id) fail('Use "Change password" for your own account');
                const u = userById(id);
                if (!u) fail('User not found', 404);
                const temp = generatePassword();
                u.password = await hashPassword(temp);
                u.must_change_password = true;
                save();
                return ok({ temporary_password: temp }, 'Password reset');
            },
            async change_password(q, b) {
                const u = requireAuth([], true);
                if (!(await verifyPassword(String(b.current_password || ''), u.password))) fail('Your current password is not right');
                const next = String(b.new_password || '');
                if (next.length < CONFIG.MIN_PASSWORD_LENGTH) fail(`Use at least ${CONFIG.MIN_PASSWORD_LENGTH} characters`);
                if (next === b.current_password) fail("Choose a password you haven't used here before");
                u.password = await hashPassword(next);
                u.must_change_password = false;
                save();
                return ok(profile(u), 'Password changed');
            },
        },

        'teachers.php': {
            list() {
                requireAuth(['admin']);
                return ok(db.teachers.map((t) => ({ ...t, class_count: db.classes.filter((c) => c.teacher_id === t.id).length }))
                    .sort(byName));
            },
            delete(q, b) {
                requireAuth(['admin']);
                const t = teacherById(intParam(b.id));
                if (!t) fail('Teacher not found', 404);
                if (db.classes.some((c) => c.teacher_id === t.id)) fail("Move or delete this teacher's classes first");
                db.teachers = db.teachers.filter((x) => x.id !== t.id);
                db.users = db.users.filter((u) => u.id !== t.user_id);
                save();
                return ok(null, 'Teacher deleted');
            },
        },

        'students.php': {
            list() {
                const u = requireAuth(['admin', 'teacher']);
                let list = db.students;
                if (u.role === 'teacher') {
                    const mine = new Set(db.classes.filter((c) => c.teacher_id === teacherOf(u)?.id).map((c) => c.id));
                    const ids = new Set(db.enrollments.filter((e) => e.status === 'active' && mine.has(e.class_id)).map((e) => e.student_id));
                    list = list.filter((s) => ids.has(s.id));
                }
                return ok(list.map(studentRow).sort(byName));
            },
            get(q) {
                const u = requireAuth();
                let id = intParam(q.get('id'));
                if (u.role === 'student') {
                    const own = studentOf(u).id;
                    if (id && id !== own) fail('You can only see your own record', 403);
                    id = own;
                }
                if (!id) fail('Student ID is required');
                if (u.role === 'teacher') {
                    const mine = new Set(db.classes.filter((c) => c.teacher_id === teacherOf(u)?.id).map((c) => c.id));
                    if (!db.enrollments.some((e) => e.student_id === id && mine.has(e.class_id))) fail('This student is not in any of your classes', 403);
                }
                const s = studentById(id);
                if (!s) fail('Student not found', 404);
                const onlyTeacher = u.role === 'teacher' ? teacherOf(u)?.id : null;
                const classes = db.enrollments.filter((e) => e.student_id === id && (!onlyTeacher || classById(e.class_id).teacher_id === onlyTeacher)).map((e) => {
                    const c = classById(e.class_id);
                    return {
                        class_id: c.id, class_name: c.name, class_code: c.code, schedule: c.schedule,
                        teacher_name: teacherById(c.teacher_id).name, enrollment_status: e.status, drop_reason: e.drop_reason,
                        standing: standing(c.id, id),
                    };
                }).sort((a, b) => a.class_name.localeCompare(b.class_name));
                return ok({ ...studentRow(s), classes });
            },
            update(q, b) {
                requireAuth(['admin']);
                const s = studentById(intParam(b.id));
                if (!s) fail('Student not found', 404);
                const u = userById(s.user_id);
                if (b.name !== undefined) { const n = clean(b.name, 120); if (!n) fail('Name cannot be empty'); s.name = u.name = n; }
                if (b.email !== undefined) {
                    const e = clean(b.email).toLowerCase();
                    if (!isEmail(e)) fail('That email address is not valid');
                    if (db.users.some((x) => x.email === e && x.id !== u.id)) fail('An account with that email already exists');
                    s.email = u.email = e;
                }
                if (b.phone !== undefined) s.phone = clean(b.phone, 40);
                save();
                return ok({ id: s.id }, 'Student updated');
            },
            delete(q, b) {
                requireAuth(['admin']);
                const s = studentById(intParam(b.id));
                if (!s) fail('Student not found', 404);
                db.students = db.students.filter((x) => x.id !== s.id);
                db.users = db.users.filter((x) => x.id !== s.user_id);
                db.enrollments = db.enrollments.filter((x) => x.student_id !== s.id);
                db.attendance = db.attendance.filter((x) => x.student_id !== s.id);
                save();
                return ok(null, 'Student deleted');
            },
            async import_csv(q, b) {
                requireAuth(['admin']);
                const rows = parseCsv(String(b.csv || '')).slice(1);
                const created = [], errors = [];
                let line = 1;
                for (const row of rows) {
                    line++;
                    const [number, name, email, phone] = [clean(row[0], 40), clean(row[1], 120), clean(row[2]).toLowerCase(), clean(row[3], 40)];
                    if (!number && !name && !email) continue;
                    if (!number || !name || !isEmail(email)) { errors.push(`Line ${line}: needs a student number, name and valid email`); continue; }
                    if (db.students.some((s) => s.student_id === number) || db.users.some((u) => u.email === email)) { errors.push(`Line ${line}: ${number} or ${email} already exists`); continue; }
                    const temp = generatePassword();
                    const user = { id: nextId('users'), email, role: 'student', name, password: await hashPassword(temp), must_change_password: true, created_at: now() };
                    db.users.push(user);
                    db.students.push({ id: nextId('students'), user_id: user.id, student_id: number, name, email, phone, created_at: now() });
                    created.push({ student_number: number, name, email, temporary_password: temp });
                }
                save();
                return ok({ created, errors }, `${created.length} students imported`);
            },
            export_csv() {
                requireAuth(['admin']);
                const rows = [...db.students].sort(byName).map((s) => [s.student_id, s.name, s.email, s.phone, s.created_at]);
                return { success: true, file: { name: `students_${today()}.csv`, csv: toCsv([['Student number', 'Name', 'Email', 'Phone', 'Created'], ...rows]) } };
            },
        },

        'classes.php': {
            list() {
                const u = requireAuth();
                let list = db.classes;
                if (u.role === 'teacher') list = list.filter((c) => c.teacher_id === teacherOf(u)?.id);
                if (u.role === 'student') {
                    const sid = studentOf(u)?.id;
                    list = list.filter((c) => activeEnrollment(c.id, sid));
                }
                return ok(list.map(classRow).sort(byName));
            },
            get(q) {
                const u = requireAuth();
                const id = intParam(q.get('id'));
                if (!id) fail('Class ID is required');
                if (u.role === 'student') {
                    if (!activeEnrollment(id, studentOf(u)?.id)) fail('You are not enrolled in this class', 403);
                    return ok(classRow(classById(id)));
                }
                const c = requireClassAccess(u, id);
                const students = db.enrollments.filter((e) => e.class_id === c.id).map((e) => {
                    const s = studentById(e.student_id);
                    return {
                        id: s.id, student_number: s.student_id, name: s.name, email: s.email, user_id: s.user_id,
                        enrollment_status: e.status, enrollment_date: e.enrollment_date, drop_reason: e.drop_reason, dropped_at: e.dropped_at,
                        standing: standing(c.id, s.id),
                    };
                }).sort((a, b) => (a.enrollment_status === 'dropped') - (b.enrollment_status === 'dropped') || a.name.localeCompare(b.name));
                return ok({ ...classRow(c), teacher_email: teacherById(c.teacher_id).email, students });
            },
            create(q, b) {
                const u = requireAuth(['teacher', 'admin']);
                const f = classFields(b, false);
                const teacherId = u.role === 'teacher' ? teacherOf(u)?.id : intParam(b.teacher_id);
                if (!teacherId) fail('Choose a teacher for this class');
                if (!teacherById(teacherId)) fail('That teacher does not exist');
                let code = clean(b.code, 40).toUpperCase();
                if (!code) code = (f.name.replace(/[^A-Za-z]/g, '').toUpperCase() || 'CLS').slice(0, 4) + '-' + generatePassword(4).toUpperCase();
                if (db.classes.some((c) => c.code === code)) fail('That class code is already in use');
                const c = { id: nextId('classes'), teacher_id: teacherId, code, schedule: '', start_date: null, end_date: null, absence_limit: 25, status: 'active', created_at: now(), ...f };
                db.classes.push(c);
                save();
                return ok({ id: c.id, name: c.name, code }, 'Class created');
            },
            update(q, b) {
                const u = requireAuth(['teacher', 'admin']);
                const c = requireClassAccess(u, b.id);
                const f = classFields(b, true);
                if (!Object.keys(f).length) fail('Nothing to update');
                Object.assign(c, f);
                save();
                return ok({ id: c.id }, 'Class updated');
            },
            delete(q, b) {
                requireAuth(['admin']);
                const c = classById(intParam(b.id));
                if (!c) fail('Class not found', 404);
                db.classes = db.classes.filter((x) => x.id !== c.id);
                db.enrollments = db.enrollments.filter((x) => x.class_id !== c.id);
                db.attendance = db.attendance.filter((x) => x.class_id !== c.id);
                save();
                return ok(null, 'Class deleted');
            },
            enroll(q, b) {
                const u = requireAuth(['teacher', 'admin']);
                const c = requireClassAccess(u, b.class_id);
                const sid = intParam(b.student_id);
                if (!sid) fail('Student ID is required');
                if (!studentById(sid)) fail('Student not found', 404);
                const e = db.enrollments.find((x) => x.class_id === c.id && x.student_id === sid);
                if (e && e.status === 'active') fail('Student is already enrolled');
                if (e) Object.assign(e, { status: 'active', enrollment_date: now(), drop_reason: null, dropped_at: null });
                else db.enrollments.push({ id: nextId('enrollments'), class_id: c.id, student_id: sid, status: 'active', enrollment_date: now(), drop_reason: null, dropped_at: null });
                save();
                return ok({ class_id: c.id, student_id: sid }, e ? 'Student re-enrolled' : 'Student enrolled');
            },
            unenroll(q, b) {
                const u = requireAuth(['teacher', 'admin']);
                const c = requireClassAccess(u, b.class_id);
                const e = activeEnrollment(c.id, intParam(b.student_id));
                if (!e) fail('Student is not enrolled in this class', 404);
                Object.assign(e, { status: 'dropped', drop_reason: clean(b.reason) || `Removed by ${u.name}`, dropped_at: now() });
                save();
                return ok(null, 'Student removed from class');
            },
        },

        'attendance.php': {
            save_session(q, b) {
                const u = requireAuth(['teacher', 'admin']);
                const c = requireClassAccess(u, b.class_id);
                const date = readDate(b.date);
                if (!Array.isArray(b.marks) || !b.marks.length) fail('No attendance to save');
                const clean_ = b.marks.map((m) => {
                    const sid = intParam(m.student_id);
                    if (!sid || !activeEnrollment(c.id, sid)) fail('Every student must be enrolled in this class');
                    if (!STATUSES.includes(m.status)) fail('Status must be present, absent or excused');
                    return [sid, m.status, clean(m.notes) || null];
                });
                clean_.forEach(([sid, st, notes]) => upsert(c.id, sid, date, st, u.id, notes));
                save();
                return ok({ class_id: c.id, date, saved: clean_.length }, 'Attendance saved');
            },
            mark(q, b) {
                const u = requireAuth(['teacher', 'admin']);
                const c = requireClassAccess(u, b.class_id);
                const sid = intParam(b.student_id);
                const date = readDate(b.date);
                if (!sid || !activeEnrollment(c.id, sid)) fail('That student is not enrolled in this class');
                if (!STATUSES.includes(b.status)) fail('Status must be present, absent or excused');
                upsert(c.id, sid, date, b.status, u.id, clean(b.notes) || null);
                save();
                return ok({ class_id: c.id, student_id: sid, date, status: b.status, standing: standing(c.id, sid) }, 'Attendance saved');
            },
            get_class_attendance(q) {
                const u = requireAuth(['teacher', 'admin']);
                const c = requireClassAccess(u, q.get('class_id'));
                let recs = db.attendance.filter((a) => a.class_id === c.id);
                for (const [k, test] of [['start_date', (a, v) => a.date >= v], ['end_date', (a, v) => a.date <= v], ['date', (a, v) => a.date === v]]) {
                    const v = q.get(k);
                    if (!v) continue;
                    if (!isDate(v)) fail(`${k} must be a date`);
                    recs = recs.filter((a) => test(a, v));
                }
                return ok(recs.map((a) => {
                    const s = studentById(a.student_id);
                    return { id: a.id, date: a.date, status: a.status, notes: a.notes, student_id: s.id, student_number: s.student_id, student_name: s.name, marked_by_name: userById(a.marked_by)?.name || null };
                }).sort((x, y) => y.date.localeCompare(x.date) || x.student_name.localeCompare(y.student_name)));
            },
            get_student_attendance(q) {
                const u = requireAuth();
                let sid = intParam(q.get('student_id'));
                if (u.role === 'student') {
                    const own = studentOf(u).id;
                    if (sid && sid !== own) fail('You can only see your own attendance', 403);
                    sid = own;
                }
                if (!sid) fail('Student ID is required');
                let recs = db.attendance.filter((a) => a.student_id === sid);
                if (u.role === 'teacher') recs = recs.filter((a) => classById(a.class_id).teacher_id === teacherOf(u)?.id);
                const cid = intParam(q.get('class_id'));
                if (cid) recs = recs.filter((a) => a.class_id === cid);
                return ok(recs.map((a) => {
                    const c = classById(a.class_id);
                    return { id: a.id, date: a.date, status: a.status, notes: a.notes, class_id: c.id, class_name: c.name, class_code: c.code, teacher_name: teacherById(c.teacher_id).name };
                }).sort((x, y) => y.date.localeCompare(x.date) || x.class_name.localeCompare(y.class_name)));
            },
            excuse(q, b) {
                const u = requireAuth(['teacher', 'admin']);
                const a = db.attendance.find((x) => x.id === intParam(b.attendance_id));
                if (!a) fail('Attendance record not found', 404);
                requireClassAccess(u, a.class_id);
                Object.assign(a, { status: 'excused', notes: clean(b.notes) || `Excused by ${u.name}`, marked_by: u.id });
                save();
                return ok(null, 'Absence excused');
            },
            cancel_session(q, b) {
                const u = requireAuth(['teacher', 'admin']);
                const c = requireClassAccess(u, b.class_id);
                const date = readDate(b.date);
                let n = 0;
                db.attendance.forEach((a) => {
                    if (a.class_id === c.id && a.date === date && a.status === 'absent') {
                        Object.assign(a, { status: 'excused', notes: 'Lecture cancelled', marked_by: u.id });
                        n++;
                    }
                });
                save();
                return ok({ excused: n }, 'Lecture cancelled; absences that day are excused');
            },
            report(q) {
                const u = requireAuth(['teacher', 'admin']);
                const c = requireClassAccess(u, q.get('class_id'));
                const month = q.get('month') || today().slice(0, 7);
                if (!/^\d{4}-\d{2}$/.test(month)) fail('Month must look like 2026-11');
                const rows = db.enrollments.filter((e) => e.class_id === c.id).map((e) => {
                    const s = studentById(e.student_id);
                    const recs = db.attendance.filter((a) => a.class_id === c.id && a.student_id === s.id && a.date.startsWith(month));
                    const n = (st) => recs.filter((a) => a.status === st).length;
                    const counted = n('present') + n('absent');
                    return [s.student_id, s.name, n('present'), n('absent'), n('excused'), counted ? Math.round((n('absent') / counted) * 1000) / 10 : 0];
                }).sort((a, b) => a[1].localeCompare(b[1]));
                return { success: true, file: { name: `attendance_${c.code}_${month}.csv`, csv: toCsv([['Student number', 'Name', 'Present', 'Absent', 'Excused', 'Absence %'], ...rows]) } };
            },
            overview() {
                requireAuth(['admin']);
                const since = new Date(Date.now() - 30 * 864e5).toISOString().slice(0, 10);
                const recent = db.attendance.filter((a) => a.date >= since);
                const p = recent.filter((a) => a.status === 'present').length, ab = recent.filter((a) => a.status === 'absent').length;
                const at_risk = db.enrollments
                    .filter((e) => e.status === 'active' && classById(e.class_id).status === 'active')
                    .map((e) => {
                        const s = studentById(e.student_id), c = classById(e.class_id);
                        return { student_id: s.id, student_name: s.name, student_number: s.student_id, class_id: c.id, class_name: c.name, standing: standing(c.id, s.id) };
                    })
                    .filter((r) => r.standing.standing !== 'ok')
                    .sort((a, b) => b.standing.absence_rate - a.standing.absence_rate);
                return ok({
                    students: db.students.length, teachers: db.teachers.length,
                    classes: db.classes.filter((c) => c.status === 'active').length, records: db.attendance.length,
                    attendance_rate_30d: p + ab ? Math.round((p / (p + ab)) * 1000) / 10 : null, at_risk,
                });
            },
        },
    };

    // ------------------------------------------------------------ row shapes (same as the PHP)

    const byName = (a, b) => a.name.localeCompare(b.name);

    function studentRow(s) {
        return {
            id: s.id, user_id: s.user_id, student_number: s.student_id, name: s.name, email: s.email, phone: s.phone, created_at: s.created_at,
            class_count: db.enrollments.filter((e) => e.student_id === s.id && e.status === 'active').length,
        };
    }

    function classRow(c) {
        const t = teacherById(c.teacher_id);
        return {
            ...c, teacher_name: t.name, department: t.department,
            student_count: db.enrollments.filter((e) => e.class_id === c.id && e.status === 'active').length,
            session_count: sessionsOf(c.id),
        };
    }

    function classFields(b, partial) {
        const f = {};
        if (!partial || 'name' in b) { f.name = clean(b.name, 160); if (!f.name) fail('Class name is required'); }
        if ('schedule' in b) f.schedule = clean(b.schedule, 160);
        for (const k of ['start_date', 'end_date']) {
            if (!(k in b)) continue;
            const v = b[k] === '' ? null : b[k];
            if (v !== null && !isDate(v)) fail(`${k} must be a date like 2026-09-01`);
            f[k] = v;
        }
        if (!partial || 'absence_limit' in b) {
            const n = Number(b.absence_limit ?? 25);
            if (!Number.isInteger(n) || n < 1 || n > 100) fail('Absence limit must be a whole number from 1 to 100');
            f.absence_limit = n;
        }
        if ('status' in b) { if (!['active', 'archived'].includes(b.status)) fail('Invalid status'); f.status = b.status; }
        return f;
    }

    function readDate(v) {
        const d = v || today();
        if (!isDate(d)) fail('Date must look like 2026-11-05');
        if (d > today()) fail("You can't take attendance for a future date");
        return d;
    }

    function upsert(classId, studentId, date, status, by, notes) {
        const a = db.attendance.find((x) => x.class_id === classId && x.student_id === studentId && x.date === date);
        if (a) Object.assign(a, { status, notes, marked_by: by, updated_at: now() });
        else db.attendance.push({ id: nextId('attendance'), class_id: classId, student_id: studentId, date, status, notes, marked_by: by, created_at: now(), updated_at: now() });
    }

    const ok = (data, message = 'Success') => ({ success: true, message, data });

    // ------------------------------------------------------------ CSV

    function csvCell(v) {
        let s = v === null || v === undefined ? '' : String(v);
        if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;   // don't let spreadsheets run it as a formula
        return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    }
    const toCsv = (rows) => rows.map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n';

    function parseCsv(text) {
        const rows = [];
        let row = [], cell = '', quoted = false;
        for (let i = 0; i < text.length; i++) {
            const ch = text[i];
            if (quoted) {
                if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++; }
                else if (ch === '"') quoted = false;
                else cell += ch;
            } else if (ch === '"') quoted = true;
            else if (ch === ',') { row.push(cell); cell = ''; }
            else if (ch === '\n' || ch === '\r') {
                if (ch === '\r' && text[i + 1] === '\n') i++;
                row.push(cell); rows.push(row); row = []; cell = '';
            } else cell += ch;
        }
        if (cell || row.length) { row.push(cell); rows.push(row); }
        return rows;
    }

    // ------------------------------------------------------------ sample data

    async function seed() {
        db = { version: 1, seq: {}, users: [], teachers: [], students: [], classes: [], enrollments: [], attendance: [] };
        const rand = mulberry32(20261105);
        const pass = Object.fromEntries(await Promise.all(DEMO_ACCOUNTS.map(async (a) => [a.email, await hashPassword(a.password)])));
        const created = '2026-09-01 09:00:00';

        const addUser = (role, name, email) => {
            const u = { id: nextId('users'), email, role, name, password: pass[email] || null, must_change_password: false, created_at: created };
            db.users.push(u);
            return u;
        };
        addUser('admin', 'Nour Salem', 'admin@attendly.demo');

        const addTeacher = (name, email, department) => {
            const u = addUser('teacher', name, email);
            const t = { id: nextId('teachers'), user_id: u.id, name, email, department, phone: '', created_at: created };
            db.teachers.push(t);
            return t;
        };
        const layla = addTeacher('Dr. Layla Haddad', 'layla.haddad@attendly.demo', 'Computer Science');
        const omar = addTeacher('Omar Farouk', 'omar.farouk@attendly.demo', 'Mathematics');

        const people = [
            ['Mariam Adel', 'mariam.adel'], ['Youssef Nabil', 'youssef.nabil'], ['Hana Mostafa', 'hana.mostafa'],
            ['Karim Ibrahim', 'karim.ibrahim'], ['Salma Tarek', 'salma.tarek'], ['Adam Shawky', 'adam.shawky'],
            ['Farah Gamal', 'farah.gamal'], ['Omar Khaled', 'omar.khaled'], ['Laila Fathy', 'laila.fathy'], ['Ziad Hossam', 'ziad.hossam'],
        ];
        const students = people.map(([name, handle], i) => {
            const email = `${handle}@attendly.demo`;
            const u = addUser('student', name, email);
            const s = { id: nextId('students'), user_id: u.id, student_id: `S26-${String(1041 + i * 7).padStart(5, '0')}`, name, email, phone: '', created_at: created };
            db.students.push(s);
            return s;
        });

        const addClass = (teacher, name, code, schedule, days, limit, roster) => {
            const c = { id: nextId('classes'), teacher_id: teacher.id, name, code, schedule, start_date: '2026-09-06', end_date: '2027-01-14', absence_limit: limit, status: 'active', created_at: created };
            db.classes.push(c);
            roster.forEach((s) => db.enrollments.push({ id: nextId('enrollments'), class_id: c.id, student_id: s.id, status: 'active', enrollment_date: created, drop_reason: null, dropped_at: null }));
            return { c, days, roster };
        };
        const [mariam, youssef, hana, karim, salma, adam, farah, omarK, laila, ziad] = students;
        const plan = [
            addClass(layla, 'Machine Learning', 'CS-ML201', 'Mon & Wed, 10:00', [1, 3], 25, [mariam, youssef, hana, karim, salma, adam, farah, laila]),
            addClass(layla, 'Data Structures', 'CS-DS110', 'Tue & Thu, 12:00', [2, 4], 25, [mariam, youssef, karim, omarK, laila, ziad, farah]),
            addClass(omar, 'Linear Algebra', 'MATH-LA150', 'Sun & Tue, 09:00', [0, 2], 20, [mariam, hana, salma, adam, omarK, ziad, youssef]),
        ];
        // A few students with a set absence pattern, so the dashboards always have something to show.
        // pattern(i) is called with the session number (0, 1, 2...) and returns true for an absence.
        const patterns = new Map([
            [`${plan[2].c.id}:${mariam.id}`, (i) => i === 2 || i === 7],   // Mariam: close to the 20% limit in Linear Algebra
            [`${plan[1].c.id}:${youssef.id}`, (i) => i % 2 === 0],         // Youssef: about half of Data Structures
            [`${plan[2].c.id}:${ziad.id}`, (i) => i % 3 === 1],            // Ziad: a third of Linear Algebra
        ]);
        const sessionNo = new Map();

        const start = new Date(); start.setDate(start.getDate() - 42);
        for (let d = new Date(start); Fmt.today() > iso(d); d.setDate(d.getDate() + 1)) {
            for (const { c, days, roster } of plan) {
                if (!days.includes(d.getDay())) continue;
                const date = iso(d);
                const i = sessionNo.get(c.id) || 0;
                sessionNo.set(c.id, i + 1);
                const marker = userById(teacherById(c.teacher_id).user_id).id;
                for (const s of roster) {
                    const pattern = patterns.get(`${c.id}:${s.id}`);
                    let status;
                    if (pattern) status = pattern(i) ? 'absent' : 'present';
                    else {
                        const r = rand();
                        status = r < 0.05 ? 'absent' : r < 0.08 ? 'excused' : 'present';
                    }
                    db.attendance.push({ id: nextId('attendance'), class_id: c.id, student_id: s.id, date, status, notes: status === 'excused' ? 'Medical note' : null, marked_by: marker, created_at: `${date} 10:00:00`, updated_at: `${date} 10:00:00` });
                }
            }
        }
        return db;
    }

    function iso(d) { return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); }

    function mulberry32(a) {
        return () => {
            a |= 0; a = (a + 0x6d2b79f5) | 0;
            let t = Math.imul(a ^ (a >>> 15), 1 | a);
            t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
            return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
        };
    }

    // ------------------------------------------------------------ public

    return {
        DEMO_ACCOUNTS,

        /** path like 'classes.php?action=get&id=3'; body is undefined for GET */
        async handle(path, body) {
            await load();
            const [file, query = ''] = path.split('?');
            const q = new URLSearchParams(query);
            const fn = routes[file]?.[q.get('action')];
            if (!fn) return { status: 400, success: false, error: 'Invalid action' };
            try {
                return { status: 200, ...(await fn(q, body || {})) };
            } catch (e) {
                if (e instanceof ApiError) return { status: e.status, success: false, error: e.message };
                console.error(e);
                return { status: 500, success: false, error: 'Something went wrong' };
            }
        },

        async reset() {
            store.del(DATA_KEY);
            store.del(SESSION_KEY);
            db = null;
            await load();
        },
    };
})();
