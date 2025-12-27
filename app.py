"""
Enhanced Face Recognition Attendance System
Features: Multi-role auth, MongoDB, Email notifications, Class management
"""

from flask import Flask, render_template, request, jsonify, send_file, session
from flask_cors import CORS
from pymongo import MongoClient
from datetime import datetime, timedelta
from werkzeug.security import generate_password_hash, check_password_hash
import face_recognition
import numpy as np
import cv2
import base64
import os
import io
import csv
from functools import wraps
import smtplib
from email.mime.text import MIMEText
from email.mime.multipart import MIMEMultipart
from bson.objectid import ObjectId
import json

app = Flask(__name__)
app.secret_key = 'your-secret-key-change-this-in-production'
CORS(app)

# Configuration
BASE_DIR = os.path.dirname(os.path.abspath(__file__))
DATA_DIR = os.path.join(BASE_DIR, 'data')
ENCODINGS_DIR = os.path.join(DATA_DIR, 'encodings')
PHOTOS_DIR = os.path.join(DATA_DIR, 'photos')

os.makedirs(ENCODINGS_DIR, exist_ok=True)
os.makedirs(PHOTOS_DIR, exist_ok=True)

# MongoDB Configuration
MONGO_URI = "mongodb://localhost:27017/Prexio"  # Change if using cloud MongoDB
client = MongoClient(MONGO_URI)
db = client['prexio']

# Collections
users_collection = db['users']
students_collection = db['students']
teachers_collection = db['teachers']
classes_collection = db['classes']
attendance_collection = db['attendance']
schedules_collection = db['schedules']

# Email Configuration (Gmail example - configure your SMTP)
EMAIL_CONFIG = {
    'smtp_server': 'smtp.gmail.com',
    'smtp_port': 587,
    'sender_email': 'your-email@gmail.com',  # Change this
    'sender_password': 'your-app-password',  # Use app password, not regular password
    'enabled': False  # Set to True when email is configured
}

# Face recognition settings
TOLERANCE = 0.6
MIN_CONFIDENCE = 0.4

# ===================== AUTHENTICATION HELPERS =====================

def login_required(f):
    @wraps(f)
    def decorated_function(*args, **kwargs):
        if 'user_id' not in session:
            return jsonify({'success': False, 'message': 'Authentication required'}), 401
        return f(*args, **kwargs)
    return decorated_function

def teacher_required(f):
    @wraps(f)
    def decorated_function(*args, **kwargs):
        if 'user_id' not in session or session.get('role') != 'teacher':
            return jsonify({'success': False, 'message': 'Teacher access required'}), 403
        return f(*args, **kwargs)
    return decorated_function

def admin_required(f):
    @wraps(f)
    def decorated_function(*args, **kwargs):
        if 'user_id' not in session or session.get('role') != 'admin':
            return jsonify({'success': False, 'message': 'Admin access required'}), 403
        return f(*args, **kwargs)
    return decorated_function

# ===================== EMAIL FUNCTIONS =====================

def send_email(to_email, subject, body):
    """Send email notification"""
    if not EMAIL_CONFIG['enabled']:
        print(f"Email disabled. Would send to {to_email}: {subject}")
        return False
    
    try:
        msg = MIMEMultipart()
        msg['From'] = EMAIL_CONFIG['sender_email']
        msg['To'] = to_email
        msg['Subject'] = subject
        msg.attach(MIMEText(body, 'html'))
        
        server = smtplib.SMTP(EMAIL_CONFIG['smtp_server'], EMAIL_CONFIG['smtp_port'])
        server.starttls()
        server.login(EMAIL_CONFIG['sender_email'], EMAIL_CONFIG['sender_password'])
        server.send_message(msg)
        server.quit()
        return True
    except Exception as e:
        print(f"Email error: {e}")
        return False

def send_warning_email(student_email, student_name, class_name, absences, limit, remaining):
    """Send warning email to student nearing absence limit"""
    subject = f"⚠️ Attendance Warning - {class_name}"
    body = f"""
    <html>
    <body style="font-family: Arial, sans-serif;">
        <h2 style="color: #E74856;">Attendance Warning</h2>
        <p>Dear {student_name},</p>
        <p>This is to inform you that your attendance in <strong>{class_name}</strong> is approaching the minimum required threshold.</p>
        <div style="background: #FFF4CE; padding: 15px; border-left: 4px solid #FFB900; margin: 20px 0;">
            <strong>Current Status:</strong><br>
            Total Absences: {absences}<br>
            Absence Limit: {limit}<br>
            Lectures Remaining: {remaining}
        </div>
        <p style="color: #D13438;"><strong>Action Required:</strong> Please ensure you attend the remaining lectures to avoid being dropped from the course.</p>
        <p>Best regards,<br>Academic Office</p>
    </body>
    </html>
    """
    return send_email(student_email, subject, body)

