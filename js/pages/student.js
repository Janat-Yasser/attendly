// Copyright (c) 2026 Janat Yasser. All rights reserved.
// Student pages: my classes with standing, and my full attendance record.

const StudentHomePage = {
    async render() {
        const [me, records] = await Promise.all([API.students.get(), API.attendance.forStudent()]);
        const active = me.classes.filter((c) => c.enrollment_status === 'active');
        const over = active.filter((c) => c.standing.standing === 'over_limit');
        const risk = active.filter((c) => c.standing.standing === 'at_risk');

        const banner = (over.length || risk.length) > 0 && h('div.banner', { class: over.length ? 'banner-bad' : 'banner-warn' },
            icon('alert', 20),
            h('div',
                h('b', over.length ? `You're over the absence limit in ${over.map((c) => c.class_name).join(', ')}.`
                    : `You're close to the absence limit in ${risk.map((c) => c.class_name).join(', ')}.`),
                h('div', over.length ? 'Talk to your teacher about it.' : 'A few more absences would put you over.')));

        return h('div',
            pageHeader(`Hi, ${me.name.split(' ')[0]}`, `${me.student_number} · ${Fmt.plural(active.length, 'class', 'classes')}`),
            banner,
            h('div.grid-cards', active.length ? active.map(classStandingCard) : emptyState('You are not in any class yet')),
            h('section.card',
                h('div.card-header', h('h2', 'Recent attendance'),
                    records.length > 8 && h('a.link-btn', { href: '#/me/attendance' }, 'See all')),
                attendanceTable(records.slice(0, 8), true)));
    },
};

const StudentAttendancePage = {
    async render() {
        const records = await API.attendance.forStudent();
        const classes = [...new Map(records.map((r) => [r.class_id, r.class_name])).entries()];
        const holder = h('div');
        const filter = h('select', { 'aria-label': 'Class', onchange: () => draw() },
            h('option', { value: '' }, 'All classes'),
            classes.map(([id, name]) => h('option', { value: String(id) }, name)));
        const draw = () => holder.replaceChildren(attendanceTable(filter.value ? records.filter((r) => String(r.class_id) === filter.value) : records, true));
        draw();
        return h('div',
            pageHeader('My attendance', Fmt.plural(records.length, 'record')),
            h('section.card', h('div.toolbar', filter), holder));
    },
};
