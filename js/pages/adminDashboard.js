// Copyright (c) 2026 Janat Yasser. All rights reserved.
// Admin Dashboard
const AdminDashboard = {
    render() {
        const container = Utils.createElement('div');
        
        const title = Utils.createElement('h1', 'mb-2', 'Dashboard');
        
        // Stats grid
        const statsGrid = Utils.createElement('div', 'grid grid-4 mb-2');
        
        const stats = {
            students: DB.students.length,
            teachers: DB.teachers.length,
            classes: DB.classes.length,
            attendance: DB.attendance.length
        };
        
        statsGrid.appendChild(StatCard.create('👥', 'Total Students', stats.students, 'blue'));
        statsGrid.appendChild(StatCard.create('👨‍🏫', 'Total Teachers', stats.teachers, 'green'));
        statsGrid.appendChild(StatCard.create('📚', 'Active Classes', stats.classes, 'purple'));
        statsGrid.appendChild(StatCard.create('✓', 'Attendance Records', stats.attendance, 'orange'));
        
        // Overview card
        const overviewCard = Utils.createElement('div', 'card');
        const overviewTitle = Utils.createElement('h2', 'mb-1', 'System Overview');
        const overviewText1 = Utils.createElement('p', '', 'Welcome to F.A.R.C.E. - Your enterprise attendance management solution.');
        const overviewText2 = Utils.createElement('p', '', 'Use the sidebar to manage students, teachers, and classes.');
        
        overviewCard.appendChild(overviewTitle);
        overviewCard.appendChild(overviewText1);
        overviewCard.appendChild(overviewText2);
        
        container.appendChild(title);
        container.appendChild(statsGrid);
        container.appendChild(overviewCard);
        
        return container;
    }
};