"""
Enhanced Face Recognition Attendance System - MySQL/XAMPP Version
Features: Multi-role auth, MySQL database, Email notifications, Class management
"""

from flask import Flask, render_template, request, jsonify, send_file, session
from flask_cors import CORS
import mysql.connector
from mysql.connector import pooling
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

# MySQL Configuration (XAMPP defaults)
DB_CONFIG = {
    'host': 'localhost',
    'user': 'root',  # Default XAMPP user
    'password': '',  # Default XAMPP has no password
    'database': 'attendance_system',
    'port': 3306
}

# Create connection pool
connection_pool = pooling.MySQLConnectionPool(
    pool_name="attendance_pool",
    pool_size=5,
    **DB_CONFIG
)

# Email Configuration
EMAIL_CONFIG = {
    'smtp_server': 'smtp.gmail.com',
    'smtp_port': 587,
    'sender_email': 'your-email@gmail.com',
    'sender_password': 'your-app-password',
    'enabled': False  # Set to True when configured
}

# Face recognition settings
TOLERANCE = 0.6
MIN_CONFIDENCE = 0.4

# ===================== DATABASE HELPERS =====================

def get_db_connection():
    """Get connection from pool"""
    return connection_pool.get_connection()

def init_database():
    """Initialize MySQL database and tables"""
    try:
        # Connect without database to create it
        conn = mysql.connector.connect(
            host=DB_CONFIG['host'],
            user=DB_CONFIG['user'],
            password=DB_CONFIG['password'],
            port=DB_CONFIG['port']
        )
        cursor = conn.cursor()
        
        # Create database
        cursor.execute(f"CREATE DATABASE IF NOT EXISTS {DB_CONFIG['database']}")
        cursor.execute(f"USE {DB_CONFIG['database']}")
        
        # Users table
        cursor.execute("""
            CREATE TABLE IF NOT EXISTS users (
                id INT AUTO_INCREMENT PRIMARY KEY,
                email VARCHAR(255) UNIQUE NOT NULL,
                password VARCHAR(255) NOT NULL,
                role ENUM('admin', 'teacher', 'student') NOT NULL,
                name VARCHAR(255) NOT NULL,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            )
        """)
        
        # Teachers table
        cursor.execute("""
            CREATE TABLE IF NOT EXISTS teachers (
                id INT AUTO_INCREMENT PRIMARY KEY,
                user_id INT NOT NULL,
                name VARCHAR(255) NOT NULL,
                email VARCHAR(255) NOT NULL,
                department VARCHAR(255),
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
            )
        """)
        
        # Students table
        cursor.execute("""
            CREATE TABLE IF NOT EXISTS students (
                id INT AUTO_INCREMENT PRIMARY KEY,
                user_id INT,
                student_id VARCHAR(100) UNIQUE NOT NULL,
                name VARCHAR(255) NOT NULL,
                email VARCHAR(255) NOT NULL,
                encoding_path VARCHAR(500),
                photo_path VARCHAR(500),
                status ENUM('active', 'inactive', 'dropped') DEFAULT 'active',
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                created_by INT,
                FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL,
                FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
            )
        """)
        
        # Classes table
        cursor.execute("""
            CREATE TABLE IF NOT EXISTS classes (
                id INT AUTO_INCREMENT PRIMARY KEY,
                name VARCHAR(255) NOT NULL,
                code VARCHAR(100) NOT NULL,
                teacher_id INT NOT NULL,
                teacher_name VARCHAR(255) NOT NULL,
                department VARCHAR(255),
                semester VARCHAR(100),
                absence_limit INT DEFAULT 5,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                FOREIGN KEY (teacher_id) REFERENCES users(id) ON DELETE CASCADE
            )
        """)
        
        # Student-Class enrollment (many-to-many)
        cursor.execute("""
            CREATE TABLE IF NOT EXISTS class_enrollments (
                id INT AUTO_INCREMENT PRIMARY KEY,
                student_id VARCHAR(100) NOT NULL,
                class_id INT NOT NULL,
                enrolled_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                FOREIGN KEY (student_id) REFERENCES students(student_id) ON DELETE CASCADE,
                FOREIGN KEY (class_id) REFERENCES classes(id) ON DELETE CASCADE,
                UNIQUE KEY unique_enrollment (student_id, class_id)
            )
        """)
        
        # Schedules table
        cursor.execute("""
            CREATE TABLE IF NOT EXISTS schedules (
                id INT AUTO_INCREMENT PRIMARY KEY,
                class_id INT NOT NULL,
                days_of_week JSON NOT NULL,
                start_time TIME NOT NULL,
                end_time TIME NOT NULL,
                start_date DATE NOT NULL,
                end_date DATE NOT NULL,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                FOREIGN KEY (class_id) REFERENCES classes(id) ON DELETE CASCADE
            )
        """)
        
        # Attendance table
        cursor.execute("""
            CREATE TABLE IF NOT EXISTS attendance (
                id INT AUTO_INCREMENT PRIMARY KEY,
                student_id VARCHAR(100) NOT NULL,
                student_name VARCHAR(255) NOT NULL,
                class_id INT NOT NULL,
                date DATE NOT NULL,
                timestamp TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                status ENUM('present', 'absent', 'excused') NOT NULL,
                confidence DECIMAL(5,4),
                auto_marked BOOLEAN DEFAULT FALSE,
                marked_by INT,
                excused_by INT,
                excused_at TIMESTAMP NULL,
                note TEXT,
                FOREIGN KEY (student_id) REFERENCES students(student_id) ON DELETE CASCADE,
                FOREIGN KEY (class_id) REFERENCES classes(id) ON DELETE CASCADE,
                FOREIGN KEY (marked_by) REFERENCES users(id) ON DELETE SET NULL,
                FOREIGN KEY (excused_by) REFERENCES users(id) ON DELETE SET NULL,
                UNIQUE KEY unique_attendance (student_id, class_id, date)
            )
        """)
        
        # Create default admin
        cursor.execute("SELECT COUNT(*) FROM users WHERE role = 'admin'")
        admin_count = cursor.fetchone()[0]
        
        if admin_count == 0:
            admin_password = generate_password_hash('admin123')
            cursor.execute("""
                INSERT INTO users (email, password, role, name)
                VALUES (%s, %s, %s, %s)
            """, ('admin@school.com', admin_password, 'admin', 'System Administrator'))
            conn.commit()
            print("✓ Default admin created (admin@school.com / admin123)")
        
        conn.commit()
        cursor.close()
        conn.close()
        
        print("✓ MySQL database initialized successfully")
        
    except mysql.connector.Error as err:
        print(f"Database initialization error: {err}")
        raise

