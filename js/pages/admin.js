// Copyright (c) 2026 Janat Yasser. All rights reserved.
// Admin pages: dashboard, students, teachers.

function pageHeader(title, subtitle, ...actions) {
    return h('div.page-header',
        h('div', h('h1', title), subtitle && h('p.subtitle', subtitle)),
        actions.length ? h('div.page-actions', actions) : null);
}

function statTile(label, value, note) {
    return h('div.stat', h('div.stat-label', label), h('div.stat-value', value), note && h('div.stat-note', note));
}

function rateBar(rate, limit) {
    const pct = Math.min(100, rate);
    const tone = rate >= limit ? 'bad' : rate >= limit * 0.8 ? 'warn' : 'good';
    return h('div.ratebar', { title: `${Fmt.pct(rate)} absent (limit ${limit}%)` },
        h('div.ratebar-fill', { class: `ratebar-${tone}`, style: `width:${pct}%` }),
        h('div.ratebar-limit', { style: `left:${Math.min(100, limit)}%` }));
}

const AdminDashboard = {
    async render() {
        const o = await API.attendance.overview();
        const over = o.at_risk.filter((r) => r.standing.standing === 'over_limit').length;

        const table = o.at_risk.length
            ? h('table.table',
                h('thead', h('tr', ['Student', 'Class', 'Absent', 'Limit', ''].map((t) => h('th', t)))),
                h('tbody', o.at_risk.map((r) => h('tr.clickable', { onclick: () => App.go(`#/classes/${r.class_id}`) },
                    h('td', h('div.cell-main', r.student_name), h('div.cell-sub', r.student_number)),
                    h('td', r.class_name),
                    h('td', h('div.rate-cell', rateBar(r.standing.absence_rate, r.standing.absence_limit), Fmt.pct(r.standing.absence_rate))),
                    h('td', `${r.standing.absence_limit}%`),
                    h('td.right', standingBadge(r.standing))))))
            : emptyState('Everyone is on track', 'No student is close to a class absence limit.');

        return h('div',
            pageHeader('Dashboard', 'An overview of the whole school.'),
            h('div.stats',
                statTile('Students', o.students),
                statTile('Teachers', o.teachers),
                statTile('Active classes', o.classes),
                statTile('Attendance, last 30 days', Fmt.pct(o.attendance_rate_30d), 'Present ÷ (present + absent)')),
            h('section.card',
                h('div.card-header',
                    h('div', h('h2', 'Students who need attention'),
                        h('p.subtitle', over
                            ? `${Fmt.plural(over, 'student')} over a class limit, ${o.at_risk.length - over} close to one.`
                            : 'Close to a class absence limit.'))),
                table));
    },
};

