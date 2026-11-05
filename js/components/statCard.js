// Copyright (c) 2026 Janat Yasser. All rights reserved.
// Stat Card Component
const StatCard = {
    create(icon, label, value, color) {
        const card = Utils.createElement('div', 'stat-card');
        
        const iconEl = Utils.createElement('div', `stat-icon ${color}`, icon);
        const labelEl = Utils.createElement('div', 'stat-label', label);
        const valueEl = Utils.createElement('div', 'stat-value', value.toString());
        
        card.appendChild(iconEl);
        card.appendChild(labelEl);
        card.appendChild(valueEl);
        
        return card;
    }
};