def send_drop_notification(teacher_email, student_name, class_name):
    """Notify teacher when student is dropped"""
    subject = f"Student Dropped - {class_name}"
    body = f"""
    <html>
    <body style="font-family: Arial, sans-serif;">
        <h2 style="color: #D13438;">Student Dropped from Course</h2>
        <p>Dear Professor,</p>
        <p><strong>{student_name}</strong> has exceeded the absence limit and has been dropped from <strong>{class_name}</strong>.</p>
        <p>Please review the student's record and take appropriate action if needed.</p>
        <p>Best regards,<br>Attendance System</p>
    </body>
    </html>
    """
    return send_email(teacher_email, subject, body)

# ===================== DATABASE INITIALIZATION =====================

def init_db():
    """Initialize MongoDB collections and indexes"""
    # Create indexes
    users_collection.create_index("email", unique=True)
    students_collection.create_index("student_id", unique=True)
    classes_collection.create_index([("teacher_id", 1), ("name", 1)])
    
    # Create default admin if not exists
    if users_collection.count_documents({'role': 'admin'}) == 0:
        admin = {
            'email': 'admin@school.com',
            'password': generate_password_hash('admin123'),
            'role': 'admin',
            'name': 'System Administrator',
            'created_at': datetime.now()
        }
        users_collection.insert_one(admin)
        print("✓ Default admin created (admin@school.com / admin123)")
    
    print("✓ MongoDB initialized successfully")

init_db()

# ===================== HELPER FUNCTIONS =====================

def decode_base64_image(base64_str):
    try:
        if 'base64,' in base64_str:
            base64_str = base64_str.split('base64,')[1]
        img_data = base64.b64decode(base64_str)
        nparr = np.frombuffer(img_data, np.uint8)
        img = cv2.imdecode(nparr, cv2.IMREAD_COLOR)
        img_rgb = cv2.cvtColor(img, cv2.COLOR_BGR2RGB)
        return img_rgb
    except Exception as e:
        print(f"Error decoding image: {e}")
        return None

def extract_face_encoding(image):
    try:
        face_locations = face_recognition.face_locations(image, model='hog')
        if len(face_locations) == 0:
            return None, "No face detected in image"
        if len(face_locations) > 1:
            return None, "Multiple faces detected. Please ensure only one face is visible"
        face_encodings = face_recognition.face_encodings(image, face_locations)
        if len(face_encodings) > 0:
            return face_encodings[0], None
        else:
            return None, "Could not extract face features"
    except Exception as e:
        return None, f"Error processing face: {str(e)}"

def save_encoding(encoding, student_id):
    try:
        encoding_path = os.path.join(ENCODINGS_DIR, f"{student_id}.npy")
        np.save(encoding_path, encoding)
        return encoding_path
    except Exception as e:
        print(f"Error saving encoding: {e}")
        return None

def save_photo(image, student_id):
    try:
        photo_path = os.path.join(PHOTOS_DIR, f"{student_id}.jpg")
        img_bgr = cv2.cvtColor(image, cv2.COLOR_RGB2BGR)
        cv2.imwrite(photo_path, img_bgr)
        return photo_path
    except Exception as e:
        print(f"Error saving photo: {e}")
        return None

def check_attendance_status(student_id, class_id):
    """Check if student is nearing or exceeded absence limit"""
    class_data = classes_collection.find_one({'_id': ObjectId(class_id)})
    if not class_data or 'absence_limit' not in class_data:
        return None
    
    # Count total scheduled lectures so far
    schedules = list(schedules_collection.find({'class_id': class_id}))
    total_lectures = 0
    for schedule in schedules:
        lectures = generate_lecture_dates(
            schedule['start_date'],
            schedule['end_date'],
            schedule['days_of_week']
        )
        total_lectures += len([l for l in lectures if l <= datetime.now().date()])
    
    # Count absences
    absences = attendance_collection.count_documents({
        'student_id': student_id,
        'class_id': class_id,
        'status': 'absent'
    })
    
    limit = class_data['absence_limit']
    remaining = limit - absences
    
    return {
        'absences': absences,
        'limit': limit,
        'remaining': remaining,
        'exceeded': absences >= limit,
        'warning': remaining <= 2 and remaining > 0
    }

