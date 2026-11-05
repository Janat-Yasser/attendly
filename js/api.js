// Copyright (c) 2026 Janat Yasser. All rights reserved.
// The only way pages talk to data. In server mode it calls the PHP API in
// api/; in demo mode it calls DemoBackend, which has the same endpoints
// and rules. Pages can't tell the difference.

class ApiError extends Error {
    constructor(message, status) {
        super(message);
        this.status = status;
    }
}

const API = {
    mode: null,   // 'server' | 'demo', settled by detectMode()

    async detectMode() {
        if (CONFIG.MODE !== 'auto') return (this.mode = CONFIG.MODE);
        try {
            const res = await fetch(`${CONFIG.API_URL}/auth.php?action=check`, { credentials: 'same-origin' });
            const data = await res.json();   // PHP not running -> source code or 404 page -> not JSON
            this.mode = typeof data.authenticated === 'boolean' ? 'server' : 'demo';
        } catch {
            this.mode = 'demo';
        }
        return this.mode;
    },

    async request(path, body) {
        let result;
        if (this.mode === 'demo') {
            result = await DemoBackend.handle(path, body);
        } else {
            let res;
            try {
                res = await fetch(`${CONFIG.API_URL}/${path}`, {
                    method: body === undefined ? 'GET' : 'POST',
                    credentials: 'same-origin',
                    headers: body === undefined ? {} : { 'Content-Type': 'application/json' },
                    body: body === undefined ? undefined : JSON.stringify(body),
                });
            } catch {
                throw new ApiError("Can't reach the server. Check your connection and try again.", 0);
            }
            let data;
            try { data = await res.json(); } catch { data = { success: false, error: `The server sent an unexpected reply (${res.status})` }; }
            result = { status: res.status, ...data };
        }
        if (!result.success) {
            const err = new ApiError(result.error || 'Request failed', result.status);
            if (result.status === 401 && path !== 'auth.php?action=login') App.sessionExpired();
            throw err;
        }
        return result;
    },

    get(path) { return this.request(path).then((r) => r.data); },
    post(path, body = {}) { return this.request(path, body); },

    /** CSV exports: the browser downloads the PHP response directly; the demo builds the file itself. */
    async download(path) {
        if (this.mode === 'demo') {
            const r = await this.request(path);
            downloadText(r.file.name, r.file.csv);
            return;
        }
        const a = h('a', { href: `${CONFIG.API_URL}/${path}`, download: '' });
        document.body.appendChild(a);
        a.click();
        a.remove();
    },

    async uploadCsv(path, file) {
        if (this.mode === 'demo') return this.request(path, { csv: await file.text() });
        const form = new FormData();
        form.append('csv_file', file);
        const res = await fetch(`${CONFIG.API_URL}/${path}`, { method: 'POST', credentials: 'same-origin', body: form });
        const data = await res.json().catch(() => ({ success: false, error: 'Upload failed' }));
        if (!data.success) throw new ApiError(data.error || 'Upload failed', res.status);
        return data;
    },

    auth: {
        check: () => API.request('auth.php?action=check'),
        login: (email, password) => API.post('auth.php?action=login', { email, password }),
        logout: () => API.post('auth.php?action=logout'),
        register: (data) => API.post('auth.php?action=register', data),
        resetPassword: (userId) => API.post('auth.php?action=reset_password', { user_id: userId }),
        changePassword: (current, next) => API.post('auth.php?action=change_password', { current_password: current, new_password: next }),
    },
    teachers: {
        list: () => API.get('teachers.php?action=list'),
        remove: (id) => API.post('teachers.php?action=delete', { id }),
    },
    students: {
        list: () => API.get('students.php?action=list'),
        get: (id) => API.get(`students.php?action=get${id ? `&id=${id}` : ''}`),
        update: (data) => API.post('students.php?action=update', data),
        remove: (id) => API.post('students.php?action=delete', { id }),
        exportCsv: () => API.download('students.php?action=export_csv'),
        importCsv: (file) => API.uploadCsv('students.php?action=import_csv', file),
    },
    classes: {
        list: () => API.get('classes.php?action=list'),
        get: (id) => API.get(`classes.php?action=get&id=${id}`),
        create: (data) => API.post('classes.php?action=create', data),
        update: (data) => API.post('classes.php?action=update', data),
        remove: (id) => API.post('classes.php?action=delete', { id }),
        enroll: (classId, studentId) => API.post('classes.php?action=enroll', { class_id: classId, student_id: studentId }),
        unenroll: (classId, studentId) => API.post('classes.php?action=unenroll', { class_id: classId, student_id: studentId }),
    },
    attendance: {
        saveSession: (classId, date, marks) => API.post('attendance.php?action=save_session', { class_id: classId, date, marks }),
        forClass: (classId, date) => API.get(`attendance.php?action=get_class_attendance&class_id=${classId}${date ? `&date=${date}` : ''}`),
        forStudent: (studentId) => API.get(`attendance.php?action=get_student_attendance${studentId ? `&student_id=${studentId}` : ''}`),
        excuse: (id, notes) => API.post('attendance.php?action=excuse', { attendance_id: id, notes }),
        cancelSession: (classId, date) => API.post('attendance.php?action=cancel_session', { class_id: classId, date }),
        report: (classId, month) => API.download(`attendance.php?action=report&class_id=${classId}&month=${month}`),
        overview: () => API.get('attendance.php?action=overview'),
    },
};