init_database()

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
    conn = get_db_connection()
    cursor = conn.cursor(dictionary=True)
    
    try:
        # Get class absence limit
        cursor.execute("SELECT absence_limit FROM classes WHERE id = %s", (class_id,))
        class_data = cursor.fetchone()
        if not class_data:
            return None
        
        # Count absences
        cursor.execute("""
            SELECT COUNT(*) as absences 
            FROM attendance 
            WHERE student_id = %s AND class_id = %s AND status = 'absent'
        """, (student_id, class_id))
        
        result = cursor.fetchone()
        absences = result['absences']
        limit = class_data['absence_limit']
        remaining = limit - absences
        
        return {
            'absences': absences,
            'limit': limit,
            'remaining': remaining,
            'exceeded': absences >= limit,
            'warning': remaining <= 2 and remaining > 0
        }
        
    finally:
        cursor.close()
        conn.close()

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
    conn = get_db_connection()
    cursor = conn.cursor()
    
    try:
        data = request.json
        email = data.get('email')
        password = data.get('password')
        role = data.get('role')
        name = data.get('name')
        
        if not all([email, password, role, name]):
            return jsonify({'success': False, 'message': 'Missing required fields'}), 400
        
        if role not in ['teacher', 'student']:
            return jsonify({'success': False, 'message': 'Invalid role'}), 400
        
        # Check if user exists
        cursor.execute("SELECT id FROM users WHERE email = %s", (email,))
        if cursor.fetchone():
            return jsonify({'success': False, 'message': 'Email already registered'}), 400
        
        # Create user
        hashed_password = generate_password_hash(password)
        cursor.execute("""
            INSERT INTO users (email, password, role, name)
            VALUES (%s, %s, %s, %s)
        """, (email, hashed_password, role, name))
        
        user_id = cursor.lastrowid
        
        # Create corresponding profile
        if role == 'teacher':
            cursor.execute("""
                INSERT INTO teachers (user_id, name, email, department)
                VALUES (%s, %s, %s, %s)
            """, (user_id, name, email, data.get('department', '')))
        else:
            cursor.execute("""
                INSERT INTO students (user_id, name, email, student_id)
                VALUES (%s, %s, %s, %s)
            """, (user_id, name, email, data.get('student_id')))
        
        conn.commit()
        
        return jsonify({
            'success': True,
            'message': 'Registration successful'
        })
        
    except Exception as e:
        conn.rollback()
        return jsonify({'success': False, 'message': str(e)}), 500
    finally:
        cursor.close()
        conn.close()