def generate_lecture_dates(start_date, end_date, days_of_week):
    """Generate list of lecture dates based on schedule"""
    lectures = []
    current = start_date
    day_map = {
        'monday': 0, 'tuesday': 1, 'wednesday': 2, 'thursday': 3,
        'friday': 4, 'saturday': 5, 'sunday': 6
    }
    
    target_days = [day_map[day.lower()] for day in days_of_week]
    
    while current <= end_date:
        if current.weekday() in target_days:
            lectures.append(current)
        current += timedelta(days=1)
    
    return lectures

# ===================== AUTHENTICATION ENDPOINTS =====================

@app.route('/')
def index():
    return render_template('index.html')

@app.route('/api/auth/register', methods=['POST'])
def register_user():
    """Register new user (teacher/student)"""
    try:
        data = request.json
        email = data.get('email')
        password = data.get('password')
        role = data.get('role')  # 'teacher' or 'student'
        name = data.get('name')
        
        if not all([email, password, role, name]):
            return jsonify({'success': False, 'message': 'Missing required fields'}), 400
        
        if role not in ['teacher', 'student']:
            return jsonify({'success': False, 'message': 'Invalid role'}), 400
        
        # Check if user exists
        if users_collection.find_one({'email': email}):
            return jsonify({'success': False, 'message': 'Email already registered'}), 400
        
        user = {
            'email': email,
            'password': generate_password_hash(password),
            'role': role,
            'name': name,
            'created_at': datetime.now()
        }
        
        result = users_collection.insert_one(user)
        
        # Create corresponding teacher/student profile
        if role == 'teacher':
            teachers_collection.insert_one({
                'user_id': str(result.inserted_id),
                'name': name,
                'email': email,
                'department': data.get('department', ''),
                'created_at': datetime.now()
            })
        else:
            students_collection.insert_one({
                'user_id': str(result.inserted_id),
                'name': name,
                'email': email,
                'student_id': data.get('student_id'),
                'created_at': datetime.now()
            })
        
        return jsonify({
            'success': True,
            'message': 'Registration successful'
        })
        
    except Exception as e:
        return jsonify({'success': False, 'message': str(e)}), 500

@app.route('/api/auth/login', methods=['POST'])
def login():
    """User login"""
    try:
        data = request.json
        email = data.get('email')
        password = data.get('password')
        
        user = users_collection.find_one({'email': email})
        
        if not user or not check_password_hash(user['password'], password):
            return jsonify({'success': False, 'message': 'Invalid credentials'}), 401
        
        session['user_id'] = str(user['_id'])
        session['email'] = user['email']
        session['role'] = user['role']
        session['name'] = user['name']
        
        return jsonify({
            'success': True,
            'user': {
                'id': str(user['_id']),
                'email': user['email'],
                'role': user['role'],
                'name': user['name']
            }
        })
        
    except Exception as e:
        return jsonify({'success': False, 'message': str(e)}), 500

@app.route('/api/auth/logout', methods=['POST'])
def logout():
    session.clear()
    return jsonify({'success': True})

@app.route('/api/auth/me', methods=['GET'])
@login_required
def get_current_user():
    """Get current logged-in user info"""
    return jsonify({
        'success': True,
        'user': {
            'id': session['user_id'],
            'email': session['email'],
            'role': session['role'],
            'name': session['name']
        }
    })

# ===================== STUDENT ENDPOINTS =====================

