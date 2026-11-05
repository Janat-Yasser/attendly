// Copyright (c) 2026 Janat Yasser. All rights reserved.
const TeacherClassesPage = {
    render() {
        const container = Utils.createElement('div');
        const title = Utils.createElement('h1', 'mb-2', 'My Classes');
        const teacherData = DB.teachers.find(t => t.userId === STATE.currentUser.id);
        const teacherClasses = teacherData ? DB.classes.filter(c => c.teacherId === teacherData.id) : [];
        
        const grid = Utils.createElement('div', 'grid grid-2');
        teacherClasses.forEach(cls => {
            const card = Utils.createElement('div', 'class-card');
            card.innerHTML = `
                <h3 class="class-card-title">${Utils.escapeHtml(cls.name)}</h3>
                <p class="class-card-info">Students: ${cls.students.length}</p>
                <p class="class-card-info">Schedule: ${Utils.escapeHtml(cls.schedule || 'Not set')}</p>
            `;
            const btn = Utils.createElement('button', 'btn btn-primary mt-1', '📸 Take Attendance');
            btn.onclick = () => {
                STATE.selectedClass = cls;
                App.changeView('take-attendance');
            };
            card.appendChild(btn);
            grid.appendChild(card);
        });
        
        container.appendChild(title);
        container.appendChild(grid);
        return container;
    }
};