@app.route('/api/auth/login', methods=['POST'])
def login():
    """User login"""
    conn = get_db_connection()
    cursor = conn.cursor(dictionary=True)
    
    try:
        data = request.json
        email = data.get('email')
        password = data.get('password')
        
        cursor.execute("SELECT * FROM users WHERE email = %s", (email,))
        user = cursor.fetchone()
        
        if not user or not check_password_hash(user['password'], password):
            return jsonify({'success': False, 'message': 'Invalid credentials'}), 401
        
        session['user_id'] = user['id']
        session['email'] = user['email']
        session['role'] = user['role']
        session['name'] = user['name']
        
        return jsonify({
            'success': True,
            'user': {
                'id': user['id'],
                'email': user['email'],
                'role': user['role'],
                'name': user['name']
            }
        })
        
    finally:
        cursor.close()
        conn.close()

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
    conn = get_db_connection()
    cursor = conn.cursor()
    
    try:
        data = request.json
        student_id = data.get('student_id')
        name = data.get('name')
        email = data.get('email')
        class_ids = data.get('class_ids', [])
        image_data = data.get('image')
        
        if not all([student_id, name, email, image_data]):
            return jsonify({'success': False, 'message': 'Missing required fields'}), 400
        
        # Check if student exists
        cursor.execute("SELECT id FROM students WHERE student_id = %s", (student_id,))
        if cursor.fetchone():
            return jsonify({'success': False, 'message': 'Student ID already exists'}), 400
        
        # Process image
        image = decode_base64_image(image_data)
        if image is None:
            return jsonify({'success': False, 'message': 'Invalid image data'}), 400
        
        encoding, error = extract_face_encoding(image)
        if encoding is None:
            return jsonify({'success': False, 'message': error}), 400
        
        encoding_path = save_encoding(encoding, student_id)
        photo_path = save_photo(image, student_id)
        
        # Insert student
        cursor.execute("""
            INSERT INTO students (student_id, name, email, encoding_path, photo_path, created_by)
            VALUES (%s, %s, %s, %s, %s, %s)
        """, (student_id, name, email, encoding_path, photo_path, session['user_id']))
        
        # Enroll in classes
        for class_id in class_ids:
            cursor.execute("""
                INSERT IGNORE INTO class_enrollments (student_id, class_id)
                VALUES (%s, %s)
            """, (student_id, class_id))
        
        conn.commit()
        
        return jsonify({
            'success': True,
            'message': f'Student {name} registered successfully'
        })
        
    except Exception as e:
        conn.rollback()
        return jsonify({'success': False, 'message': str(e)}), 500
    finally:
        cursor.close()
        conn.close()

@app.route('/api/students/import', methods=['POST'])
@teacher_required
def import_students():
    """Import students from CSV"""
    conn = get_db_connection()
    cursor = conn.cursor()
    
    try:
        file = request.files.get('file')
        if not file:
            return jsonify({'success': False, 'message': 'No file provided'}), 400
        
        content = file.read().decode('utf-8')
        lines = content.strip().split('\n')
        
        imported = 0
        errors = []
        
        for i, line in enumerate(lines[1:], start=2):
            parts = [p.strip() for p in line.split(',')]
            if len(parts) < 3:
                errors.append(f"Line {i}: Invalid format")
                continue
            
            student_id, name, email = parts[0], parts[1], parts[2]
            class_ids = parts[3].split(';') if len(parts) > 3 else []
            
            cursor.execute("SELECT id FROM students WHERE student_id = %s", (student_id,))
            if cursor.fetchone():
                errors.append(f"Line {i}: Student {student_id} already exists")
                continue
            
            cursor.execute("""
                INSERT INTO students (student_id, name, email, created_by)
                VALUES (%s, %s, %s, %s)
            """, (student_id, name, email, session['user_id']))
            
            for class_id in class_ids:
                if class_id:
                    cursor.execute("""
                        INSERT IGNORE INTO class_enrollments (student_id, class_id)
                        VALUES (%s, %s)
                    """, (student_id, int(class_id)))
            
            imported += 1
        
        conn.commit()
        
        return jsonify({
            'success': True,
            'imported': imported,
            'errors': errors
        })
        
    except Exception as e:
        conn.rollback()
        return jsonify({'success': False, 'message': str(e)}), 500
    finally:
        cursor.close()
        conn.close()

@app.route('/api/students/my-attendance', methods=['GET'])
@login_required
def get_student_attendance():
    """Get logged-in student's attendance history"""
    conn = get_db_connection()
    cursor = conn.cursor(dictionary=True)
    
    try:
        cursor.execute("SELECT student_id FROM students WHERE user_id = %s", (session['user_id'],))
        student = cursor.fetchone()
        
        if not student:
            return jsonify({'success': False, 'message': 'Student profile not found'}), 404
        
        cursor.execute("""
            SELECT a.*, c.name as class_name
            FROM attendance a
            JOIN classes c ON a.class_id = c.id
            WHERE a.student_id = %s
            ORDER BY a.date DESC
            LIMIT 100
        """, (student['student_id'],))
        
        attendance = cursor.fetchall()
        
        # Convert dates to strings
        for record in attendance:
            record['date'] = record['date'].strftime('%Y-%m-%d')
            if record['timestamp']:
                record['timestamp'] = record['timestamp'].strftime('%Y-%m-%d %H:%M:%S')
        
        return jsonify({
            'success': True,
            'attendance': attendance
        })
        
    finally:
        cursor.close()
        conn.close()

# ===================== CLASS MANAGEMENT =====================