const StudentsPage = {
    async render() {
        const students = await API.students.list();
        const isAdmin = App.user.role === 'admin';
        const search = h('input.search', { type: 'search', placeholder: 'Search by name, number or email', 'aria-label': 'Search students' });
        const tbody = h('tbody');

        const draw = () => {
            const q = search.value.trim().toLowerCase();
            const rows = students.filter((s) => !q || `${s.name} ${s.student_number} ${s.email}`.toLowerCase().includes(q));
            tbody.replaceChildren(...rows.map((s) => h('tr.clickable', { onclick: () => App.go(`#/students/${s.id}`) },
                h('td', h('div.cell-main', s.name), h('div.cell-sub', s.email)),
                h('td.mono', s.student_number),
                h('td', s.class_count),
                isAdmin && h('td.right', { onclick: (e) => e.stopPropagation() },
                    h('button.icon-btn', { type: 'button', title: 'Reset password', 'aria-label': `Reset password for ${s.name}`, onclick: () => resetPassword(s) }, icon('key')),
                    h('button.icon-btn.danger', { type: 'button', title: 'Delete', 'aria-label': `Delete ${s.name}`, onclick: () => this.remove(s) }, icon('trash'))))));
            if (!rows.length) tbody.replaceChildren(h('tr', h('td', { colSpan: 4 }, emptyState(q ? 'No matches' : 'No students yet'))));
        };
        search.addEventListener('input', draw);
        draw();

        return h('div',
            pageHeader('Students', Fmt.plural(students.length, 'student'),
                isAdmin && h('button.btn.btn-ghost', { type: 'button', onclick: () => this.importCsv() }, icon('upload'), 'Import CSV'),
                isAdmin && h('button.btn.btn-ghost', { type: 'button', onclick: () => API.students.exportCsv().catch((e) => toast(e.message, 'error')) }, icon('download'), 'Export'),
                isAdmin && h('button.btn.btn-primary', { type: 'button', onclick: () => this.add() }, icon('plus'), 'Add student')),
            h('section.card', h('div.toolbar', search),
                h('table.table',
                    h('thead', h('tr', h('th', 'Name'), h('th', 'Student number'), h('th', 'Classes'), isAdmin && h('th'))),
                    tbody)));
    },

    add() {
        let m;
        const form = handleSubmit(h('form.stack',
            field('Full name', h('input', { name: 'name', required: true, autocomplete: 'off' })),
            field('Student number', h('input', { name: 'student_number', required: true, autocomplete: 'off' })),
            field('Email', h('input', { type: 'email', name: 'email', required: true, autocomplete: 'off' })),
            field('Phone (optional)', h('input', { name: 'phone', autocomplete: 'off' })),
            h('div.form-actions', h('button.btn.btn-primary', { type: 'submit' }, 'Create account'))),
        async (fd) => {
            const r = await API.auth.register({ role: 'student', ...Object.fromEntries(fd) });
            m.close();
            Modal.showPassword('Student added', fd.get('name'), r.data.temporary_password);
            App.refresh();
        });
        m = Modal.open('Add student', form);
    },

    importCsv() {
        let m;
        const file = h('input', { type: 'file', name: 'file', accept: '.csv,text/csv', required: true });
        const form = handleSubmit(h('form.stack',
            h('p', 'Columns: student number, name, email, phone (optional). The first row is a header.'),
            field('CSV file', file),
            h('div.form-actions', h('button.btn.btn-primary', { type: 'submit' }, 'Import'))),
        async () => {
            const r = await API.students.importCsv(file.files[0]);
            m.close();
            const { created, errors } = r.data;
            const csv = 'Student number,Name,Email,One-time password\r\n' +
                created.map((c) => [c.student_number, c.name, c.email, c.temporary_password].join(',')).join('\r\n');
            const done = Modal.open('Import finished', [
                h('p', `${Fmt.plural(created.length, 'student')} added.` + (errors.length ? ` ${Fmt.plural(errors.length, 'row')} skipped:` : '')),
                errors.length ? h('ul.errors', errors.map((e) => h('li', e))) : null,
                created.length ? h('p', 'Download their one-time passwords now; they won\'t be shown again.') : null,
                h('div.form-actions',
                    created.length && h('button.btn.btn-ghost', { type: 'button', onclick: () => downloadText('one-time-passwords.csv', csv) }, icon('download'), 'Passwords CSV'),
                    h('button.btn.btn-primary', { type: 'button', onclick: () => done.close() }, 'Done')),
            ]);
            App.refresh();
        });
        m = Modal.open('Import students', form);
    },

    async remove(s) {
        if (!(await Modal.confirm('Delete student', `Delete ${s.name}? Their account, enrolments and attendance history are removed for good.`, 'Delete'))) return;
        try {
            await API.students.remove(s.id);
            toast(`${s.name} deleted`);
            App.refresh();
        } catch (e) { toast(e.message, 'error'); }
    },
};

async function resetPassword(person) {
    if (!(await Modal.confirm('Reset password', `Give ${person.name} a new one-time password? Their current password stops working.`, 'Reset', false))) return;
    try {
        const r = await API.auth.resetPassword(person.user_id);
        Modal.showPassword('Password reset', person.name, r.data.temporary_password);
    } catch (e) { toast(e.message, 'error'); }
}

