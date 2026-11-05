// Copyright (c) 2026 Janat Yasser. All rights reserved.
// Login Page
const LoginPage = {
    render(onLogin, error = '') {
        const container = Utils.createElement('div', 'login-container');
        const card = Utils.createElement('div', 'login-card');
        
        // Header
        const header = Utils.createElement('div', 'login-header');
        const logo = Utils.createElement('div', 'login-logo', '📸');
        const title = Utils.createElement('h1', 'login-title', 'F.A.R.C.E.');
        const subtitle = Utils.createElement('p', 'login-subtitle', 'Facial Attendance Recognition for Chronic Excuse-makers');
        
        header.appendChild(logo);
        header.appendChild(title);
        header.appendChild(subtitle);
        
        // Error message
        if (error) {
            const alert = Utils.createElement('div', 'alert alert-error', error);
            card.appendChild(alert);
        }
        
        // Form
        const form = Utils.createElement('form');
        form.onsubmit = (e) => {
            e.preventDefault();
            const email = emailInput.value;
            const password = passwordInput.value;
            onLogin(email, password);
        };
        
        const emailGroup = Utils.createElement('div', 'form-group');
        const emailLabel = Utils.createElement('label', 'form-label', 'Email');
        const emailInput = Utils.createElement('input', 'form-input');
        emailInput.type = 'email';
        emailInput.placeholder = 'you@example.com';
        emailInput.required = true;
        
        emailGroup.appendChild(emailLabel);
        emailGroup.appendChild(emailInput);
        
        const passwordGroup = Utils.createElement('div', 'form-group');
        const passwordLabel = Utils.createElement('label', 'form-label', 'Password');
        const passwordInput = Utils.createElement('input', 'form-input');
        passwordInput.type = 'password';
        passwordInput.placeholder = '••••••••';
        passwordInput.required = true;
        
        passwordGroup.appendChild(passwordLabel);
        passwordGroup.appendChild(passwordInput);
        
        const submitBtn = Utils.createElement('button', 'btn btn-primary');
        submitBtn.type = 'submit';
        submitBtn.textContent = 'Sign In';
        submitBtn.style.width = '100%';
        
        form.appendChild(emailGroup);
        form.appendChild(passwordGroup);
        form.appendChild(submitBtn);
        
        // Demo credentials
        const demo = Utils.createElement('div', 'login-demo');
        const demoTitle = Utils.createElement('p');
        demoTitle.innerHTML = '<strong>Demo Credentials:</strong>';
        const demoInfo = Utils.createElement('p', '', 'Admin: admin@farce.edu / admin123');
        
        demo.appendChild(demoTitle);
        demo.appendChild(demoInfo);
        
        // Assemble
        card.appendChild(header);
        card.appendChild(form);
        card.appendChild(demo);
        
        container.appendChild(card);
        
        return container;
    }
};