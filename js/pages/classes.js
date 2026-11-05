// Copyright (c) 2026 Janat Yasser. All rights reserved.
// Classes list, one class (roster, standing, sessions) and taking attendance.

const ClassesPage = {
    async render() {
        const role = App.user.role;
        const classes = await API.classes.list();
        const title = role === 'admin' ? 'Classes' : 'My classes';

        const cards = classes.map((c) => h('a.card.class-card', { href: `#/classes/${c.id}` },
            h('div.class-code', c.code),
            h('h3', c.name),
            h('div.cell-sub', role === 'admin' ? `${c.teacher_name} · ${c.schedule || 'No schedule set'}` : c.schedule || 'No schedule set'),
            h('div.class-meta',
                h('span', Fmt.plural(c.student_count, 'student')),
                h('span', Fmt.plural(c.session_count, 'session')),
                h('span', `Limit ${c.absence_limit}%`)),
            role !== 'student' && h('div.class-actions',
                h('button.btn.btn-primary.btn-sm', {
                    type: 'button',
                    onclick: (e) => { e.preventDefault(); App.go(`#/classes/${c.id}/take`); },
                }, icon('check', 16), 'Take attendance'))));

        return h('div',
            pageHeader(title, Fmt.plural(classes.length, 'class', 'classes'),
                h('button.btn.btn-primary', { type: 'button', onclick: () => this.edit() }, icon('plus'), 'New class')),
            classes.length ? h('div.grid-cards', cards)
                : emptyState('No classes yet', role === 'admin' ? 'Create a class and choose its teacher.' : 'Create your first class to start taking attendance.'));
    },

    /** Create (no class given) or edit a class. */
    async edit(cls) {
        const isAdmin = App.user.role === 'admin';
        const teachers = isAdmin && !cls ? await API.teachers.list() : [];
        if (isAdmin && !cls && !teachers.length) {
            toast('Add a teacher first', 'error');
            return App.go('#/teachers');
        }
        let m;
        const form = handleSubmit(h('form.stack',
            field('Class name', h('input', { name: 'name', required: true, value: cls?.name || '', autocomplete: 'off' })),
            isAdmin && !cls && field('Teacher', h('select', { name: 'teacher_id', required: true },
                h('option', { value: '' }, 'Choose a teacher'),
                teachers.map((t) => h('option', { value: String(t.id) }, `${t.name}${t.department ? ` (${t.department})` : ''}`)))),
            !cls && field('Class code (optional)', h('input', { name: 'code', placeholder: 'e.g. CS-ML201', autocomplete: 'off' }), 'Left empty, one is generated.'),
            field('Schedule', h('input', { name: 'schedule', value: cls?.schedule || '', placeholder: 'e.g. Mon & Wed, 10:00', autocomplete: 'off' })),
            field('Absence limit (%)', h('input', { type: 'number', name: 'absence_limit', min: '1', max: '100', required: true, value: String(cls?.absence_limit ?? 25) }),
                `Students who miss this share of sessions are flagged once the class has met ${CONFIG.MIN_SESSIONS_FOR_LIMIT} times. Nobody is removed automatically.`),
            h('div.form-actions', h('button.btn.btn-primary', { type: 'submit' }, cls ? 'Save' : 'Create class'))),
        async (fd) => {
            const data = Object.fromEntries(fd);
            data.absence_limit = Number(data.absence_limit);
            if (cls) await API.classes.update({ id: cls.id, ...data });
            else await API.classes.create(data);
            m.close();
            toast(cls ? 'Class saved' : 'Class created');
            App.refresh();
        });
        m = Modal.open(cls ? 'Edit class' : 'New class', form);
    },
};