@app.route('/api/classes/create', methods=['POST'])
@teacher_required
def create_class():
    """Create new class"""
    conn = get_db_connection()
    cursor = conn.cursor()
    
    try:
        data = request.json
        
        cursor.execute("""
            INSERT INTO classes (name, code, teacher_id, teacher_name, department, semester, absence_limit)
            VALUES (%s, %s, %s, %s, %s, %s, %s)
        """, (
            data['name'],
            data['code'],
            session['user_id'],
            session['name'],
            data.get('department', ''),
            data.get('semester', ''),
            data.get('absence_limit', 5)
        ))
        
        class_id = cursor.lastrowid
        conn.commit()
        
        return jsonify({
            'success': True,
            'class_id': class_id,
            'message': 'Class created successfully'
        })
        
    except Exception as e:
        conn.rollback()
        return jsonify({'success': False, 'message': str(e)}), 500
    finally:
        cursor.close()
        conn.close()

@app.route('/api/classes/schedule', methods=['POST'])
@teacher_required
def add_schedule():
    """Add lecture schedule to class"""
    conn = get_db_connection()
    cursor = conn.cursor()
    
    try:
        data = request.json
        
        cursor.execute("""
            INSERT INTO schedules (class_id, days_of_week, start_time, end_time, start_date, end_date)
            VALUES (%s, %s, %s, %s, %s, %s)
        """, (
            data['class_id'],
            json.dumps(data['days_of_week']),
            data['start_time'],
            data['end_time'],
            data['start_date'],
            data['end_date']
        ))
        
        conn.commit()
        
        return jsonify({
            'success': True,
            'message': 'Schedule added successfully'
        })
        
    except Exception as e:
        conn.rollback()
        return jsonify({'success': False, 'message': str(e)}), 500
    finally:
        cursor.close()
        conn.close()

@app.route('/api/classes/my-classes', methods=['GET'])
@login_required
def get_my_classes():
    """Get classes for current user"""
    conn = get_db_connection()
    cursor = conn.cursor(dictionary=True)
    
    try:
        if session['role'] == 'teacher':
            cursor.execute("SELECT * FROM classes WHERE teacher_id = %s", (session['user_id'],))
        else:
            cursor.execute("SELECT student_id FROM students WHERE user_id = %s", (session['user_id'],))
            student = cursor.fetchone()
            if not student:
                return jsonify({'success': True, 'classes': []})
            
            cursor.execute("""
                SELECT c.* FROM classes c
                JOIN class_enrollments e ON c.id = e.class_id
                WHERE e.student_id = %s
            """, (student['student_id'],))
        
        classes = cursor.fetchall()
        
        return jsonify({
            'success': True,
            'classes': classes
        })
        
    finally:
        cursor.close()
        conn.close()

# ===================== ATTENDANCE ENDPOINTS =====================

@app.route('/api/attendance/recognize', methods=['POST'])
@login_required
def recognize_and_mark():
    """Recognize face and mark attendance"""
    conn = get_db_connection()
    cursor = conn.cursor(dictionary=True)
    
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
        
        # Load students in this class
        cursor.execute("""
            SELECT s.* FROM students s
            JOIN class_enrollments e ON s.student_id = e.student_id
            WHERE e.class_id = %s AND s.status = 'active'
        """, (class_id,))
        
        students = cursor.fetchall()
        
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
            return jsonify({'success': True, 'recognized': False, 'message': 'No students registered'})
        
        matches = face_recognition.compare_faces(known_encodings, unknown_encoding, tolerance=TOLERANCE)
        face_distances = face_recognition.face_distance(known_encodings, unknown_encoding)
        
        if True in matches:
            best_match_index = np.argmin(face_distances)
            if matches[best_match_index]:
                confidence = 1 - face_distances[best_match_index]
                
                if confidence >= MIN_CONFIDENCE:
                    student = known_students[best_match_index]
                    
                    # Check if already marked today
                    today = datetime.now().date()
                    cursor.execute("""
                        SELECT id FROM attendance 
                        WHERE student_id = %s AND class_id = %s AND date = %s
                    """, (student['student_id'], class_id, today))
                    
                    if cursor.fetchone():
                        return jsonify({
                            'success': False,
                            'message': 'Attendance already marked for today'
                        }), 400
                    
                    # Mark attendance
                    cursor.execute("""
                        INSERT INTO attendance (student_id, student_name, class_id, date, status, confidence, marked_by)
                        VALUES (%s, %s, %s, %s, 'present', %s, %s)
                    """, (student['student_id'], student['name'], class_id, today, float(confidence), session['user_id']))
                    
                    conn.commit()
                    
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
        conn.rollback()
        return jsonify({'success': False, 'message': str(e)}), 500
    finally:
        cursor.close()
        conn.close()

