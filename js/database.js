// Copyright (c) 2026 Janat Yasser. All rights reserved.
// Local Storage Database (for demo without backend)
const DB = {
    users: [],
    students: [],
    teachers: [],
    classes: [],
    attendance: [],
    
    init() {
        if (!CONFIG.USE_LOCAL_STORAGE) return;
        
        const stored = localStorage.getItem('farce_db');
        if (stored) {
            const data = JSON.parse(stored);
            this.users = data.users || [];
            this.students = data.students || [];
            this.teachers = data.teachers || [];
            this.classes = data.classes || [];
            this.attendance = data.attendance || [];
        } else {
            // Create default admin
            this.users = [{
                id: 'admin1',
                email: 'admin@farce.edu',
                password: 'admin123',
                role: 'admin',
                name: 'System Admin'
            }];
            this.save();
        }
    },
    
    save() {
        if (!CONFIG.USE_LOCAL_STORAGE) return;
        
        localStorage.setItem('farce_db', JSON.stringify({
            users: this.users,
            students: this.students,
            teachers: this.teachers,
            classes: this.classes,
            attendance: this.attendance
        }));
    },
    
    createUser(userData) {
        const user = { id: 'u' + Date.now(), ...userData };
        this.users.push(user);
        this.save();
        return user;
    },
    
    authenticateUser(email, password) {
        return this.users.find(u => u.email === email && u.password === password);
    },
    
    createStudent(data) {
        const student = { id: 's' + Date.now(), ...data, faceData: null };
        this.students.push(student);
        this.save();
        return student;
    },
    
    updateStudent(id, data) {
        const idx = this.students.findIndex(s => s.id === id);
        if (idx !== -1) {
            this.students[idx] = { ...this.students[idx], ...data };
            this.save();
        }
    },
    
    deleteStudent(id) {
        this.students = this.students.filter(s => s.id !== id);
        this.save();
    },
    
    createTeacher(data) {
        const teacher = { id: 't' + Date.now(), ...data };
        this.teachers.push(teacher);
        this.save();
        return teacher;
    },
    
    createClass(data) {
        const cls = {
            id: 'c' + Date.now(),
            ...data,
            students: [],
            createdAt: new Date().toISOString()
        };
        this.classes.push(cls);
        this.save();
        return cls;
    },
    
    updateClass(id, data) {
        const idx = this.classes.findIndex(c => c.id === id);
        if (idx !== -1) {
            this.classes[idx] = { ...this.classes[idx], ...data };
            this.save();
        }
    },
    
    deleteClass(id) {
        this.classes = this.classes.filter(c => c.id !== id);
        this.attendance = this.attendance.filter(a => a.classId !== id);
        this.save();
    },
    
    enrollStudent(classId, studentId) {
        const cls = this.classes.find(c => c.id === classId);
        if (cls && !cls.students.includes(studentId)) {
            cls.students.push(studentId);
            this.save();
        }
    },
    
    markAttendance(data) {
        const existing = this.attendance.find(a =>
            a.classId === data.classId &&
            a.studentId === data.studentId &&
            a.date === data.date
        );
        
        if (existing) {
            existing.status = data.status;
            existing.confidence = data.confidence;
        } else {
            this.attendance.push({
                id: 'a' + Date.now(),
                ...data,
                timestamp: new Date().toISOString()
            });
        }
        this.save();
    },
    
    getAttendanceByClass(classId) {
        return this.attendance.filter(a => a.classId === classId);
    },
    
    getAttendanceByStudent(studentId) {
        return this.attendance.filter(a => a.studentId === studentId);
    }
};

// Initialize database
DB.init();