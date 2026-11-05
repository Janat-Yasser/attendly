// Copyright (c) 2026 Janat Yasser. All rights reserved.
// Main Application
const App = {
    container: null,
    
    init() {
        this.container = document.getElementById('app');
        this.render();
    },
    
    render() {
        Utils.clearElement(this.container);
        
        if (!STATE.currentUser) {
            const loginPage = LoginPage.render(
                (email, password) => this.handleLogin(email, password),
                this.loginError
            );
            this.container.appendChild(loginPage);
            return;
        }
        
        // Create app layout with sidebar and main content
        const appContainer = Utils.createElement('div', 'app-container');
        
        const sidebar = Sidebar.create(
            STATE.currentUser,
            STATE.currentView,
            (view) => this.changeView(view),
            () => this.handleLogout()
        );
        
        const mainContent = Utils.createElement('div', 'main-content');
        const page = this.renderPage(STATE.currentView);
        mainContent.appendChild(page);
        
        appContainer.appendChild(sidebar);
        appContainer.appendChild(mainContent);
        
        this.container.appendChild(appContainer);
    },
    
    renderPage(view) {
        switch (view) {
            case 'dashboard':
                return AdminDashboard.render();
            case 'students':
                return StudentsPage.render();
            case 'teachers':
                return TeachersPage.render();
            case 'classes':
                return ClassesPage.render();
            case 'teacher-classes':
                return TeacherClassesPage.render();
            case 'take-attendance':
                return TakeAttendancePage.render();
            case 'student-dashboard':
                return StudentDashboardPage.render();
            case 'my-attendance':
                return StudentAttendancePage.render();
            default:
                return AdminDashboard.render();
        }
    },
    
    async handleLogin(email, password) {
        try {
            const response = await API.auth.login(email, password);
            if (response.error) {
                this.loginError = response.error;
                this.render();
                return;
            }
            
            if (response.success) {
                STATE.currentUser = response.data;
                STATE.currentView = this.getDefaultView(response.data.role);
                this.loginError = '';
                this.render();
            }
        } catch (error) {
            this.loginError = error.message;
            this.render();
        }
    },
    
    async handleLogout() {
        await API.auth.logout();
        STATE.currentUser = null;
        STATE.currentView = 'login';
        this.render();
    },
    
    changeView(view) {
        STATE.currentView = view;
        this.render();
    },
    
    refreshView() {
        this.render();
    },
    
    getDefaultView(role) {
        switch (role) {
            case 'admin':
                return 'dashboard';
            case 'teacher':
                return 'teacher-classes';
            case 'student':
                return 'student-dashboard';
            default:
                return 'dashboard';
        }
    }
};

// Initialize app when DOM is ready
document.addEventListener('DOMContentLoaded', () => {
    App.init();
});