@app.route('/api/attendance/cancel-lecture', methods=['POST'])
@teacher_required
def cancel_lecture():
    """Cancel today's lecture"""
    conn = get_db_connection()
    cursor = conn.cursor()
    
    try:
        class_id = request.json.get('class_id')
        today = datetime.now().date()
        
        cursor.execute("""
            UPDATE attendance 
            SET status = 'excused', note = 'Lecture cancelled'
            WHERE class_id = %s AND date = %s AND status = 'absent'
        """, (class_id, today))
        
        affected = cursor.rowcount
        conn.commit()
        
        return jsonify({
            'success': True,
            'message': f'Lecture cancelled. {affected} absences excused'
        })
        
    except Exception as e:
        conn.rollback()
        return jsonify({'success': False, 'message': str(e)}), 500
    finally:
        cursor.close()
        conn.close()

@app.route('/api/attendance/excuse-student', methods=['POST'])
@teacher_required
def excuse_student():
    """Excuse a student's absence"""
    conn = get_db_connection()
    cursor = conn.cursor()
    
    try:
        attendance_id = request.json.get('attendance_id')
        
        cursor.execute("""
            UPDATE attendance 
            SET status = 'excused', excused_by = %s, excused_at = NOW()
            WHERE id = %s
        """, (session['user_id'], attendance_id))
        
        conn.commit()
        
        return jsonify({
            'success': True,
            'message': 'Absence excused'
        })
        
    except Exception as e:
        conn.rollback()
        return jsonify({'success': False, 'message': str(e)}), 500
    finally:
        cursor.close()
        conn.close()

@app.route('/api/reports/class-attendance', methods=['GET'])
@teacher_required
def get_class_attendance_report():
    """Get attendance report for a class"""
    conn = get_db_connection()
    cursor = conn.cursor(dictionary=True)
    
    try:
        class_id = request.args.get('class_id')
        month = request.args.get('month')
        
        if month:
            start_date = datetime.strptime(month + '-01', '%Y-%m-%d').date()
            end_date = (start_date + timedelta(days=32)).replace(day=1) - timedelta(days=1)
            
            cursor.execute("""
                SELECT * FROM attendance 
                WHERE class_id = %s AND date >= %s AND date <= %s
                ORDER BY date DESC
            """, (class_id, start_date, end_date))
        else:
            cursor.execute("""
                SELECT * FROM attendance 
                WHERE class_id = %s
                ORDER BY date DESC
            """, (class_id,))
        
        attendance = cursor.fetchall()
        
        for record in attendance:
            record['date'] = record['date'].strftime('%Y-%m-%d')
            if record['timestamp']:
                record['timestamp'] = record['timestamp'].strftime('%Y-%m-%d %H:%M:%S')
        
        return jsonify({
            'success': True,
            'attendance': attendance
        })
        
    finally:
        cursor.close()
        conn.close()

@app.route('/api/reports/export-monthly', methods=['GET'])
@teacher_required
def export_monthly_report():
    """Export monthly attendance report as CSV"""
    conn = get_db_connection()
    cursor = conn.cursor(dictionary=True)
    
    try:
        class_id = request.args.get('class_id')
        month = request.args.get('month', datetime.now().strftime('%Y-%m'))
        
        start_date = datetime.strptime(month + '-01', '%Y-%m-%d').date()
        end_date = (start_date + timedelta(days=32)).replace(day=1) - timedelta(days=1)
        
        cursor.execute("""
            SELECT * FROM attendance 
            WHERE class_id = %s AND date >= %s AND date <= %s
            ORDER BY student_id, date
        """, (class_id, start_date, end_date))
        
        attendance = cursor.fetchall()
        
        output = io.StringIO()
        writer = csv.writer(output)
        writer.writerow(['Student ID', 'Name', 'Date', 'Status', 'Confidence', 'Timestamp'])
        
        for record in attendance:
            writer.writerow([
                record['student_id'],
                record['student_name'],
                record['date'].strftime('%Y-%m-%d'),
                record['status'],
                f"{float(record['confidence']) * 100:.1f}%" if record['confidence'] else 'N/A',
                record['timestamp'].strftime('%Y-%m-%d %H:%M:%S') if record['timestamp'] else 'N/A'
            ])
        
        output.seek(0)
        return send_file(
            io.BytesIO(output.getvalue().encode('utf-8')),
            mimetype='text/csv',
            as_attachment=True,
            download_name=f'attendance_{month}.csv'
        )
        
    finally:
        cursor.close()
        conn.close()

@app.route('/api/reports/dropped-students', methods=['GET'])
@teacher_required
def get_dropped_students():
    """Get students who exceeded absence limit"""
    conn = get_db_connection()
    cursor = conn.cursor(dictionary=True)
    
    try:
        class_id = request.args.get('class_id')
        
        cursor.execute("""
            SELECT s.* FROM students s
            JOIN class_enrollments e ON s.student_id = e.student_id
            WHERE e.class_id = %s AND s.status = 'active'
        """, (class_id,))
        
        students = cursor.fetchall()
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
        
    finally:
        cursor.close()
        conn.close()

# ===================== AUTOMATED ABSENCE TRACKING =====================