@app.route('/api/students/register', methods=['POST'])
@teacher_required
def register_student():
    """Register student with face encoding"""
    try:
        data = request.json
        student_id = data.get('student_id')
        name = data.get('name')
        email = data.get('email')
        class_ids = data.get('class_ids', [])  # List of class IDs
        image_data = data.get('image')
        
        if not all([student_id, name, email, image_data]):
            return jsonify({'success': False, 'message': 'Missing required fields'}), 400
        
        # Check if student already exists
        if students_collection.find_one({'student_id': student_id}):
            return jsonify({'success': False, 'message': 'Student ID already exists'}), 400
        
        # Decode and process image
        image = decode_base64_image(image_data)
        if image is None:
            return jsonify({'success': False, 'message': 'Invalid image data'}), 400
        
        encoding, error = extract_face_encoding(image)
        if encoding is None:
            return jsonify({'success': False, 'message': error}), 400
        
        encoding_path = save_encoding(encoding, student_id)
        photo_path = save_photo(image, student_id)
        
        student = {
            'student_id': student_id,
            'name': name,
            'email': email,
            'class_ids': class_ids,
            'encoding_path': encoding_path,
            'photo_path': photo_path,
            'status': 'active',
            'created_at': datetime.now(),
            'created_by': session['user_id']
        }
        
        students_collection.insert_one(student)
        
        return jsonify({
            'success': True,
            'message': f'Student {name} registered successfully'
        })
        
    except Exception as e:
        return jsonify({'success': False, 'message': str(e)}), 500

@app.route('/api/students/import', methods=['POST'])
@teacher_required
def import_students():
    """Import students from CSV"""
    try:
        # Expected CSV format: student_id, name, email, class_ids (comma-separated)
        file = request.files.get('file')
        if not file:
            return jsonify({'success': False, 'message': 'No file provided'}), 400
        
        content = file.read().decode('utf-8')
        lines = content.strip().split('\n')
        
        imported = 0
        errors = []
        
        for i, line in enumerate(lines[1:], start=2):  # Skip header
            parts = [p.strip() for p in line.split(',')]
            if len(parts) < 3:
                errors.append(f"Line {i}: Invalid format")
                continue
            
            student_id, name, email = parts[0], parts[1], parts[2]
            class_ids = parts[3].split(';') if len(parts) > 3 else []
            
            if students_collection.find_one({'student_id': student_id}):
                errors.append(f"Line {i}: Student {student_id} already exists")
                continue
            
            student = {
                'student_id': student_id,
                'name': name,
                'email': email,
                'class_ids': class_ids,
                'status': 'active',
                'photo_required': True,  # Needs to upload photo separately
                'created_at': datetime.now(),
                'created_by': session['user_id']
            }
            
            students_collection.insert_one(student)
            imported += 1
        
        return jsonify({
            'success': True,
            'imported': imported,
            'errors': errors
        })
        
    except Exception as e:
        return jsonify({'success': False, 'message': str(e)}), 500

@app.route('/api/students/my-attendance', methods=['GET'])
@login_required
def get_student_attendance():
    """Get logged-in student's attendance history"""
    try:
        student = students_collection.find_one({'user_id': session['user_id']})
        if not student:
            return jsonify({'success': False, 'message': 'Student profile not found'}), 404
        
        attendance = list(attendance_collection.find({
            'student_id': student['student_id']
        }).sort('date', -1).limit(100))
        
        # Convert ObjectId to string
        for record in attendance:
            record['_id'] = str(record['_id'])
            record['date'] = record['date'].strftime('%Y-%m-%d')
        
        return jsonify({
            'success': True,
            'attendance': attendance
        })
        
    except Exception as e:
        return jsonify({'success': False, 'message': str(e)}), 500

# ===================== CLASS MANAGEMENT =====================

@app.route('/api/classes/create', methods=['POST'])
@teacher_required
def create_class():
    """Create new class"""
    try:
        data = request.json
        
        class_data = {
            'name': data['name'],
            'code': data['code'],
            'teacher_id': session['user_id'],
            'teacher_name': session['name'],
            'department': data.get('department', ''),
            'semester': data.get('semester', ''),
            'absence_limit': data.get('absence_limit', 5),  # Default 5 absences
            'created_at': datetime.now()
        }
        
        result = classes_collection.insert_one(class_data)
        
        return jsonify({
            'success': True,
            'class_id': str(result.inserted_id),
            'message': 'Class created successfully'
        })
        
    except Exception as e:
        return jsonify({'success': False, 'message': str(e)}), 500

@app.route('/api/classes/schedule', methods=['POST'])
@teacher_required
def add_schedule():
    """Add lecture schedule to class"""
    try:
        data = request.json
        
        schedule = {
            'class_id': data['class_id'],
            'days_of_week': data['days_of_week'],  # ['Monday', 'Wednesday']
            'start_time': data['start_time'],  # '15:00'
            'end_time': data['end_time'],  # '17:00'
            'start_date': datetime.strptime(data['start_date'], '%Y-%m-%d').date(),
            'end_date': datetime.strptime(data['end_date'], '%Y-%m-%d').date(),
            'created_at': datetime.now()
        }
        
        schedules_collection.insert_one(schedule)
        
        return jsonify({
            'success': True,
            'message': 'Schedule added successfully'
        })
        
    except Exception as e:
        return jsonify({'success': False, 'message': str(e)}), 500

