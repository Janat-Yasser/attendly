// Copyright (c) 2026 Janat Yasser. All rights reserved.
// App shell: session, hash router, role-based navigation and layout.

const NAV = {
    admin: [
        { href: '#/dashboard', label: 'Dashboard', icon: 'home' },
        { href: '#/students', label: 'Students', icon: 'users' },
        { href: '#/teachers', label: 'Teachers', icon: 'teacher' },
        { href: '#/classes', label: 'Classes', icon: 'book' },
    ],
    teacher: [
        { href: '#/my-classes', label: 'My classes', icon: 'book' },
        { href: '#/students', label: 'My students', icon: 'users' },
    ],
    student: [
        { href: '#/me', label: 'My classes', icon: 'home' },
        { href: '#/me/attendance', label: 'My attendance', icon: 'calendar' },
    ],
};

const HOME = { admin: '#/dashboard', teacher: '#/my-classes', student: '#/me' };

// [pattern, roles, render(...params)]
const ROUTES = [
    [/^#\/dashboard$/, ['admin'], () => AdminDashboard.render()],
    [/^#\/students$/, ['admin', 'teacher'], () => StudentsPage.render()],
    [/^#\/students\/(\d+)$/, ['admin', 'teacher'], (id) => StudentDetailPage.render(Number(id))],
    [/^#\/teachers$/, ['admin'], () => TeachersPage.render()],
    [/^#\/(?:classes|my-classes)$/, ['admin', 'teacher'], () => ClassesPage.render()],
    [/^#\/classes\/(\d+)$/, ['admin', 'teacher'], (id) => ClassDetailPage.render(Number(id))],
    [/^#\/classes\/(\d+)\/take(?:\/(\d{4}-\d{2}-\d{2}))?$/, ['admin', 'teacher'], (id, date) => TakeAttendancePage.render(Number(id), date)],
    [/^#\/me$/, ['student'], () => StudentHomePage.render()],
    [/^#\/me\/attendance$/, ['student'], () => StudentAttendancePage.render()],
    [/^#\/password$/, ['admin', 'teacher', 'student'], () => ChangePasswordPage.render(App.user)],
];

const App = {
    user: null,
    root: null,
    leaveGuard: null,
    restoring: false,
    renderId: 0,

    async init() {
        this.root = document.getElementById('app');
        await API.detectMode();
        document.documentElement.dataset.mode = API.mode;
        try {
            const r = await API.auth.check();
            this.user = r.authenticated ? r.user : null;
        } catch {
            this.user = null;
        }
        window.addEventListener('hashchange', () => this.route());
        window.addEventListener('beforeunload', (e) => {
            if (this.leaveGuard && this.leaveGuard()) { e.preventDefault(); e.returnValue = ''; }
        });
        this.route();
    },

    go(hash) {
        if (location.hash === hash) this.route();
        else location.hash = hash;
    },

    refresh() { this.route(true); },

    /** A page with unsaved work registers isDirty(); we ask before navigating away from it. */
    onLeave(isDirty) {
        this.leaveGuard = isDirty;
    },

    signedIn(user) {
        this.user = user;
        this.go(user.must_change_password ? '#/password' : HOME[user.role]);
    },

    async signOut() {
        try { await API.auth.logout(); } catch { /* signed out anyway */ }
        this.user = null;
        this.leaveGuard = null;
        this.go('#/login');
    },

    sessionExpired() {
        if (!this.user) return;
        this.user = null;
        toast('You were signed out. Please sign in again.', 'error');
        this.go('#/login');
    },

    async route(isRefresh = false) {
        if (this.restoring) {   // we just undid a navigation; the page is still on screen
            this.restoring = false;
            return;
        }
        if (!isRefresh && this.leaveGuard && this.leaveGuard() && !confirm('Leave without saving this attendance?')) {
            this.restoring = true;
            history.back();
            return;
        }
        if (!isRefresh) this.leaveGuard = null;

        const hash = location.hash || '#/';
        if (!this.user) return this.show(LoginPage.render(), true);
        if (this.user.must_change_password && hash !== '#/password') return this.go('#/password');
        if (hash === '#/password') return this.show(ChangePasswordPage.render(this.user), true);

        const match = ROUTES.map(([re, roles, render]) => [hash.match(re), roles, render]).find(([m]) => m);
        if (!match || !match[1].includes(this.user.role)) return this.go(HOME[this.user.role]);

        const id = ++this.renderId;
        const main = this.layout(hash);
        main.replaceChildren(h('div.loading', { 'aria-busy': 'true' }, 'Loading…'));
        try {
            const page = await match[2](...match[0].slice(1));
            if (id === this.renderId) main.replaceChildren(page);
        } catch (e) {
            if (id !== this.renderId || e.status === 401) return;
            main.replaceChildren(emptyState("Couldn't load this page", e.message,
                h('button.btn.btn-ghost', { type: 'button', onclick: () => this.refresh() }, 'Try again')));
        }
        main.focus({ preventScroll: true });
        if (!isRefresh) window.scrollTo(0, 0);
    },

    show(node, bare) {
        this.root.replaceChildren(bare ? h('div', this.demoBanner(), node) : node);
    },

    /** Builds the sidebar layout once per navigation and returns the <main> to fill. */
    layout(hash) {
        const u = this.user;
        const nav = h('nav.nav', { 'aria-label': 'Main' }, NAV[u.role].map((item) => {
            const active = hash === item.href || (hash.startsWith(item.href + '/') && item.href !== '#/me')
                || (item.href === '#/my-classes' && hash.startsWith('#/classes'));
            return h('a.nav-item', { href: item.href, class: active ? 'active' : '', 'aria-current': active ? 'page' : null }, icon(item.icon), item.label);
        }));
        const sidebar = h('aside.sidebar',
            h('div.brand', h('span.brand-mark', icon('check', 16)), 'Attendly'),
            nav,
            h('div.sidebar-foot',
                h('div.me', h('div.me-name', u.name), h('div.me-role', `${u.role[0].toUpperCase()}${u.role.slice(1)} · ${u.email}`)),
                h('a.nav-item', { href: '#/password' }, icon('key'), 'Change password'),
                h('button.nav-item', { type: 'button', onclick: () => this.signOut() }, icon('logout'), 'Sign out')));
        const main = h('main.main', { tabIndex: -1 });
        const shell = h('div.shell',
            h('header.topbar',
                h('div.brand', h('span.brand-mark', icon('check', 16)), 'Attendly'),
                h('button.icon-btn', { type: 'button', 'aria-label': 'Menu', onclick: () => shell.classList.toggle('nav-open') }, icon('menu'))),
            sidebar,
            h('div.content', main));
        sidebar.addEventListener('click', (e) => { if (e.target.closest('a')) shell.classList.remove('nav-open'); });
        this.root.replaceChildren(this.demoBanner(), shell);
        return main;
    },

    demoBanner() {
        if (API.mode !== 'demo') return null;
        return h('div.demo-banner',
            h('span', h('b', 'Demo mode.'), ' Sample data, kept only in this browser.'),
            h('button.link-btn', {
                type: 'button',
                onclick: async () => {
                    if (!(await Modal.confirm('Reset the demo', 'Put the sample data back and sign out?', 'Reset', false))) return;
                    await DemoBackend.reset();
                    this.user = null;
                    this.go('#/login');
                },
            }, 'Reset demo'));
    },
};

document.addEventListener('DOMContentLoaded', () => App.init());