def check_and_mark_absences():
    """Daily cron job to mark absences"""
    conn = get_db_connection()
    cursor = conn.cursor(dictionary=True)
    
    try:
        today = datetime.now().date()
        day_name = today.strftime('%A')
        
        # Find scheduled classes for today
        cursor.execute("""
            SELECT * FROM schedules 
            WHERE start_date <= %s AND end_date >= %s
        """, (today, today))
        
        schedules = cursor.fetchall()
        
        for schedule in schedules:
            days_of_week = json.loads(schedule['days_of_week'])
            if day_name not in days_of_week:
                continue
            
            class_id = schedule['class_id']
            
            # Get enrolled students
            cursor.execute("""
                SELECT s.* FROM students s
                JOIN class_enrollments e ON s.student_id = e.student_id
                WHERE e.class_id = %s AND s.status = 'active'
            """, (class_id,))
            
            students = cursor.fetchall()
            
            for student in students:
                # Check if attendance already marked
                cursor.execute("""
                    SELECT id FROM attendance 
                    WHERE student_id = %s AND class_id = %s AND date = %s
                """, (student['student_id'], class_id, today))
                
                if not cursor.fetchone():
                    # Mark as absent
                    cursor.execute("""
                        INSERT INTO attendance (student_id, student_name, class_id, date, status, auto_marked)
                        VALUES (%s, %s, %s, %s, 'absent', TRUE)
                    """, (student['student_id'], student['name'], class_id, today))
                    
                    # Check status
                    status = check_attendance_status(student['student_id'], class_id)
                    
                    if status and status['warning']:
                        # Send warning email
                        cursor.execute("SELECT * FROM classes WHERE id = %s", (class_id,))
                        class_data = cursor.fetchone()
                        send_warning_email(
                            student['email'],
                            student['name'],
                            class_data['name'],
                            status['absences'],
                            status['limit'],
                            status['remaining']
                        )
                    elif status and status['exceeded']:
                        # Send notification to teacher
                        cursor.execute("SELECT * FROM classes WHERE id = %s", (class_id,))
                        class_data = cursor.fetchone()
                        cursor.execute("SELECT email FROM users WHERE id = %s", (class_data['teacher_id'],))
                        teacher = cursor.fetchone()
                        if teacher:
                            send_drop_notification(
                                teacher['email'],
                                student['name'],
                                class_data['name']
                            )
        
        conn.commit()
        print(f"✓ Absences marked for {today}")
        
    except Exception as e:
        conn.rollback()
        print(f"Error marking absences: {e}")
    finally:
        cursor.close()
        conn.close()

# ===================== ADMIN ENDPOINTS =====================

@app.route('/api/admin/all-teachers', methods=['GET'])
@admin_required
def get_all_teachers():
    """Get all teachers"""
    conn = get_db_connection()
    cursor = conn.cursor(dictionary=True)
    
    try:
        cursor.execute("SELECT * FROM teachers")
        teachers = cursor.fetchall()
        return jsonify({'success': True, 'teachers': teachers})
    finally:
        cursor.close()
        conn.close()

@app.route('/api/admin/all-students', methods=['GET'])
@admin_required
def get_all_students():
    """Get all students"""
    conn = get_db_connection()
    cursor = conn.cursor(dictionary=True)
    
    try:
        cursor.execute("SELECT * FROM students")
        students = cursor.fetchall()
        return jsonify({'success': True, 'students': students})
    finally:
        cursor.close()
        conn.close()

@app.route('/api/admin/system-stats', methods=['GET'])
@admin_required
def get_system_stats():
    """Get system-wide statistics"""
    conn = get_db_connection()
    cursor = conn.cursor(dictionary=True)
    
    try:
        stats = {}
        
        cursor.execute("SELECT COUNT(*) as count FROM students")
        stats['total_students'] = cursor.fetchone()['count']
        
        cursor.execute("SELECT COUNT(*) as count FROM teachers")
        stats['total_teachers'] = cursor.fetchone()['count']
        
        cursor.execute("SELECT COUNT(*) as count FROM classes")
        stats['total_classes'] = cursor.fetchone()['count']
        
        today = datetime.now().date()
        cursor.execute("SELECT COUNT(*) as count FROM attendance WHERE date = %s", (today,))
        stats['today_attendance'] = cursor.fetchone()['count']
        
        return jsonify({'success': True, 'stats': stats})
    finally:
        cursor.close()
        conn.close()

# ===================== NEW FEATURES =====================

@app.route('/api/classes/schedules/<int:class_id>', methods=['GET'])
@login_required
def get_class_schedules(class_id):
    """Get all schedules for a class"""
    conn = get_db_connection()
    cursor = conn.cursor(dictionary=True)
    
    try:
        cursor.execute("SELECT * FROM schedules WHERE class_id = %s", (class_id,))
        schedules = cursor.fetchall()
        
        for schedule in schedules:
            schedule['days_of_week'] = json.loads(schedule['days_of_week'])
            schedule['start_date'] = schedule['start_date'].strftime('%Y-%m-%d')
            schedule['end_date'] = schedule['end_date'].strftime('%Y-%m-%d')
            schedule['start_time'] = str(schedule['start_time'])
            schedule['end_time'] = str(schedule['end_time'])
        
        return jsonify({'success': True, 'schedules': schedules})
    finally:
        cursor.close()
        conn.close()

