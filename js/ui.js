// Copyright (c) 2026 Janat Yasser. All rights reserved.
// Small UI toolkit: element builder, icons, modal, toast and formatting helpers.
// Every piece of data goes into the page as text (never as HTML), so names
// and notes can't inject markup.

/** h('div.card', {onclick}, 'text', child, [more children]) */
function h(tag, attrs, ...children) {
    const [name, ...classes] = tag.split('.');
    const el = document.createElement(name || 'div');
    if (classes.length) el.className = classes.join(' ');
    if (attrs !== null && attrs !== undefined && (typeof attrs !== 'object' || attrs instanceof Node || Array.isArray(attrs))) {
        children.unshift(attrs);
        attrs = null;
    }
    for (const [k, v] of Object.entries(attrs || {})) {
        if (v === undefined || v === null || v === false) continue;
        if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
        else if (k === 'class') el.className += (el.className ? ' ' : '') + v;
        else if (k === 'dataset') Object.assign(el.dataset, v);
        else if (k in el && typeof v !== 'string') el[k] = v;
        else el.setAttribute(k, v === true ? '' : v);
    }
    const add = (c) => {
        if (c === null || c === undefined || c === false) return;
        if (Array.isArray(c)) c.forEach(add);
        else el.append(c instanceof Node ? c : document.createTextNode(String(c)));
    };
    children.forEach(add);
    return el;
}

const ICON_PATHS = {
    home: 'M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z',
    users: 'M16 19v-1.5a3.5 3.5 0 0 0-3.5-3.5h-5A3.5 3.5 0 0 0 4 17.5V19M10 10.5a3 3 0 1 0 0-6 3 3 0 0 0 0 6M20 19v-1.5a3.5 3.5 0 0 0-2.5-3.35M15 4.65a3 3 0 0 1 0 5.7',
    teacher: 'M12 4 2 9l10 5 10-5zM6 11v5c0 1.5 2.7 3 6 3s6-1.5 6-3v-5',
    book: 'M5 4h10a4 4 0 0 1 4 4v12H9a4 4 0 0 1-4-4zM5 16a4 4 0 0 1 4-4h10',
    check: 'M4 12.5 9 17.5 20 6.5',
    calendar: 'M4 6.5A1.5 1.5 0 0 1 5.5 5h13A1.5 1.5 0 0 1 20 6.5v12a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 18.5zM4 10h16M8 3v4M16 3v4',
    logout: 'M14 4h4a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-4M10 16l-4-4 4-4M6 12h10',
    plus: 'M12 5v14M5 12h14',
    alert: 'M12 9v4M12 17h.01M10.3 3.9 2.4 18a2 2 0 0 0 1.7 3h15.8a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0',
    download: 'M12 4v11M7 10l5 5 5-5M5 20h14',
    upload: 'M12 20V9M7 14l5-5 5 5M5 4h14',
    key: 'M14.5 9.5a4 4 0 1 1-3 3L4 20H2v-2l1-1h2v-2h2l3.5-3.5',
    trash: 'M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3',
    arrowLeft: 'M19 12H5M11 18l-6-6 6-6',
    x: 'M6 6l12 12M18 6 6 18',
    menu: 'M4 7h16M4 12h16M4 17h16',
};

function icon(name, size = 18) {
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('width', size);
    svg.setAttribute('height', size);
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('class', 'icon');
    const path = document.createElementNS(ns, 'path');
    path.setAttribute('d', ICON_PATHS[name] || '');
    svg.appendChild(path);
    return svg;
}

// ---------------------------------------------------------------- modal

const Modal = {
    open(title, body, { wide = false } = {}) {
        const close = () => {
            overlay.remove();
            document.removeEventListener('keydown', onKey);
        };
        const onKey = (e) => { if (e.key === 'Escape') close(); };
        const overlay = h('div.modal-overlay', { onclick: (e) => { if (e.target === overlay) close(); } },
            h('div.modal', { role: 'dialog', 'aria-modal': 'true', 'aria-label': title, class: wide ? 'modal-wide' : '' },
                h('div.modal-header',
                    h('h2', title),
                    h('button.icon-btn', { type: 'button', 'aria-label': 'Close', onclick: close }, icon('x'))),
                h('div.modal-body', body)));
        document.addEventListener('keydown', onKey);
        document.body.appendChild(overlay);
        const first = overlay.querySelector('input, select, textarea, button.btn');
        if (first) first.focus();
        return { close, element: overlay };
    },

    confirm(title, message, confirmLabel = 'Confirm', danger = true) {
        return new Promise((resolve) => {
            let m;
            const done = (v) => { m.close(); resolve(v); };
            m = Modal.open(title, [
                h('p', message),
                h('div.form-actions',
                    h('button.btn.btn-ghost', { type: 'button', onclick: () => done(false) }, 'Cancel'),
                    h('button.btn', { type: 'button', class: danger ? 'btn-danger' : 'btn-primary', onclick: () => done(true) }, confirmLabel)),
            ]);
        });
    },

    /** Shows a generated password once, with a copy button. */
    showPassword(title, who, password) {
        const m = Modal.open(title, [
            h('p', `Give ${who} this one-time password. They'll choose their own when they first sign in. It won't be shown again.`),
            h('div.secret', h('code', password),
                h('button.btn.btn-ghost.btn-sm', {
                    type: 'button',
                    onclick: async (e) => {
                        try { await navigator.clipboard.writeText(password); e.target.textContent = 'Copied'; }
                        catch { e.target.textContent = 'Select and copy'; }
                    },
                }, 'Copy')),
            h('div.form-actions', h('button.btn.btn-primary', { type: 'button', onclick: () => m.close() }, 'Done')),
        ]);
    },
};