const ClassDetailPage = {
    async render(id) {
        const [c, records] = await Promise.all([API.classes.get(id), API.attendance.forClass(id)]);
        const isAdmin = App.user.role === 'admin';
        const active = c.students.filter((s) => s.enrollment_status === 'active');
        const flagged = active.filter((s) => s.standing.standing !== 'ok').length;

        // Sessions = distinct dates, newest first
        const byDate = new Map();
        records.forEach((r) => {
            if (!byDate.has(r.date)) byDate.set(r.date, { present: 0, absent: 0, excused: 0 });
            byDate.get(r.date)[r.status]++;
        });
        const month = Fmt.today().slice(0, 7);

        const roster = active.length || c.students.length ? h('table.table',
            h('thead', h('tr', h('th', 'Student'), h('th', 'Present'), h('th', 'Absent'), h('th', 'Excused'), h('th', 'Absence rate'), h('th'), h('th'))),
            h('tbody', c.students.map((s) => h('tr.clickable', { class: s.enrollment_status === 'dropped' ? 'muted' : '', onclick: () => App.go(`#/students/${s.id}`) },
                h('td', h('div.cell-main', s.name), h('div.cell-sub', s.student_number)),
                h('td', s.standing.present), h('td', s.standing.absent), h('td', s.standing.excused),
                h('td', h('div.rate-cell', rateBar(s.standing.absence_rate, c.absence_limit), Fmt.pct(s.standing.absence_rate))),
                h('td', s.enrollment_status === 'dropped' ? h('span.badge', 'Removed') : standingBadge(s.standing)),
                h('td.right', { onclick: (e) => e.stopPropagation() },
                    s.enrollment_status === 'active'
                        ? h('button.icon-btn.danger', { type: 'button', title: 'Remove from class', 'aria-label': `Remove ${s.name} from class`, onclick: () => this.unenroll(c, s) }, icon('x'))
                        : isAdmin && h('button.btn.btn-ghost.btn-sm', { type: 'button', onclick: () => this.enroll(c, s.id) }, 'Re-add'))))))
            : emptyState('No students in this class', isAdmin ? 'Add students to start taking attendance.' : 'Ask an admin to add students.');

        const sessions = byDate.size ? h('table.table',
            h('thead', h('tr', h('th', 'Date'), h('th', 'Present'), h('th', 'Absent'), h('th', 'Excused'), h('th'))),
            h('tbody', [...byDate.entries()].map(([date, n]) => h('tr.clickable', { onclick: () => App.go(`#/classes/${c.id}/take/${date}`) },
                h('td', h('span.mono', Fmt.date(date)), h('span.cell-sub.inline', Fmt.weekday(date))),
                h('td', n.present), h('td', n.absent), h('td', n.excused),
                h('td.right', { onclick: (e) => e.stopPropagation() },
                    n.absent > 0 && h('button.btn.btn-ghost.btn-sm', { type: 'button', title: 'Excuse every absence that day', onclick: () => this.cancelSession(c, date, n.absent) }, 'Lecture cancelled'))))))
            : emptyState('No sessions yet', 'Sessions appear here once you take attendance.');

        return h('div',
            h('button.back', { type: 'button', onclick: () => App.go(App.user.role === 'admin' ? '#/classes' : '#/my-classes') }, icon('arrowLeft', 16), 'Classes'),
            pageHeader(c.name, `${c.code} · ${c.teacher_name} · ${c.schedule || 'No schedule set'}`,
                h('button.btn.btn-ghost', { type: 'button', onclick: () => API.attendance.report(c.id, month).catch((e) => toast(e.message, 'error')) }, icon('download'), `Report (${month})`),
                h('button.btn.btn-ghost', { type: 'button', onclick: () => ClassesPage.edit(c) }, 'Edit'),
                isAdmin && h('button.btn.btn-ghost.danger', { type: 'button', onclick: () => this.remove(c) }, icon('trash'), 'Delete'),
                h('button.btn.btn-primary', { type: 'button', onclick: () => App.go(`#/classes/${c.id}/take`) }, icon('check'), 'Take attendance')),
            h('div.stats',
                statTile('Students', active.length),
                statTile('Sessions held', c.session_count),
                statTile('Absence limit', `${c.absence_limit}%`),
                statTile('Need attention', flagged, flagged ? 'At risk or over the limit' : 'Everyone on track')),
            h('section.card',
                h('div.card-header', h('h2', 'Students'),
                    isAdmin && h('button.btn.btn-ghost.btn-sm', { type: 'button', onclick: () => this.addStudents(c) }, icon('plus', 16), 'Add students')),
                roster),
            h('section.card', h('div.card-header', h('h2', 'Sessions')), sessions));
    },

    async addStudents(c) {
        const all = await API.students.list();
        const inClass = new Set(c.students.filter((s) => s.enrollment_status === 'active').map((s) => s.id));
        const options = all.filter((s) => !inClass.has(s.id));
        if (!options.length) return toast('Every student is already in this class');
        let m;
        const list = h('div.check-list', options.map((s) => h('label.check-row',
            h('input', { type: 'checkbox', name: 'student', value: String(s.id) }),
            h('span', h('span.cell-main', s.name), ' ', h('span.cell-sub', s.student_number)))));
        const form = handleSubmit(h('form.stack', list,
            h('div.form-actions', h('button.btn.btn-primary', { type: 'submit' }, 'Add to class'))),
        async (fd) => {
            const ids = fd.getAll('student').map(Number);
            if (!ids.length) throw new Error('Choose at least one student');
            for (const sid of ids) await API.classes.enroll(c.id, sid);
            m.close();
            toast(`${Fmt.plural(ids.length, 'student')} added`);
            App.refresh();
        });
        m = Modal.open(`Add students to ${c.name}`, form);
    },

    async enroll(c, studentId) {
        try { await API.classes.enroll(c.id, studentId); toast('Student added back'); App.refresh(); }
        catch (e) { toast(e.message, 'error'); }
    },

    async unenroll(c, s) {
        if (!(await Modal.confirm('Remove from class', `Remove ${s.name} from ${c.name}? Their attendance history is kept.`, 'Remove'))) return;
        try { await API.classes.unenroll(c.id, s.id); toast(`${s.name} removed`); App.refresh(); }
        catch (e) { toast(e.message, 'error'); }
    },

    async cancelSession(c, date, absent) {
        if (!(await Modal.confirm('Lecture cancelled?', `Mark the ${Fmt.plural(absent, 'absence')} on ${Fmt.date(date)} as excused, so they don't count against anyone?`, 'Excuse them', false))) return;
        try { const r = await API.attendance.cancelSession(c.id, date); toast(`${Fmt.plural(r.data.excused, 'absence')} excused`); App.refresh(); }
        catch (e) { toast(e.message, 'error'); }
    },

    async remove(c) {
        if (!(await Modal.confirm('Delete class', `Delete ${c.name} and all of its attendance records? This can't be undone.`, 'Delete class'))) return;
        try { await API.classes.remove(c.id); toast('Class deleted'); App.go('#/classes'); }
        catch (e) { toast(e.message, 'error'); }
    },
};

