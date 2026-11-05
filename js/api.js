// Copyright (c) 2026 Janat Yasser. All rights reserved.
// API Handler - Switches between localStorage and PHP backend
const API = {
    async call(endpoint, options = {}) {
        if (CONFIG.USE_LOCAL_STORAGE) {
            // Use local storage instead of backend
            return this.handleLocalRequest(endpoint, options);
        }
        
        // Use PHP backend
        const response = await fetch(`${CONFIG.API_URL}/${endpoint}`, {
            credentials: 'include',
            headers: {
                'Content-Type': 'application/json',
                ...options.headers
            },
            ...options
        });
        
        const data = await response.json();
        
        if (!response.ok) {
            throw new Error(data.error || 'API request failed');
        }
        
        return data;
    },
    
    handleLocalRequest(endpoint, options) {
        // Simulate API calls with localStorage
        const [resource, action] = endpoint.split('?');
        const params = new URLSearchParams(action);
        const actionName = params.get('action');
        
        // Simulate network delay
        return new Promise((resolve) => {
            setTimeout(() => {
                try {
                    const result = this.localHandlers[resource]?.[actionName]?.(options, params);
                    resolve(result || { success: true });
                } catch (error) {
                    resolve({ error: error.message });
                }
            }, 300);
        });
    },
    
    localHandlers: {
        'auth.php': {
            login(options) {
                const data = JSON.parse(options.body);
                const user = DB.authenticateUser(data.email, data.password);
                if (!user) {
                    return { error: 'Invalid credentials' };
                }
                STATE.currentUser = user;
                return {
                    success: true,
                    data: user
                };
            },
            
            logout() {
                STATE.currentUser = null;
                return { success: true };
            },
            
            check() {
                if (STATE.currentUser) {
                    return {
                        authenticated: true,
                        user: STATE.currentUser
                    };
                }
                return { authenticated: false };
            }
        },
        
        'students.php': {
            list() {
                return { success: true, data: DB.students };
            },
            
            get(options, params) {
                const id = params.get('id');
                const student = DB.students.find(s => s.id === id);
                if (!student) {
                    return { error: 'Student not found' };
                }
                return { success: true, data: student };
            },
            
            create(options) {
                const data = JSON.parse(options.body);
                const user = DB.createUser({
                    email: data.email,
                    password: 'student123',
                    role: 'student',
                    name: data.name
                });
                const student = DB.createStudent({
                    userId: user.id,
                    name: data.name,
                    email: data.email,
                    studentId: data.studentId
                });
                return {
                    success: true,
                    data: student,
                    message: 'Student created successfully'
                };
            },
            
            delete(options) {
                const data = JSON.parse(options.body);
                DB.deleteStudent(data.id);
                return {
                    success: true,
                    message: 'Student deleted successfully'
                };
            }
        },
        
        'classes.php': {
            list() {
                return { success: true, data: DB.classes };
            },
            
            create(options) {
                const data = JSON.parse(options.body);
                const cls = DB.createClass(data);
                return {
                    success: true,
                    data: cls,
                    message: 'Class created successfully'
                };
            },
            
            enroll(options) {
                const data = JSON.parse(options.body);
                DB.enrollStudent(data.class_id, data.student_id);
                return {
                    success: true,
                    message: 'Student enrolled successfully'
                };
            }
        },
        
        'attendance.php': {
            mark(options) {
                const data = JSON.parse(options.body);
                DB.markAttendance(data);
                return {
                    success: true,
                    message: 'Attendance marked successfully'
                };
            },
            
            get_class_attendance(options, params) {
                const classId = params.get('class_id');
                const records = DB.getAttendanceByClass(classId);
                return { success: true, data: records };
            },
            
            get_student_attendance(options, params) {
                const studentId = params.get('student_id');
                const records = DB.getAttendanceByStudent(studentId);
                return { success: true, data: records };
            }
        }
    },
    
    // Convenience methods
    auth: {
        login: (email, password) => API.call('auth.php?action=login', {
            method: 'POST',
            body: JSON.stringify({ email, password })
        }),
        
        logout: () => API.call('auth.php?action=logout'),
        
        check: () => API.call('auth.php?action=check')
    },
    
    students: {
        list: () => API.call('students.php?action=list'),
        
        create: (data) => API.call('students.php?action=create', {
            method: 'POST',
            body: JSON.stringify(data)
        }),
        
        delete: (id) => API.call('students.php?action=delete', {
            method: 'POST',
            body: JSON.stringify({ id })
        })
    },
    
    teachers: {
        create: (data) => API.call('auth.php?action=register', {
            method: 'POST',
            body: JSON.stringify({ ...data, role: 'teacher' })
        })
    },
    
    classes: {
        list: () => API.call('classes.php?action=list'),
        
        create: (data) => API.call('classes.php?action=create', {
            method: 'POST',
            body: JSON.stringify(data)
        }),
        
        enroll: (classId, studentId) => API.call('classes.php?action=enroll', {
            method: 'POST',
            body: JSON.stringify({ class_id: classId, student_id: studentId })
        })
    },
    
    attendance: {
        mark: (data) => API.call('attendance.php?action=mark', {
            method: 'POST',
            body: JSON.stringify(data)
        }),
        
        getClassAttendance: (classId) => API.call(`attendance.php?action=get_class_attendance&class_id=${classId}`),
        
        getStudentAttendance: (studentId) => API.call(`attendance.php?action=get_student_attendance&student_id=${studentId}`)
    }
};