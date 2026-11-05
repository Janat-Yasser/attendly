// Copyright (c) 2026 Janat Yasser. All rights reserved.
// Modal Component
const Modal = {
    create(title, content, onClose) {
        const overlay = Utils.createElement('div', 'modal-overlay');
        const modalContent = Utils.createElement('div', 'modal-content');
        
        // Header
        const header = Utils.createElement('div', 'modal-header');
        const titleEl = Utils.createElement('h2', 'modal-title', title);
        const closeBtn = Utils.createElement('button', 'modal-close', '×');
        
        closeBtn.onclick = () => {
            overlay.remove();
            if (onClose) onClose();
        };
        
        header.appendChild(titleEl);
        header.appendChild(closeBtn);
        
        // Body
        const body = Utils.createElement('div', 'modal-body');
        if (typeof content === 'string') {
            body.innerHTML = content;
        } else {
            body.appendChild(content);
        }
        
        modalContent.appendChild(header);
        modalContent.appendChild(body);
        overlay.appendChild(modalContent);
        
        // Close on overlay click
        overlay.onclick = (e) => {
            if (e.target === overlay) {
                overlay.remove();
                if (onClose) onClose();
            }
        };
        
        document.body.appendChild(overlay);
        return overlay;
    },
    
    confirm(title, message, onConfirm) {
        const content = Utils.createElement('div');
        const text = Utils.createElement('p', 'mb-2', message);
        
        const actions = Utils.createElement('div', 'flex gap-1');
        const confirmBtn = Utils.createElement('button', 'btn btn-danger', 'Confirm');
        const cancelBtn = Utils.createElement('button', 'btn btn-secondary', 'Cancel');
        
        let modal;
        
        confirmBtn.onclick = () => {
            modal.remove();
            if (onConfirm) onConfirm();
        };
        
        cancelBtn.onclick = () => {
            modal.remove();
        };
        
        actions.appendChild(confirmBtn);
        actions.appendChild(cancelBtn);
        
        content.appendChild(text);
        content.appendChild(actions);
        
        modal = this.create(title, content);
        return modal;
    },
    
    alert(title, message) {
        const content = Utils.createElement('div');
        const text = Utils.createElement('p', 'mb-2', message);
        
        const okBtn = Utils.createElement('button', 'btn btn-primary', 'OK');
        
        let modal;
        
        okBtn.onclick = () => {
            modal.remove();
        };
        
        content.appendChild(text);
        content.appendChild(okBtn);
        
        modal = this.create(title, content);
        return modal;
    }
};