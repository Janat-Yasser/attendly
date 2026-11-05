// Copyright (c) 2026 Janat Yasser. All rights reserved.
// Sign-in and first-time password change.

const LoginPage = {
    render() {
        const email = h('input', { type: 'email', name: 'email', autocomplete: 'username', required: true, placeholder: 'you@school.edu' });
        const password = h('input', { type: 'password', name: 'password', autocomplete: 'current-password', required: true });

        const signIn = async (e, p) => {
            const r = await API.auth.login(e, p);
            App.signedIn(r.data);
        };

        const form = handleSubmit(h('form.stack',
            field('Email', email),
            field('Password', password),
            h('button.btn.btn-primary.btn-block', { type: 'submit' }, 'Sign in')),
        (fd) => signIn(fd.get('email'), fd.get('password')));

        const demo = API.mode === 'demo' && h('div.demo-box',
            h('div.demo-title', 'Try the demo'),
            h('p', 'Sample school data, stored only in this browser. Pick a role:'),
            h('div.demo-roles', DemoBackend.DEMO_ACCOUNTS.map((a) =>
                h('button.btn.btn-ghost', {
                    type: 'button',
                    onclick: async (ev) => {
                        ev.target.disabled = true;
                        try { await signIn(a.email, a.password); }
                        catch (err) { toast(err.message, 'error'); ev.target.disabled = false; }
                    },
                }, { admin: 'Admin', teacher: 'Teacher', student: 'Student' }[a.role]))));

        return h('div.auth-page',
            h('div.auth-card',
                h('div.brand.brand-lg', h('span.brand-mark', icon('check', 20)), 'Attendly'),
                h('p.auth-lead', 'Class attendance for admins, teachers and students.'),
                form,
                demo));
    },
};

const ChangePasswordPage = {
    render(user) {
        const current = h('input', { type: 'password', name: 'current', autocomplete: 'current-password', required: true });
        const next = h('input', { type: 'password', name: 'next', autocomplete: 'new-password', required: true, minLength: CONFIG.MIN_PASSWORD_LENGTH });
        const again = h('input', { type: 'password', name: 'again', autocomplete: 'new-password', required: true });

        const form = handleSubmit(h('form.stack',
            field('One-time or current password', current),
            field('New password', next, `At least ${CONFIG.MIN_PASSWORD_LENGTH} characters.`),
            field('New password again', again),
            h('button.btn.btn-primary.btn-block', { type: 'submit' }, 'Save password')),
        async (fd) => {
            if (fd.get('next') !== fd.get('again')) throw new Error("The two new passwords don't match");
            const r = await API.auth.changePassword(fd.get('current'), fd.get('next'));
            toast('Password changed');
            App.signedIn(r.data);
        });

        return h('div.auth-page',
            h('div.auth-card',
                h('div.brand.brand-lg', h('span.brand-mark', icon('key', 20)), 'Choose a password'),
                h('p.auth-lead', user.must_change_password
                    ? `Welcome, ${user.name}. Your account was set up with a one-time password; choose your own to continue.`
                    : 'Change the password you use to sign in.'),
                form,
                h('button.link-btn', { type: 'button', onclick: () => (user.must_change_password ? App.signOut() : history.back()) },
                    user.must_change_password ? 'Sign out' : 'Cancel')));
    },
};
