// Copyright (c) 2026 Janat Yasser. All rights reserved.

const TeachersPage = {
    render() {
        const container = Utils.createElement('div');
        const header = Utils.createElement('div', 'flex-between mb-2');
        const title = Utils.createElement('h1', '', 'Teachers');
        const addBtn = Utils.createElement('button', 'btn btn-primary', '➕ Add Teacher');
        addBtn.onclick = () => this.showAddModal();
        header.appendChild(title);
        header.appendChild(addBtn);
        
        const card = Utils.createElement('div', 'card');
        const table = Utils.createElement('table');
        const thead = Utils.createElement('thead');
        const headerRow = Utils.createElement('tr');
        ['Name', 'Email', 'Department', 'Classes'].forEach(text => {
            const th = Utils.createElement('th', '', text);
            headerRow.appendChild(th);
        });
        thead.appendChild(headerRow);
        
        const tbody = Utils.createElement('tbody');
        DB.teachers.forEach(teacher => {
            const row = Utils.createElement('tr');
            const classCount = DB.classes.filter(c => c.teacherId === teacher.id).length;
            [teacher.name, teacher.email, teacher.department || '-', classCount].forEach(text => {
                const td = Utils.createElement('td', '', String(text));
                row.appendChild(td);
            });
            tbody.appendChild(row);
        });
        
        table.appendChild(thead);
        table.appendChild(tbody);
        card.appendChild(table);
        
        container.appendChild(header);
        container.appendChild(card);
        return container;
    },
    
    showAddModal() {
        const form = Utils.createElement('form');
        form.innerHTML = `
            <div class="form-group">
                <label class="form-label">Full Name</label>
                <input type="text" id="teacher-name" class="form-input" required>
            </div>
            <div class="form-group">
                <label class="form-label">Email</label>
                <input type="email" id="teacher-email" class="form-input" required>
            </div>
            <div class="form-group">
                <label class="form-label">Department</label>
                <input type="text" id="teacher-dept" class="form-input">
            </div>
            <button type="submit" class="btn btn-primary" style="width:100%">Add Teacher</button>
        `;
        form.onsubmit = (e) => {
            e.preventDefault();
            const user = DB.createUser({
                email: form.querySelector('#teacher-email').value,
                password: 'teacher123',
                role: 'teacher',
                name: form.querySelector('#teacher-name').value
            });
            DB.createTeacher({
                userId: user.id,
                name: form.querySelector('#teacher-name').value,
                email: form.querySelector('#teacher-email').value,
                department: form.querySelector('#teacher-dept').value
            });
            modal.remove();
            App.refreshView();
        };
        const modal = Modal.create('Add New Teacher', form);
    }
};