@app.route('/api/classes/schedules/<int:schedule_id>', methods=['DELETE'])
@teacher_required
def delete_schedule(schedule_id):
    """Delete a schedule"""
    conn = get_db_connection()
    cursor = conn.cursor()
    
    try:
        cursor.execute("DELETE FROM schedules WHERE id = %s", (schedule_id,))
        conn.commit()
        return jsonify({'success': True, 'message': 'Schedule deleted'})
    except Exception as e:
        conn.rollback()
        return jsonify({'success': False, 'message': str(e)}), 500
    finally:
        cursor.close()
        conn.close()

@app.route('/api/students/upload-photo', methods=['POST'])
@login_required
def upload_student_photo():
    """Upload photo for existing student (without webcam)"""
    conn = get_db_connection()
    cursor = conn.cursor()
    
    try:
        data = request.json
        student_id = data.get('student_id')
        image_data = data.get('image')
        
        if not all([student_id, image_data]):
            return jsonify({'success': False, 'message': 'Missing required fields'}), 400
        
        # Check if student exists
        cursor.execute("SELECT * FROM students WHERE student_id = %s", (student_id,))
        student = cursor.fetchone()
        
        if not student:
            return jsonify({'success': False, 'message': 'Student not found'}), 404
        
        # Process image
        image = decode_base64_image(image_data)
        if image is None:
            return jsonify({'success': False, 'message': 'Invalid image data'}), 400
        
        encoding, error = extract_face_encoding(image)
        if encoding is None:
            return jsonify({'success': False, 'message': error}), 400
        
        encoding_path = save_encoding(encoding, student_id)
        photo_path = save_photo(image, student_id)
        
        # Update student
        cursor.execute("""
            UPDATE students 
            SET encoding_path = %s, photo_path = %s
            WHERE student_id = %s
        """, (encoding_path, photo_path, student_id))
        
        conn.commit()
        
        return jsonify({
            'success': True,
            'message': 'Photo uploaded successfully'
        })
        
    except Exception as e:
        conn.rollback()
        return jsonify({'success': False, 'message': str(e)}), 500
    finally:
        cursor.close()
        conn.close()

@app.route('/api/attendance/bulk-excuse', methods=['POST'])
@teacher_required
def bulk_excuse_absences():
    """Excuse all absences for a specific date and class"""
    conn = get_db_connection()
    cursor = conn.cursor()
    
    try:
        data = request.json
        class_id = data.get('class_id')
        date = data.get('date')
        
        if not all([class_id, date]):
            return jsonify({'success': False, 'message': 'Missing required fields'}), 400
        
        cursor.execute("""
            UPDATE attendance 
            SET status = 'excused', excused_by = %s, excused_at = NOW(), note = 'Bulk excused'
            WHERE class_id = %s AND date = %s AND status = 'absent'
        """, (session['user_id'], class_id, date))
        
        affected = cursor.rowcount
        conn.commit()
        
        return jsonify({
            'success': True,
            'message': f'{affected} absences excused for {date}'
        })
        
    except Exception as e:
        conn.rollback()
        return jsonify({'success': False, 'message': str(e)}), 500
    finally:
        cursor.close()
        conn.close()

@app.route('/api/analytics/class-stats/<int:class_id>', methods=['GET'])
@login_required
def get_class_analytics(class_id):
    """Get analytics data for charts"""
    conn = get_db_connection()
    cursor = conn.cursor(dictionary=True)
    
    try:
        # Overall stats
        cursor.execute("""
            SELECT 
                COUNT(DISTINCT student_id) as total_students,
                COUNT(*) as total_records,
                SUM(CASE WHEN status = 'present' THEN 1 ELSE 0 END) as total_present,
                SUM(CASE WHEN status = 'absent' THEN 1 ELSE 0 END) as total_absent,
                SUM(CASE WHEN status = 'excused' THEN 1 ELSE 0 END) as total_excused
            FROM attendance 
            WHERE class_id = %s
        """, (class_id,))
        
        overall = cursor.fetchone()
        
        # Attendance by date (last 30 days)
        cursor.execute("""
            SELECT 
                date,
                SUM(CASE WHEN status = 'present' THEN 1 ELSE 0 END) as present,
                SUM(CASE WHEN status = 'absent' THEN 1 ELSE 0 END) as absent,
                SUM(CASE WHEN status = 'excused' THEN 1 ELSE 0 END) as excused
            FROM attendance 
            WHERE class_id = %s AND date >= DATE_SUB(CURDATE(), INTERVAL 30 DAY)
            GROUP BY date
            ORDER BY date
        """, (class_id,))
        
        daily_stats = cursor.fetchall()
        for stat in daily_stats:
            stat['date'] = stat['date'].strftime('%Y-%m-%d')
        
        # Top students by attendance
        cursor.execute("""
            SELECT 
                student_id,
                student_name,
                SUM(CASE WHEN status = 'present' THEN 1 ELSE 0 END) as present_count,
                COUNT(*) as total_lectures
            FROM attendance 
            WHERE class_id = %s
            GROUP BY student_id, student_name
            ORDER BY present_count DESC
            LIMIT 10
        """, (class_id,))
        
        top_students = cursor.fetchall()
        
        # Students at risk (nearing absence limit)
        cursor.execute("SELECT absence_limit FROM classes WHERE id = %s", (class_id,))
        class_data = cursor.fetchone()
        absence_limit = class_data['absence_limit'] if class_data else 5
        
        cursor.execute("""
            SELECT 
                student_id,
                student_name,
                SUM(CASE WHEN status = 'absent' THEN 1 ELSE 0 END) as absences
            FROM attendance 
            WHERE class_id = %s
            GROUP BY student_id, student_name
            HAVING absences >= %s - 2
            ORDER BY absences DESC
        """, (class_id, absence_limit))
        
        at_risk = cursor.fetchall()
        
        return jsonify({
            'success': True,
            'analytics': {
                'overall': overall,
                'daily_stats': daily_stats,
                'top_students': top_students,
                'at_risk_students': at_risk
            }
        })
        
    finally:
        cursor.close()
        conn.close()

