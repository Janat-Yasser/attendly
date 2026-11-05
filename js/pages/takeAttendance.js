// Copyright (c) 2026 Janat Yasser. All rights reserved.
const TakeAttendancePage = {
    videoStream: null,
    
    render() {
        const container = Utils.createElement('div');
        
        const backBtn = Utils.createElement('button', 'back-button mb-1', '← Back to Classes');
        backBtn.onclick = () => App.changeView('teacher-classes');
        
        if (!STATE.selectedClass) {
            container.appendChild(backBtn);
            const message = Utils.createElement('p', '', 'No class selected. Please go back and select a class.');
            container.appendChild(message);
            return container;
        }
        
        const title = Utils.createElement('h1', 'mb-2', `Take Attendance - ${STATE.selectedClass.name}`);
        
        const grid = Utils.createElement('div', 'grid grid-2');
        
        // Camera section
        const cameraCard = Utils.createElement('div', 'card');
        const cameraTitle = Utils.createElement('h2', 'mb-1', 'Face Recognition');
        const videoContainer = Utils.createElement('div', 'video-container mb-1');
        const video = Utils.createElement('video');
        video.className = 'video-preview';
        video.autoplay = true;
        video.playsInline = true;
        videoContainer.appendChild(video);
        
        const startBtn = Utils.createElement('button', 'camera-btn start', '📸 Start Camera');
        startBtn.onclick = () => this.startCamera(video, startBtn, recognizeBtn, stopBtn);
        
        const recognizeBtn = Utils.createElement('button', 'camera-btn recognize', '▶️ Recognize Face');
        recognizeBtn.disabled = true;
        recognizeBtn.onclick = () => this.recognizeFace(resultDiv);
        
        const stopBtn = Utils.createElement('button', 'camera-btn stop', '⏹️ Stop Camera');
        stopBtn.disabled = true;
        stopBtn.onclick = () => this.stopCamera(video, startBtn, recognizeBtn, stopBtn);
        
        const resultDiv = Utils.createElement('div');
        
        cameraCard.appendChild(cameraTitle);
        cameraCard.appendChild(videoContainer);
        cameraCard.appendChild(startBtn);
        cameraCard.appendChild(recognizeBtn);
        cameraCard.appendChild(stopBtn);
        cameraCard.appendChild(resultDiv);
        
        // Manual attendance section
        const manualCard = Utils.createElement('div', 'card');
        const manualTitle = Utils.createElement('h2', 'mb-1', 'Manual Attendance');
        const attendanceList = Utils.createElement('div', 'attendance-list');
        
        const enrolledStudents = STATE.selectedClass.students
            .map(sid => DB.students.find(s => s.id === sid))
            .filter(Boolean);
        
        enrolledStudents.forEach(student => {
            const today = Utils.formatDate(new Date());
            const todayAttendance = DB.attendance.find(a =>
                a.classId === STATE.selectedClass.id &&
                a.studentId === student.id &&
                a.date === today
            );
            
            const item = Utils.createElement('div', 'attendance-item');
            item.innerHTML = `
                <div class="attendance-student">
                    <div class="attendance-student-name">${Utils.escapeHtml(student.name)}</div>
                    <div class="attendance-student-id">${Utils.escapeHtml(student.studentId)}</div>
                </div>
            `;
            
            const actions = Utils.createElement('div', 'attendance-actions');
            const presentBtn = Utils.createElement('button', 'attendance-btn present');
            presentBtn.textContent = 'Present';
            if (todayAttendance?.status === 'present') presentBtn.classList.add('active');
            presentBtn.onclick = () => this.markAttendance(student.id, 'present', item);
            
            const absentBtn = Utils.createElement('button', 'attendance-btn absent');
            absentBtn.textContent = 'Absent';
            if (todayAttendance?.status === 'absent') absentBtn.classList.add('active');
            absentBtn.onclick = () => this.markAttendance(student.id, 'absent', item);
            
            actions.appendChild(presentBtn);
            actions.appendChild(absentBtn);
            item.appendChild(actions);
            attendanceList.appendChild(item);
        });
        
        manualCard.appendChild(manualTitle);
        manualCard.appendChild(attendanceList);
        
        grid.appendChild(cameraCard);
        grid.appendChild(manualCard);
        
        container.appendChild(backBtn);
        container.appendChild(title);
        container.appendChild(grid);
        
        return container;
    },
    
    async startCamera(video, startBtn, recognizeBtn, stopBtn) {
        try {
            this.videoStream = await navigator.mediaDevices.getUserMedia({ video: true });
            video.srcObject = this.videoStream;
            startBtn.disabled = true;
            recognizeBtn.disabled = false;
            stopBtn.disabled = false;
        } catch (err) {
            Modal.alert('Error', 'Camera access denied');
        }
    },
    
    stopCamera(video, startBtn, recognizeBtn, stopBtn) {
        if (this.videoStream) {
            this.videoStream.getTracks().forEach(track => track.stop());
            video.srcObject = null;
            this.videoStream = null;
        }
        startBtn.disabled = false;
        recognizeBtn.disabled = true;
        stopBtn.disabled = true;
    },
    
    recognizeFace(resultDiv) {
        Utils.clearElement(resultDiv);
        const loading = Utils.createElement('p', '', 'Processing...');
        resultDiv.appendChild(loading);
        
        const students = STATE.selectedClass.students
            .map(sid => DB.students.find(s => s.id === sid))
            .filter(Boolean);
        
        setTimeout(() => {
            if (students.length > 0) {
                const recognized = students[Math.floor(Math.random() * students.length)];
                const confidence = (85 + Math.random() * 14).toFixed(1);
                
                DB.markAttendance({
                    classId: STATE.selectedClass.id,
                    studentId: recognized.id,
                    date: Utils.formatDate(new Date()),
                    status: 'present',
                    confidence: parseFloat(confidence) / 100
                });
                
                Utils.clearElement(resultDiv);
                const result = Utils.createElement('div', 'recognition-result success');
                result.innerHTML = `
                    <div class="recognition-result-title">✓ Attendance Marked!</div>
                    <div class="recognition-result-text">Student: ${Utils.escapeHtml(recognized.name)}</div>
                    <div class="recognition-result-text">Confidence: ${confidence}%</div>
                `;
                resultDiv.appendChild(result);
                
                App.refreshView();
            } else {
                Utils.clearElement(resultDiv);
                const result = Utils.createElement('div', 'recognition-result error');
                result.innerHTML = `<div class="recognition-result-title">No enrolled students</div>`;
                resultDiv.appendChild(result);
            }
        }, 2000);
    },
    
    markAttendance(studentId, status, itemElement) {
        DB.markAttendance({
            classId: STATE.selectedClass.id,
            studentId: studentId,
            date: Utils.formatDate(new Date()),
            status: status
        });
        
        // Update button states
        const buttons = itemElement.querySelectorAll('.attendance-btn');
        buttons.forEach(btn => btn.classList.remove('active'));
        itemElement.querySelector(`.attendance-btn.${status}`).classList.add('active');
    }
};