@app.route('/api/classes/my-classes', methods=['GET'])
@login_required
def get_my_classes():
    """Get classes for current user"""
    try:
        if session['role'] == 'teacher':
            classes = list(classes_collection.find({'teacher_id': session['user_id']}))
        else:
            student = students_collection.find_one({'user_id': session['user_id']})
            if not student:
                return jsonify({'success': True, 'classes': []})
            class_ids = [ObjectId(cid) for cid in student.get('class_ids', [])]
            classes = list(classes_collection.find({'_id': {'$in': class_ids}}))
        
        for cls in classes:
            cls['_id'] = str(cls['_id'])
        
        return jsonify({
            'success': True,
            'classes': classes
        })
        
    except Exception as e:
        return jsonify({'success': False, 'message': str(e)}), 500

# ===================== ATTENDANCE ENDPOINTS =====================

@app.route('/api/attendance/recognize', methods=['POST'])
@login_required
def recognize_and_mark():
    """Recognize face and mark attendance"""
    try:
        data = request.json
        image_data = data.get('image')
        class_id = data.get('class_id')
        
        if not image_data or not class_id:
            return jsonify({'success': False, 'message': 'Missing required fields'}), 400
        
        image = decode_base64_image(image_data)
        if image is None:
            return jsonify({'success': False, 'message': 'Invalid image'}), 400
        
        unknown_encoding, error = extract_face_encoding(image)
        if unknown_encoding is None:
            return jsonify({'success': False, 'recognized': False, 'message': error})
        
        # Load all students in this class
        class_data = classes_collection.find_one({'_id': ObjectId(class_id)})
        students = list(students_collection.find({
            'class_ids': class_id,
            'status': 'active'
        }))
        
        known_encodings = []
        known_students = []
        
        for student in students:
            if student.get('encoding_path') and os.path.exists(student['encoding_path']):
                try:
                    encoding = np.load(student['encoding_path'])
                    known_encodings.append(encoding)
                    known_students.append(student)
                except:
                    continue
        
        if len(known_encodings) == 0:
            return jsonify({'success': True, 'recognized': False, 'message': 'No students registered in this class'})
        
        matches = face_recognition.compare_faces(known_encodings, unknown_encoding, tolerance=TOLERANCE)
        face_distances = face_recognition.face_distance(known_encodings, unknown_encoding)
        
        if True in matches:
            best_match_index = np.argmin(face_distances)
            if matches[best_match_index]:
                confidence = 1 - face_distances[best_match_index]
                
                if confidence >= MIN_CONFIDENCE:
                    student = known_students[best_match_index]
                    
                    # Mark attendance
                    today = datetime.now().date()
                    existing = attendance_collection.find_one({
                        'student_id': student['student_id'],
                        'class_id': class_id,
                        'date': today
                    })
                    
                    if existing:
                        return jsonify({
                            'success': False,
                            'message': 'Attendance already marked for today'
                        }), 400
                    
                    attendance = {
                        'student_id': student['student_id'],
                        'student_name': student['name'],
                        'class_id': class_id,
                        'date': today,
                        'timestamp': datetime.now(),
                        'status': 'present',
                        'confidence': float(confidence),
                        'marked_by': session['user_id']
                    }
                    
                    attendance_collection.insert_one(attendance)
                    
                    # Check attendance status
                    status = check_attendance_status(student['student_id'], class_id)
                    
                    return jsonify({
                        'success': True,
                        'recognized': True,
                        'student': {
                            'student_id': student['student_id'],
                            'name': student['name'],
                            'email': student['email'],
                            'confidence': float(confidence)
                        },
                        'attendance_status': status
                    })
        
        return jsonify({'success': True, 'recognized': False})
        
    except Exception as e:
        return jsonify({'success': False, 'message': str(e)}), 500