// ---------------------------------------------------------------- toast

function toast(message, kind = 'ok') {
    let host = document.querySelector('.toasts');
    if (!host) host = document.body.appendChild(h('div.toasts', { role: 'status', 'aria-live': 'polite' }));
    const t = h('div.toast', { class: `toast-${kind}` }, message);
    host.appendChild(t);
    setTimeout(() => t.classList.add('toast-out'), 3200);
    setTimeout(() => t.remove(), 3600);
}

// ---------------------------------------------------------------- forms

function field(label, input, hint) {
    const id = input.id || 'f-' + Math.random().toString(36).slice(2, 8);
    input.id = id;
    return h('div.field', h('label', { for: id }, label), input, hint && h('div.hint', hint));
}

/** Wraps a submit handler: disables the button, shows API errors inline. */
function handleSubmit(form, fn) {
    const error = h('div.form-error', { role: 'alert', hidden: true });
    form.prepend(error);
    form.addEventListener('submit', async (e) => {
        e.preventDefault();
        const btn = form.querySelector('button[type=submit]');
        error.hidden = true;
        if (btn) btn.disabled = true;
        try {
            await fn(new FormData(form));
        } catch (err) {
            error.textContent = err.message;
            error.hidden = false;
        } finally {
            if (btn) btn.disabled = false;
        }
    });
    return form;
}

// ---------------------------------------------------------------- formatting

const Fmt = {
    today() {
        const d = new Date();
        return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
    },
    date(iso) {
        if (!iso) return '';
        const d = new Date(String(iso).slice(0, 10) + 'T00:00:00');
        return d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
    },
    weekday(iso) {
        return new Date(String(iso).slice(0, 10) + 'T00:00:00').toLocaleDateString(undefined, { weekday: 'short' });
    },
    pct(v) {
        return v === null || v === undefined ? '–' : `${Number(v).toFixed(Number(v) % 1 ? 1 : 0)}%`;
    },
    plural(n, word, many = word + 's') {
        return `${n} ${n === 1 ? word : many}`;
    },
};

const STATUS_LABEL = { present: 'Present', absent: 'Absent', excused: 'Excused' };

function statusBadge(status) {
    return h('span.badge', { class: `badge-${status}` }, STATUS_LABEL[status] || status);
}

/** standing = { standing: ok | at_risk | over_limit, absence_rate, absence_limit, class_sessions } */
function standingBadge(st) {
    if (!st) return null;
    if (st.standing === 'over_limit') return h('span.badge.badge-absent', 'Over limit');
    if (st.standing === 'at_risk') return h('span.badge.badge-warn', 'At risk');
    return h('span.badge.badge-present', 'On track');
}

function standingText(st) {
    const left = absencesLeft(st);
    if (st.standing === 'over_limit') return `Missed ${Fmt.pct(st.absence_rate)} of sessions, over the ${st.absence_limit}% limit.`;
    if (st.present + st.absent === 0) return 'No sessions recorded yet.';
    if (left === 0) return `Missed ${Fmt.pct(st.absence_rate)} so far. The ${st.absence_limit}% limit applies once the class has met ${CONFIG.MIN_SESSIONS_FOR_LIMIT} times.`;
    if (left !== null && left <= 2) return `Missed ${Fmt.pct(st.absence_rate)}. ${Fmt.plural(left, 'more absence')} would go over the ${st.absence_limit}% limit.`;
    return `Missed ${Fmt.pct(st.absence_rate)} of sessions (limit ${st.absence_limit}%).`;
}

/** How many more absences (with no more present sessions) before the rate reaches the limit. */
function absencesLeft(st) {
    const counted = st.present + st.absent;
    if (!counted) return null;
    const limit = st.absence_limit / 100;
    if (limit >= 1) return null;
    // smallest k with (absent + k) / (counted + k) >= limit
    const k = Math.ceil((limit * counted - st.absent) / (1 - limit) - 1e-9);
    return Math.max(0, k);
}

function emptyState(title, text, action) {
    return h('div.empty', h('div.empty-title', title), text && h('p', text), action);
}

function downloadText(filename, text, type = 'text/csv') {
    const url = URL.createObjectURL(new Blob([text], { type }));
    const a = h('a', { href: url, download: filename });
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
}
