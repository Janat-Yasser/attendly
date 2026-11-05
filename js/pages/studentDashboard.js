// Copyright (c) 2026 Janat Yasser. All rights reserved.
const StudentDashboardPage = {
    render() {
        const container = Utils.createElement('div');
        const title = Utils.createElement('h1', 'mb-2', 'My Dashboard');
        
        const student = DB.students.find(s => s.userId === STATE.currentUser.id);
        const enrolledClasses = student ? DB.classes.filter(c => c.students.includes(student.id)) : [];
        
        const grid = Utils.createElement('div', 'grid grid-2');
        
        enrolledClasses.forEach(cls => {
            const records = DB.attendance.filter(a => a.classId === cls.id && a.studentId === student.id);
            const present = records.filter(r => r.status === 'present').length;
            const absent = records.filter(r => r.status === 'absent').length;
            const total = records.length;
            const percentage = total > 0 ? ((present / total) * 100).toFixed(1) : 0;
            const teacher = DB.teachers.find(t => t.id === cls.teacherId);
            
            const card = Utils.createElement('div', 'class-card');
            card.innerHTML = `
                <h3 class="class-card-title">${Utils.escapeHtml(cls.name)}</h3>
                <p class="class-card-info">Teacher: ${teacher ? Utils.escapeHtml(teacher.name) : 'Unknown'}</p>
                <p class="class-card-info">Schedule: ${Utils.escapeHtml(cls.schedule || 'Not set')}</p>
                <div class="dashboard-stats mt-1">
                    <div class="dashboard-stat">
                        <div class="dashboard-stat-label">Total</div>
                        <div class="dashboard-stat-value gray">${total}</div>
                    </div>
                    <div class="dashboard-stat">
                        <div class="dashboard-stat-label">Present</div>
                        <div class="dashboard-stat-value green">${present}</div>
                    </div>
                    <div class="dashboard-stat">
                        <div class="dashboard-stat-label">Absent</div>
                        <div class="dashboard-stat-value red">${absent}</div>
                    </div>
                    <div class="dashboard-stat">
                        <div class="dashboard-stat-label">Attendance</div>
                        <div class="dashboard-stat-value blue">${percentage}%</div>
                    </div>
                </div>
            `;
            
            if (percentage < 75) {
                const warning = Utils.createElement('div', 'alert alert-warning mt-1');
                warning.innerHTML = `
                    <strong>⚠️ Low Attendance Warning</strong><br>
                    <small>Your attendance is below 75%. Please improve to avoid being dropped.</small>
                `;
                card.appendChild(warning);
            }
            
            grid.appendChild(card);
        });
        
        container.appendChild(title);
        container.appendChild(grid);
        return container;
    }
};
