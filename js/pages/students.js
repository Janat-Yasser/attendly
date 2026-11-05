// Copyright (c) 2026 Janat Yasser. All rights reserved.
// Students Management Page
const StudentsPage = {
    render() {
        const container = Utils.createElement('div');
        
        const header = Utils.createElement('div', 'flex-between mb-2');
        const title = Utils.createElement('h1', '', 'Students');
        const addBtn = Utils.createElement('button', 'btn btn-primary', '➕ Add Student');
        addBtn.onclick = () => this.showAddModal();
        
        header.appendChild(title);
        header.appendChild(addBtn);
        
        const tableCard = Utils.createElement('div', 'card');
        const table = this.createTable();
        tableCard.appendChild(table);
        
        container.appendChild(header);
        container.appendChild(tableCard);
        
        return container;
    },
    
    createTable() {
        const table = Utils.createElement('table');
        
        // Header
        const thead = Utils.createElement('thead');
        const headerRow = Utils.createElement('tr');
        ['Student ID', 'Name', 'Email', 'Face Registered', 'Actions'].forEach(text => {
            const th = Utils.createElement('th', '', text);
            headerRow.appendChild(th);
        });
        thead.appendChild(headerRow);
        
        // Body
        const tbody = Utils.createElement('tbody');
        
        DB.students.forEach(student => {
            const row = Utils.createElement('tr');
            
            const idCell = Utils.createElement('td', '', student.studentId);
            const nameCell = Utils.createElement('td', '', student.name);
            const emailCell = Utils.createElement('td', '', student.email);
            
            const faceCell = Utils.createElement('td');
            const faceBadge = Utils.createElement('span', student.faceData ? 'badge badge-success' : 'badge');
            faceBadge.textContent = student.faceData ? '✓ Yes' : '✗ No';
            faceCell.appendChild(faceBadge);
            
            const actionsCell = Utils.createElement('td');
            const deleteBtn = Utils.createElement('button', 'btn btn-danger btn-small', '🗑️ Delete');
            deleteBtn.onclick = () => this.deleteStudent(student.id);
            actionsCell.appendChild(deleteBtn);
            
            row.appendChild(idCell);
            row.appendChild(nameCell);
            row.appendChild(emailCell);
            row.appendChild(faceCell);
            row.appendChild(actionsCell);
            
            tbody.appendChild(row);
        });
        
        table.appendChild(thead);
        table.appendChild(tbody);
        
        return table;
    },
    
    showAddModal() {
        const form = Utils.createElement('form');
        form.onsubmit = async (e) => {
            e.preventDefault();
            await this.addStudent({
                studentId: studentIdInput.value,
                name: nameInput.value,
                email: emailInput.value
            });
            modal.remove();
            App.refreshView();
        };
        
        const studentIdGroup = Utils.createElement('div', 'form-group');
        const studentIdLabel = Utils.createElement('label', 'form-label', 'Student ID');
        const studentIdInput = Utils.createElement('input', 'form-input');
        studentIdInput.required = true;
        studentIdGroup.appendChild(studentIdLabel);
        studentIdGroup.appendChild(studentIdInput);
        
        const nameGroup = Utils.createElement('div', 'form-group');
        const nameLabel = Utils.createElement('label', 'form-label', 'Full Name');
        const nameInput = Utils.createElement('input', 'form-input');
        nameInput.required = true;
        nameGroup.appendChild(nameLabel);
        nameGroup.appendChild(nameInput);
        
        const emailGroup = Utils.createElement('div', 'form-group');
        const emailLabel = Utils.createElement('label', 'form-label', 'Email');
        const emailInput = Utils.createElement('input', 'form-input');
        emailInput.type = 'email';
        emailInput.required = true;
        emailGroup.appendChild(emailLabel);
        emailGroup.appendChild(emailInput);
        
        const submitBtn = Utils.createElement('button', 'btn btn-primary', 'Add Student');
        submitBtn.type = 'submit';
        submitBtn.style.width = '100%';
        
        form.appendChild(studentIdGroup);
        form.appendChild(nameGroup);
        form.appendChild(emailGroup);
        form.appendChild(submitBtn);
        
        const modal = Modal.create('Add New Student', form);
    },
    
    async addStudent(data) {
        try {
            await API.students.create(data);
            Modal.alert('Success', 'Student added successfully!');
        } catch (error) {
            Modal.alert('Error', error.message);
        }
    },
    
    deleteStudent(id) {
        Modal.confirm('Delete Student', 'Are you sure you want to delete this student?', async () => {
            try {
                await API.students.delete(id);
                App.refreshView();
            } catch (error) {
                Modal.alert('Error', error.message);
            }
        });
    }
};