@app.route('/api/attendance/cancel-lecture', methods=['POST'])
@teacher_required
def cancel_lecture():
    """Cancel today's lecture"""
    try:
        class_id = request.json.get('class_id')
        today = datetime.now().date()
        
        # Mark all students as excused for today
        result = attendance_collection.update_many(
            {
                'class_id': class_id,
                'date': today,
                'status': 'absent'
            },
            {
                '$set': {'status': 'excused', 'note': 'Lecture cancelled'}
            }
        )
        
        return jsonify({
            'success': True,
            'message': f'Lecture cancelled. {result.modified_count} absences excused'
        })
        
    except Exception as e:
        return jsonify({'success': False, 'message': str(e)}), 500

@app.route('/api/attendance/excuse-student', methods=['POST'])
@teacher_required
def excuse_student():
    """Excuse a student's absence"""
    try:
        data = request.json
        attendance_id = data.get('attendance_id')
        
        result = attendance_collection.update_one(
            {'_id': ObjectId(attendance_id)},
            {'$set': {'status': 'excused', 'excused_by': session['user_id'], 'excused_at': datetime.now()}}
        )
        
        return jsonify({
            'success': True,
            'message': 'Absence excused'
        })
        
    except Exception as e:
        return jsonify({'success': False, 'message': str(e)}), 500

@app.route('/api/reports/class-attendance', methods=['GET'])
@teacher_required
def get_class_attendance_report():
    """Get attendance report for a class"""
    try:
        class_id = request.args.get('class_id')
        month = request.args.get('month')  # YYYY-MM format
        
        if month:
            start_date = datetime.strptime(month + '-01', '%Y-%m-%d').date()
            end_date = (start_date + timedelta(days=32)).replace(day=1) - timedelta(days=1)
        else:
            start_date = datetime.now().date().replace(day=1)
            end_date = datetime.now().date()
        
        attendance = list(attendance_collection.find({
            'class_id': class_id,
            'date': {'$gte': start_date, '$lte': end_date}
        }).sort('date', -1))
        
        for record in attendance:
            record['_id'] = str(record['_id'])
            record['date'] = record['date'].strftime('%Y-%m-%d')
        
        return jsonify({
            'success': True,
            'attendance': attendance
        })
        
    except Exception as e:
        return jsonify({'success': False, 'message': str(e)}), 500

@app.route('/api/reports/export-monthly', methods=['GET'])
@teacher_required
def export_monthly_report():
    """Export monthly attendance report as CSV"""
    try:
        class_id = request.args.get('class_id')
        month = request.args.get('month', datetime.now().strftime('%Y-%m'))
        
        start_date = datetime.strptime(month + '-01', '%Y-%m-%d').date()
        end_date = (start_date + timedelta(days=32)).replace(day=1) - timedelta(days=1)
        
        attendance = list(attendance_collection.find({
            'class_id': class_id,
            'date': {'$gte': start_date, '$lte': end_date}
        }).sort([('student_id', 1), ('date', 1)]))
        
        output = io.StringIO()
        writer = csv.writer(output)
        writer.writerow(['Student ID', 'Name', 'Date', 'Status', 'Confidence', 'Timestamp'])
        
        for record in attendance:
            writer.writerow([
                record['student_id'],
                record['student_name'],
                record['date'].strftime('%Y-%m-%d'),
                record['status'],
                f"{record.get('confidence', 0) * 100:.1f}%",
                record['timestamp'].strftime('%Y-%m-%d %H:%M:%S')
            ])
        
        output.seek(0)
        return send_file(
            io.BytesIO(output.getvalue().encode('utf-8')),
            mimetype='text/csv',
            as_attachment=True,
            download_name=f'attendance_{month}.csv'
        )
        
    except Exception as e:
        return jsonify({'success': False, 'message': str(e)}), 500

@app.route('/api/reports/dropped-students', methods=['GET'])
@teacher_required
def get_dropped_students():
    """Get students who exceeded absence limit"""
    try:
        class_id = request.args.get('class_id')
        
        students = list(students_collection.find({
            'class_ids': class_id,
            'status': 'active'
        }))
        
        dropped = []
        
        for student in students:
            status = check_attendance_status(student['student_id'], class_id)
            if status and status['exceeded']:
                dropped.append({
                    'student_id': student['student_id'],
                    'name': student['name'],
                    'email': student['email'],
                    'absences': status['absences'],
                    'limit': status['limit']
                })
        
        return jsonify({
            'success': True,
            'dropped_students': dropped
        })
        
    except Exception as e:
        return jsonify({'success': False, 'message': str(e)}), 500

# ===================== AUTOMATED ABSENCE TRACKING =====================