@app.route('/api/students/without-photos', methods=['GET'])
@teacher_required
def get_students_without_photos():
    """Get students who haven't uploaded photos yet"""
    conn = get_db_connection()
    cursor = conn.cursor(dictionary=True)
    
    try:
        cursor.execute("""
            SELECT student_id, name, email 
            FROM students 
            WHERE encoding_path IS NULL OR photo_path IS NULL
            ORDER BY name
        """)
        
        students = cursor.fetchall()
        
        return jsonify({
            'success': True,
            'students': students
        })
        
    finally:
        cursor.close()
        conn.close()

@app.route('/api/classes/<int:class_id>/students', methods=['GET'])
@login_required
def get_class_students(class_id):
    """Get all students enrolled in a class"""
    conn = get_db_connection()
    cursor = conn.cursor(dictionary=True)
    
    try:
        cursor.execute("""
            SELECT s.*, e.enrolled_at 
            FROM students s
            JOIN class_enrollments e ON s.student_id = e.student_id
            WHERE e.class_id = %s
            ORDER BY s.name
        """, (class_id,))
        
        students = cursor.fetchall()
        
        return jsonify({
            'success': True,
            'students': students
        })
        
    finally:
        cursor.close()
        conn.close()

@app.route('/api/students/<student_id>/enroll', methods=['POST'])
@teacher_required
def enroll_student_in_class(student_id):
    """Enroll student in a class"""
    conn = get_db_connection()
    cursor = conn.cursor()
    
    try:
        class_id = request.json.get('class_id')
        
        cursor.execute("""
            INSERT IGNORE INTO class_enrollments (student_id, class_id)
            VALUES (%s, %s)
        """, (student_id, class_id))
        
        conn.commit()
        
        return jsonify({
            'success': True,
            'message': 'Student enrolled successfully'
        })
        
    except Exception as e:
        conn.rollback()
        return jsonify({'success': False, 'message': str(e)}), 500
    finally:
        cursor.close()
        conn.close()

@app.route('/api/attendance/dates/<int:class_id>', methods=['GET'])
@login_required
def get_attendance_dates(class_id):
    """Get all unique dates with attendance for a class"""
    conn = get_db_connection()
    cursor = conn.cursor(dictionary=True)
    
    try:
        cursor.execute("""
            SELECT DISTINCT date
            FROM attendance
            WHERE class_id = %s
            ORDER BY date DESC
        """, (class_id,))
        
        dates = cursor.fetchall()
        for d in dates:
            d['date'] = d['date'].strftime('%Y-%m-%d')
        
        return jsonify({
            'success': True,
            'dates': dates
        })
        
    finally:
        cursor.close()
        conn.close()


if __name__ == '__main__':
    print("=" * 60)
    print("Enhanced Face Recognition Attendance System - MySQL/XAMPP")
    print("=" * 60)
    print("Features:")
    print("  ✓ Multi-role authentication (Admin/Teacher/Student)")
    print("  ✓ MySQL database (XAMPP)")
    print("  ✓ Email notifications")
    print("  ✓ Class management with UI schedules")
    print("  ✓ Photo upload without webcam")
    print("  ✓ Analytics dashboard with charts")
    print("  ✓ Bulk operations")
    print("  ✓ Automated absence tracking")
    print("  ✓ Attendance reports")
    print("=" * 60)
    print("Default Admin: admin@school.com / admin123")
    print("Server: http://127.0.0.1:5000")
    print("=" * 60)
    
    app.run(debug=True, host='0.0.0.0', port=5000)