const TakeAttendancePage = {
    async render(id, date) {
        date = date || Fmt.today();
        const [c, existing] = await Promise.all([API.classes.get(id), API.attendance.forClass(id, date)]);
        const students = c.students.filter((s) => s.enrollment_status === 'active');
        const saved = new Map(existing.map((r) => [r.student_id, r.status]));
        const marks = new Map(students.map((s) => [s.id, saved.get(s.id) || null]));
        let dirty = false;

        const counter = h('div.take-count');
        const saveBtn = h('button.btn.btn-primary', { type: 'button', onclick: () => save() }, 'Save attendance');
        const rows = new Map();

        const update = () => {
            const n = { present: 0, absent: 0, excused: 0, none: 0 };
            marks.forEach((v) => n[v || 'none']++);
            counter.replaceChildren(
                h('span', h('b', n.present), ' present'), h('span', h('b', n.absent), ' absent'),
                h('span', h('b', n.excused), ' excused'), ...(n.none ? [h('span.warn-text', h('b', n.none), ' not marked')] : []));
            saveBtn.disabled = n.none > 0 || !students.length;
            rows.forEach((row, sid) => row.querySelectorAll('.seg button').forEach((b) => {
                const on = b.dataset.status === marks.get(sid);
                b.classList.toggle('on', on);
                b.setAttribute('aria-pressed', on ? 'true' : 'false');
            }));
        };

        const set = (sid, status) => { marks.set(sid, status); dirty = true; update(); };

        const list = students.length ? h('div.take-list', students.map((s) => {
            const row = h('div.take-row',
                h('div', h('div.cell-main', s.name), h('div.cell-sub', s.student_number), s.standing.standing !== 'ok' && standingBadge(s.standing)),
                h('div.seg', { role: 'group', 'aria-label': `Attendance for ${s.name}` },
                    ['present', 'absent', 'excused'].map((st) => h('button', {
                        type: 'button', dataset: { status: st }, class: `seg-${st}`, onclick: () => set(s.id, st),
                    }, STATUS_LABEL[st]))));
            rows.set(s.id, row);
            return row;
        })) : emptyState('No students in this class');

        const dateInput = h('input', { type: 'date', value: date, max: Fmt.today(), 'aria-label': 'Session date',
            onchange: (e) => {
                if (dirty && !confirm('Discard the marks you haven\'t saved?')) { e.target.value = date; return; }
                dirty = false;
                App.go(`#/classes/${c.id}/take/${e.target.value}`);
            } });

        const save = async () => {
            saveBtn.disabled = true;
            try {
                await API.attendance.saveSession(c.id, date, [...marks].map(([student_id, status]) => ({ student_id, status })));
                dirty = false;
                toast(`Attendance saved for ${Fmt.date(date)}`);
                App.go(`#/classes/${c.id}`);
            } catch (e) {
                toast(e.message, 'error');
                update();
            }
        };

        App.onLeave(() => dirty);
        update();

        return h('div',
            h('button.back', { type: 'button', onclick: () => App.go(`#/classes/${c.id}`) }, icon('arrowLeft', 16), c.name),
            pageHeader('Take attendance', `${c.name} · ${saved.size ? 'Editing a saved session' : 'New session'}`),
            h('section.card.take-card',
                h('div.take-bar',
                    h('label.inline-field', 'Date', dateInput),
                    h('button.btn.btn-ghost.btn-sm', { type: 'button', onclick: () => { students.forEach((s) => { if (!marks.get(s.id)) marks.set(s.id, 'present'); }); dirty = true; update(); } }, 'Mark the rest present')),
                list,
                h('div.take-footer', counter, saveBtn)));
    },
};
