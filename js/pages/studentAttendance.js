// Copyright (c) 2026 Janat Yasser. All rights reserved.
const StudentAttendancePage = {
    render() {
        const container = Utils.createElement('div');
        const title = Utils.createElement('h1', 'mb-2', 'My Attendance');
        
        const student = DB.students.find(s => s.userId === STATE.currentUser.id);
        const records = student ? DB.attendance.filter(a => a.studentId === student.id) : [];
        
        const card = Utils.createElement('div', 'card');
        const table = Utils.createElement('table');
        
        const thead = Utils.createElement('thead');
        const headerRow = Utils.createElement('tr');
        ['Date', 'Class', 'Status'].forEach(text => {
            const th = Utils.createElement('th', '', text);
            headerRow.appendChild(th);
        });
        thead.appendChild(headerRow);
        
        const tbody = Utils.createElement('tbody');
        records.sort((a, b) => new Date(b.date) - new Date(a.date)).forEach(record => {
            const cls = DB.classes.find(c => c.id === record.classId);
            const row = Utils.createElement('tr');
            
            const dateCell = Utils.createElement('td', '', record.date);
            const classCell = Utils.createElement('td', '', cls ? cls.name : 'Unknown');
            const statusCell = Utils.createElement('td');
            
            const badge = Utils.createElement('span', `badge ${
                record.status === 'present' ? 'badge-success' :
                record.status === 'excused' ? 'badge-info' :
                'badge-danger'
            }`, record.status.toUpperCase());
            statusCell.appendChild(badge);
            
            row.appendChild(dateCell);
            row.appendChild(classCell);
            row.appendChild(statusCell);
            tbody.appendChild(row);
        });
        
        table.appendChild(thead);
        table.appendChild(tbody);
        card.appendChild(table);
        
        container.appendChild(title);
        container.appendChild(card);
        return container;
    }
};