const StudentDetailPage = {
    async render(id) {
        const [s, records] = await Promise.all([API.students.get(id), API.attendance.forStudent(id)]);
        return h('div',
            h('button.back', { type: 'button', onclick: () => history.back() }, icon('arrowLeft', 16), 'Back'),
            pageHeader(s.name, `${s.student_number} · ${s.email}`,
                App.user.role === 'admin' && h('button.btn.btn-ghost', { type: 'button', onclick: () => resetPassword(s) }, icon('key'), 'Reset password')),
            h('div.grid-cards', s.classes.length ? s.classes.map(classStandingCard) : emptyState('Not enrolled in any class')),
            h('section.card', h('div.card-header', h('h2', 'Attendance history')), attendanceTable(records, true)));
    },
};

function classStandingCard(c) {
    const st = c.standing;
    return h('div.card.standing-card', { class: c.enrollment_status === 'dropped' ? 'muted' : '' },
        h('div.standing-top',
            h('div', h('div.cell-main', c.class_name), h('div.cell-sub', `${c.class_code} · ${c.teacher_name}`)),
            c.enrollment_status === 'dropped' ? h('span.badge', 'Removed') : standingBadge(st)),
        rateBar(st.absence_rate, st.absence_limit),
        h('div.standing-counts',
            h('span', h('b', st.present), ' present'),
            h('span', h('b', st.absent), ' absent'),
            h('span', h('b', st.excused), ' excused')),
        h('p.standing-text', standingText(st)));
}

function attendanceTable(records, showClass) {
    if (!records.length) return emptyState('No attendance recorded yet');
    return h('table.table',
        h('thead', h('tr', h('th', 'Date'), showClass && h('th', 'Class'), h('th', 'Status'), h('th', 'Note'))),
        h('tbody', records.map((r) => h('tr',
            h('td', h('span.mono', Fmt.date(r.date)), h('span.cell-sub.inline', Fmt.weekday(r.date))),
            showClass && h('td', r.class_name),
            h('td', statusBadge(r.status)),
            h('td.cell-sub', r.notes || '')))));
}

const TeachersPage = {
    async render() {
        const teachers = await API.teachers.list();
        return h('div',
            pageHeader('Teachers', Fmt.plural(teachers.length, 'teacher'),
                h('button.btn.btn-primary', { type: 'button', onclick: () => this.add() }, icon('plus'), 'Add teacher')),
            h('section.card', teachers.length ? h('table.table',
                h('thead', h('tr', h('th', 'Name'), h('th', 'Department'), h('th', 'Classes'), h('th'))),
                h('tbody', teachers.map((t) => h('tr',
                    h('td', h('div.cell-main', t.name), h('div.cell-sub', t.email)),
                    h('td', t.department || '–'),
                    h('td', t.class_count),
                    h('td.right',
                        h('button.icon-btn', { type: 'button', title: 'Reset password', 'aria-label': `Reset password for ${t.name}`, onclick: () => resetPassword(t) }, icon('key')),
                        h('button.icon-btn.danger', { type: 'button', title: 'Delete', 'aria-label': `Delete ${t.name}`, onclick: () => this.remove(t) }, icon('trash')))))))
                : emptyState('No teachers yet', 'Add a teacher before creating classes.')));
    },

    add() {
        let m;
        const form = handleSubmit(h('form.stack',
            field('Full name', h('input', { name: 'name', required: true, autocomplete: 'off' })),
            field('Email', h('input', { type: 'email', name: 'email', required: true, autocomplete: 'off' })),
            field('Department (optional)', h('input', { name: 'department', autocomplete: 'off' })),
            h('div.form-actions', h('button.btn.btn-primary', { type: 'submit' }, 'Create account'))),
        async (fd) => {
            const r = await API.auth.register({ role: 'teacher', ...Object.fromEntries(fd) });
            m.close();
            Modal.showPassword('Teacher added', fd.get('name'), r.data.temporary_password);
            App.refresh();
        });
        m = Modal.open('Add teacher', form);
    },

    async remove(t) {
        if (!(await Modal.confirm('Delete teacher', `Delete ${t.name}'s account?`, 'Delete'))) return;
        try {
            await API.teachers.remove(t.id);
            toast(`${t.name} deleted`);
            App.refresh();
        } catch (e) { toast(e.message, 'error'); }
    },
};
