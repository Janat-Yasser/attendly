// Copyright (c) 2026 Janat Yasser. All rights reserved.
// Sidebar Component
const Sidebar = {
    create(user, currentView, onViewChange, onLogout) {
        const sidebar = Utils.createElement('div', 'sidebar');
        
        // Header
        const header = Utils.createElement('div', 'sidebar-header');
        const brand = Utils.createElement('div', 'sidebar-brand');
        const logo = Utils.createElement('div', 'sidebar-logo', '📸');
        const titleWrap = Utils.createElement('div');
        const title = Utils.createElement('div', 'sidebar-title', 'F.A.R.C.E.');
        const role = Utils.createElement('div', 'sidebar-role', user.role.toUpperCase());
        
        titleWrap.appendChild(title);
        titleWrap.appendChild(role);
        brand.appendChild(logo);
        brand.appendChild(titleWrap);
        header.appendChild(brand);
        
        // Navigation
        const nav = Utils.createElement('div', 'sidebar-nav');
        
        const menuItems = {
            admin: [
                { id: 'dashboard', icon: '🏠', label: 'Dashboard' },
                { id: 'students', icon: '👥', label: 'Students' },
                { id: 'teachers', icon: '👨‍🏫', label: 'Teachers' },
                { id: 'classes', icon: '📚', label: 'Classes' }
            ],
            teacher: [
                { id: 'teacher-classes', icon: '📚', label: 'My Classes' },
                { id: 'take-attendance', icon: '📸', label: 'Take Attendance' }
            ],
            student: [
                { id: 'student-dashboard', icon: '🏠', label: 'Dashboard' },
                { id: 'my-attendance', icon: '📅', label: 'My Attendance' }
            ]
        };
        
        const items = menuItems[user.role] || [];
        
        items.forEach(item => {
            const btn = Utils.createElement('button', 'sidebar-item');
            if (currentView === item.id) {
                btn.classList.add('active');
            }
            
            const icon = Utils.createElement('span', 'icon', item.icon);
            const label = Utils.createElement('span', '', item.label);
            
            btn.appendChild(icon);
            btn.appendChild(label);
            btn.onclick = () => onViewChange(item.id);
            
            nav.appendChild(btn);
        });
        
        // Footer
        const footer = Utils.createElement('div', 'sidebar-footer');
        const userInfo = Utils.createElement('div', 'sidebar-user');
        const userName = Utils.createElement('div', 'sidebar-user-name', user.name);
        const userEmail = Utils.createElement('div', 'sidebar-user-email', user.email);
        
        userInfo.appendChild(userName);
        userInfo.appendChild(userEmail);
        
        const logoutBtn = Utils.createElement('button', 'sidebar-logout');
        const logoutIcon = Utils.createElement('span', 'icon', '🚪');
        const logoutText = Utils.createElement('span', '', 'Logout');
        logoutBtn.appendChild(logoutIcon);
        logoutBtn.appendChild(logoutText);
        logoutBtn.onclick = onLogout;
        
        footer.appendChild(userInfo);
        footer.appendChild(logoutBtn);
        
        // Assemble
        sidebar.appendChild(header);
        sidebar.appendChild(nav);
        sidebar.appendChild(footer);
        
        return sidebar;
    }
};