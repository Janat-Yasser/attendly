// Copyright (c) 2026 Janat Yasser. All rights reserved.
// F.A.R.C.E. System Configuration
const CONFIG = {
    API_URL: window.location.origin + '/farce/api',
    USE_LOCAL_STORAGE: true, // Set to false to use PHP backend
    FACE_CONFIDENCE_THRESHOLD: 0.75,
    SESSION_TIMEOUT: 3600000, // 1 hour in milliseconds
};

// Global state
const STATE = {
    currentUser: null,
    currentView: 'login',
    selectedClass: null,
};

// Helper functions
const Utils = {
    formatDate(date) {
        if (!date) return '';
        const d = new Date(date);
        return d.toISOString().split('T')[0];
    },
    
    formatPercentage(value) {
        return parseFloat(value).toFixed(1) + '%';
    },
    
    createElement(tag, className, text) {
        const el = document.createElement(tag);
        if (className) el.className = className;
        if (text) el.textContent = text;
        return el;
    },
    
    clearElement(element) {
        while (element.firstChild) {
            element.removeChild(element.firstChild);
        }
    },
    
    showLoading(container) {
        Utils.clearElement(container);
        const loading = Utils.createElement('div', 'loading-container');
        const loader = Utils.createElement('div', 'loader');
        loading.appendChild(loader);
        container.appendChild(loading);
    },
    
    escapeHtml(text) {
        const div = document.createElement('div');
        div.textContent = text;
        return div.innerHTML;
    }
};