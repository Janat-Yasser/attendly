// Copyright (c) 2026 Janat Yasser. All rights reserved.
const ClassesPage = {
    render() {
        const container = Utils.createElement('div');
        const header = Utils.createElement('div', 'flex-between mb-2');
        const title = Utils.createElement('h1', '', 'Classes');
        const addBtn = Utils.createElement('button', 'btn btn-primary', '➕ Create Class');
        addBtn.onclick = () => this.showAddModal();
        header.appendChild(title);
        header.appendChild(addBtn);
        
        const grid = Utils.createElement('div', 'grid grid-2');
        DB.classes.forEach(cls => {
            const card = Utils.createElement('div', 'class-card');
            const teacher = DB.teachers.find(t => t.id === cls.teacherId);
            card.innerHTML = `
                <div class="class-card-header">
                    <h3 class="class-card-title">${Utils.escapeHtml(cls.name)}</h3>
                    <p class="class-card-info">Teacher: ${teacher ? Utils.escapeHtml(teacher.name) : 'Unknown'}</p>
                    <p class="class-card-info">Schedule: ${Utils.escapeHtml(cls.schedule || 'Not set')}</p>
                    <p class="class-card-info">Students: ${cls.students.length}</p>
                    <p class="class-card-info">Absence Limit: ${cls.absenceLimit}%</p>
                </div>
            `;
            grid.appendChild(card);
        });
        
        container.appendChild(header);
        container.appendChild(grid);
        return container;
    },
    
    showAddModal() {
        const form = Utils.createElement('form');
        let teacherOptions = '<option value="">Select Teacher</option>';
        DB.teachers.forEach(t => {
            teacherOptions += `<option value="${t.id}">${Utils.escapeHtml(t.name)}</option>`;
        });
        
        form.innerHTML = `
            <div class="form-group">
                <label class="form-label">Class Name</label>
                <input type="text" id="class-name" class="form-input" required>
            </div>
            <div class="form-group">
                <label class="form-label">Teacher</label>
                <select id="class-teacher" class="form-select" required>${teacherOptions}</select>
            </div>
            <div class="form-group">
                <label class="form-label">Schedule</label>
                <input type="text" id="class-schedule" class="form-input" placeholder="e.g., Mon/Wed 3-5 PM">
            </div>
            <div class="form-group">
                <label class="form-label">Absence Limit (%)</label>
                <input type="number" id="class-limit" class="form-input" value="25" required>
            </div>
            <button type="submit" class="btn btn-primary" style="width:100%">Create Class</button>
        `;
        form.onsubmit = (e) => {
            e.preventDefault();
            DB.createClass({
                name: form.querySelector('#class-name').value,
                teacherId: form.querySelector('#class-teacher').value,
                schedule: form.querySelector('#class-schedule').value,
                absenceLimit: parseInt(form.querySelector('#class-limit').value)
            });
            modal.remove();
            App.refreshView();
        };
        const modal = Modal.create('Create Class', form);
    }
};