def check_and_mark_absences():
    """Daily cron job to mark absences for students who didn't attend"""
    try:
        today = datetime.now().date()
        
        # Find all scheduled classes for today
        schedules = list(schedules_collection.find({
            'start_date': {'$lte': today},
            'end_date': {'$gte': today}
        }))
        
        for schedule in schedules:
            day_name = today.strftime('%A')
            if day_name not in schedule['days_of_week']:
                continue
            
            class_id = schedule['class_id']
            
            # Get all students in this class
            students = list(students_collection.find({
                'class_ids': class_id,
                'status': 'active'
            }))
            
            for student in students:
                # Check if attendance already marked
                existing = attendance_collection.find_one({
                    'student_id': student['student_id'],
                    'class_id': class_id,
                    'date': today
                })
                
                if not existing:
                    # Mark as absent
                    attendance_collection.insert_one({
                        'student_id': student['student_id'],
                        'student_name': student['name'],
                        'class_id': class_id,
                        'date': today,
                        'timestamp': datetime.now(),
                        'status': 'absent',
                        'auto_marked': True
                    })
                    
                    # Check if student needs warning or is dropped
                    status = check_attendance_status(student['student_id'], class_id)
                    
                    if status['warning']:
                        # Send warning email
                        class_data = classes_collection.find_one({'_id': ObjectId(class_id)})
                        send_warning_email(
                            student['email'],
                            student['name'],
                            class_data['name'],
                            status['absences'],
                            status['limit'],
                            status['remaining']
                        )
                    elif status['exceeded']:
                        # Send notification to teacher
                        class_data = classes_collection.find_one({'_id': ObjectId(class_id)})
                        teacher = teachers_collection.find_one({'user_id': class_data['teacher_id']})
                        if teacher:
                            send_drop_notification(
                                teacher['email'],
                                student['name'],
                                class_data['name']
                            )
        
        print(f"✓ Absences marked for {today}")
        
    except Exception as e:
        print(f"Error marking absences: {e}")

# You can call this function with a scheduler (APScheduler) or cron job
# Example: Run daily at 11:59 PM
# from apscheduler.schedulers.background import BackgroundScheduler
# scheduler = BackgroundScheduler()
# scheduler.add_job(check_and_mark_absences, 'cron', hour=23, minute=59)
# scheduler.start()

# ===================== ADMIN ENDPOINTS =====================

@app.route('/api/admin/all-teachers', methods=['GET'])
@admin_required
def get_all_teachers():
    """Get all teachers (admin only)"""
    try:
        teachers = list(teachers_collection.find())
        for teacher in teachers:
            teacher['_id'] = str(teacher['_id'])
        return jsonify({'success': True, 'teachers': teachers})
    except Exception as e:
        return jsonify({'success': False, 'message': str(e)}), 500

@app.route('/api/admin/all-students', methods=['GET'])
@admin_required
def get_all_students():
    """Get all students (admin only)"""
    try:
        students = list(students_collection.find())
        for student in students:
            student['_id'] = str(student['_id'])
        return jsonify({'success': True, 'students': students})
    except Exception as e:
        return jsonify({'success': False, 'message': str(e)}), 500

@app.route('/api/admin/system-stats', methods=['GET'])
@admin_required
def get_system_stats():
    """Get system-wide statistics"""
    try:
        stats = {
            'total_students': students_collection.count_documents({}),
            'total_teachers': teachers_collection.count_documents({}),
            'total_classes': classes_collection.count_documents({}),
            'today_attendance': attendance_collection.count_documents({
                'date': datetime.now().date()
            })
        }
        return jsonify({'success': True, 'stats': stats})
    except Exception as e:
        return jsonify({'success': False, 'message': str(e)}), 500

# ===================== MAIN =====================

if __name__ == '__main__':
    print("=" * 60)
    print("Enhanced Face Recognition Attendance System")
    print("=" * 60)
    print("Features:")
    print("  ✓ Multi-role authentication (Admin/Teacher/Student)")
    print("  ✓ MongoDB database")
    print("  ✓ Email notifications")
    print("  ✓ Class management")
    print("  ✓ Automated absence tracking")
    print("  ✓ Attendance reports")
    print("=" * 60)
    print("Default Admin: admin@school.com / admin123")
    print("Server: http://127.0.0.1:5000")
    print("=" * 60)
    
    app.run(debug=True, host='0.0.0.0', port=5000)