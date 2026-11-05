<?php
// Copyright (c) 2026 Janat Yasser. All rights reserved.
/**
 * F.A.R.C.E. Students API
 * Handles student management operations
 */

require_once '../config.php';

$action = $_GET['action'] ?? '';

switch ($action) {
    case 'list':
        listStudents();
        break;
        
    case 'get':
        getStudent();
        break;
        
    case 'create':
        createStudent();
        break;
        
    case 'update':
        updateStudent();
        break;
        
    case 'delete':
        deleteStudent();
        break;
        
    case 'register_face':
        registerFace();
        break;
        
    case 'import_csv':
        importCSV();
        break;
        
    case 'export_csv':
        exportCSV();
        break;
        
    default:
        errorResponse('Invalid action');
}

/**
 * List all students
 */
function listStudents() {
    $user = requireAuth(['admin', 'teacher']);
    
    $db = Database::getInstance()->getConnection();
    $stmt = $db->query("
        SELECT s.*, u.email as user_email, u.created_at as registered_at
        FROM students s
        JOIN users u ON s.user_id = u.id
        ORDER BY s.name ASC
    ");
    
    $students = $stmt->fetchAll();
    successResponse($students);
}

/**
 * Get single student
 */
function getStudent() {
    $user = requireAuth();
    $studentId = $_GET['id'] ?? null;
    
    if (!$studentId) {
        errorResponse('Student ID is required');
    }
    
    $db = Database::getInstance()->getConnection();
    $stmt = $db->prepare("
        SELECT s.*, u.email as user_email
        FROM students s
        JOIN users u ON s.user_id = u.id
        WHERE s.id = ?
    ");
    $stmt->execute([$studentId]);
    $student = $stmt->fetch();
    
    if (!$student) {
        errorResponse('Student not found', 404);
    }
    
    // Get enrollment info
    $stmt = $db->prepare("
        SELECT e.*, c.name as class_name, c.code as class_code
        FROM enrollments e
        JOIN classes c ON e.class_id = c.id
        WHERE e.student_id = ?
    ");
    $stmt->execute([$studentId]);
    $student['enrollments'] = $stmt->fetchAll();
    
    successResponse($student);
}

/**
 * Create new student
 */
function createStudent() {
    if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
        errorResponse('Method not allowed', 405);
    }
    
    $user = requireAuth(['admin']);
    
    $input = json_decode(file_get_contents('php://input'), true);
    
    $name = sanitizeInput($input['name'] ?? '');
    $email = sanitizeInput($input['email'] ?? '');
    $studentId = sanitizeInput($input['studentId'] ?? '');
    $phone = sanitizeInput($input['phone'] ?? '');
    
    if (empty($name) || empty($email) || empty($studentId)) {
        errorResponse('Name, email, and student ID are required');
    }
    
    if (!isValidEmail($email)) {
        errorResponse('Invalid email format');
    }
    
    $db = Database::getInstance()->getConnection();
    
    try {
        $db->beginTransaction();
        
        // Check if student ID already exists
        $stmt = $db->prepare("SELECT id FROM students WHERE student_id = ?");
        $stmt->execute([$studentId]);
        if ($stmt->fetch()) {
            throw new Exception('Student ID already exists');
        }
        
        // Check if email already exists
        $stmt = $db->prepare("SELECT id FROM users WHERE email = ?");
        $stmt->execute([$email]);
        if ($stmt->fetch()) {
            throw new Exception('Email already exists');
        }
        
        // Create user account
        $password = password_hash('student123', PASSWORD_DEFAULT);
        $stmt = $db->prepare("INSERT INTO users (email, password, role, name) VALUES (?, ?, 'student', ?)");
        $stmt->execute([$email, $password, $name]);
        $userId = $db->lastInsertId();
        
        // Create student record
        $stmt = $db->prepare("INSERT INTO students (user_id, student_id, name, email, phone) VALUES (?, ?, ?, ?, ?)");
        $stmt->execute([$userId, $studentId, $name, $email, $phone]);
        $newStudentId = $db->lastInsertId();
        
        $db->commit();
        
        successResponse([
            'id' => $newStudentId,
            'student_id' => $studentId,
            'name' => $name,
            'email' => $email
        ], 'Student created successfully');
        
    } catch (Exception $e) {
        $db->rollBack();
        errorResponse($e->getMessage());
    }
}

/**
 * Update student
 */
function updateStudent() {
    if ($_SERVER['REQUEST_METHOD'] !== 'POST' && $_SERVER['REQUEST_METHOD'] !== 'PUT') {
        errorResponse('Method not allowed', 405);
    }
    
    $user = requireAuth(['admin']);
    
    $input = json_decode(file_get_contents('php://input'), true);
    $id = $input['id'] ?? null;
    
    if (!$id) {
        errorResponse('Student ID is required');
    }
    
    $db = Database::getInstance()->getConnection();
    
    $updates = [];
    $params = [];
    
    if (isset($input['name'])) {
        $updates[] = "name = ?";
        $params[] = sanitizeInput($input['name']);
    }
    if (isset($input['email'])) {
        $updates[] = "email = ?";
        $params[] = sanitizeInput($input['email']);
    }
    if (isset($input['phone'])) {
        $updates[] = "phone = ?";
        $params[] = sanitizeInput($input['phone']);
    }
    
    if (empty($updates)) {
        errorResponse('No fields to update');
    }
    
    $params[] = $id;
    $sql = "UPDATE students SET " . implode(', ', $updates) . " WHERE id = ?";
    
    try {
        $stmt = $db->prepare($sql);
        $stmt->execute($params);
        successResponse(['id' => $id], 'Student updated successfully');
    } catch (Exception $e) {
        errorResponse('Failed to update student: ' . $e->getMessage());
    }
}

/**
 * Delete student
 */
function deleteStudent() {
    if ($_SERVER['REQUEST_METHOD'] !== 'POST' && $_SERVER['REQUEST_METHOD'] !== 'DELETE') {
        errorResponse('Method not allowed', 405);
    }
    
    $user = requireAuth(['admin']);
    
    $input = json_decode(file_get_contents('php://input'), true);
    $id = $input['id'] ?? $_GET['id'] ?? null;
    
    if (!$id) {
        errorResponse('Student ID is required');
    }
    
    $db = Database::getInstance()->getConnection();
    
    try {
        // Get user_id first
        $stmt = $db->prepare("SELECT user_id FROM students WHERE id = ?");
        $stmt->execute([$id]);
        $student = $stmt->fetch();
        
        if (!$student) {
            errorResponse('Student not found', 404);
        }
        
        // Delete user (cascade will delete student record)
        $stmt = $db->prepare("DELETE FROM users WHERE id = ?");
        $stmt->execute([$student['user_id']]);
        
        successResponse(null, 'Student deleted successfully');
    } catch (Exception $e) {
        errorResponse('Failed to delete student: ' . $e->getMessage());
    }
}

/**
 * Register face data for student
 */
function registerFace() {
    if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
        errorResponse('Method not allowed', 405);
    }
    
    $user = requireAuth(['admin', 'teacher', 'student']);
    
    $studentId = $_POST['student_id'] ?? null;
    $faceData = $_POST['face_data'] ?? null;
    
    if (!$studentId || !$faceData) {
        errorResponse('Student ID and face data are required');
    }
    
    // If student role, they can only register their own face
    if ($user['role'] === 'student') {
        $db = Database::getInstance()->getConnection();
        $stmt = $db->prepare("SELECT id FROM students WHERE user_id = ? AND id = ?");
        $stmt->execute([$user['id'], $studentId]);
        if (!$stmt->fetch()) {
            errorResponse('Unauthorized', 403);
        }
    }
    
    try {
        // Save face data
        $faceFilename = 'face_' . $studentId . '_' . time() . '.dat';
        $faceFilePath = FACE_DATA_DIR . $faceFilename;
        file_put_contents($faceFilePath, base64_decode($faceData));
        
        $db = Database::getInstance()->getConnection();
        $stmt = $db->prepare("UPDATE students SET face_data = ?, face_registered = TRUE WHERE id = ?");
        $stmt->execute([$faceFilename, $studentId]);
        
        successResponse([
            'face_file' => $faceFilename
        ], 'Face registered successfully');
    } catch (Exception $e) {
        errorResponse('Failed to register face: ' . $e->getMessage());
    }
}

/**
 * Import students from CSV
 */
function importCSV() {
    if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
        errorResponse('Method not allowed', 405);
    }
    
    $user = requireAuth(['admin']);
    
    if (!isset($_FILES['csv_file'])) {
        errorResponse('CSV file is required');
    }
    
    $file = $_FILES['csv_file'];
    $filePath = $file['tmp_name'];
    
    if (!file_exists($filePath)) {
        errorResponse('File upload failed');
    }
    
    $db = Database::getInstance()->getConnection();
    $imported = 0;
    $errors = [];
    
    if (($handle = fopen($filePath, 'r')) !== FALSE) {
        $headers = fgetcsv($handle);
        
        while (($row = fgetcsv($handle)) !== FALSE) {
            try {
                $studentId = sanitizeInput($row[0]);
                $name = sanitizeInput($row[1]);
                $email = sanitizeInput($row[2]);
                $phone = sanitizeInput($row[3] ?? '');
                
                if (empty($studentId) || empty($name) || empty($email)) {
                    throw new Exception("Missing required fields for row: " . implode(',', $row));
                }
                
                $db->beginTransaction();
                
                // Check if student already exists
                $stmt = $db->prepare("SELECT id FROM students WHERE student_id = ?");
                $stmt->execute([$studentId]);
                if ($stmt->fetch()) {
                    throw new Exception("Student ID $studentId already exists");
                }
                
                // Create user
                $password = password_hash('student123', PASSWORD_DEFAULT);
                $stmt = $db->prepare("INSERT INTO users (email, password, role, name) VALUES (?, ?, 'student', ?)");
                $stmt->execute([$email, $password, $name]);
                $userId = $db->lastInsertId();
                
                // Create student
                $stmt = $db->prepare("INSERT INTO students (user_id, student_id, name, email, phone) VALUES (?, ?, ?, ?, ?)");
                $stmt->execute([$userId, $studentId, $name, $email, $phone]);
                
                $db->commit();
                $imported++;
                
            } catch (Exception $e) {
                $db->rollBack();
                $errors[] = $e->getMessage();
            }
        }
        fclose($handle);
    }
    
    successResponse([
        'imported' => $imported,
        'errors' => $errors
    ], "$imported students imported successfully");
}

/**
 * Export students to CSV
 */
function exportCSV() {
    $user = requireAuth(['admin', 'teacher']);
    
    $db = Database::getInstance()->getConnection();
    $stmt = $db->query("
        SELECT s.student_id, s.name, s.email, s.phone, s.face_registered, s.created_at
        FROM students s
        ORDER BY s.name ASC
    ");
    
    $students = $stmt->fetchAll();
    
    header('Content-Type: text/csv');
    header('Content-Disposition: attachment; filename="students_' . date('Y-m-d') . '.csv"');
    
    $output = fopen('php://output', 'w');
    fputcsv($output, ['Student ID', 'Name', 'Email', 'Phone', 'Face Registered', 'Created At']);
    
    foreach ($students as $student) {
        fputcsv($output, [
            $student['student_id'],
            $student['name'],
            $student['email'],
            $student['phone'],
            $student['face_registered'] ? 'Yes' : 'No',
            $student['created_at']
        ]);
    }
    
    fclose($output);
    exit;
}
?>