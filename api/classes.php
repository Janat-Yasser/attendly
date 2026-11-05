<?php
// Copyright (c) 2026 Janat Yasser. All rights reserved.
/**
 * F.A.R.C.E. Classes API
 * Handles class and enrollment management
 */

require_once '../config.php';

$action = $_GET['action'] ?? '';

switch ($action) {
    case 'list':
        listClasses();
        break;
        
    case 'get':
        getClass();
        break;
        
    case 'create':
        createClass();
        break;
        
    case 'update':
        updateClass();
        break;
        
    case 'delete':
        deleteClass();
        break;
        
    case 'enroll':
        enrollStudent();
        break;
        
    case 'unenroll':
        unenrollStudent();
        break;
        
    case 'get_enrollments':
        getEnrollments();
        break;
        
    default:
        errorResponse('Invalid action');
}

/**
 * List all classes
 */
function listClasses() {
    $user = requireAuth();
    
    $db = Database::getInstance()->getConnection();
    
    $sql = "
        SELECT c.*, t.name as teacher_name, t.department,
               (SELECT COUNT(*) FROM enrollments WHERE class_id = c.id AND status = 'active') as student_count
        FROM classes c
        JOIN teachers t ON c.teacher_id = t.id
    ";
    
    $params = [];
    
    // Teachers only see their own classes
    if ($user['role'] === 'teacher') {
        $stmt = $db->prepare("SELECT id FROM teachers WHERE user_id = ?");
        $stmt->execute([$user['id']]);
        $teacher = $stmt->fetch();
        
        if ($teacher) {
            $sql .= " WHERE c.teacher_id = ?";
            $params[] = $teacher['id'];
        }
    }
    
    // Students only see enrolled classes
    if ($user['role'] === 'student') {
        $stmt = $db->prepare("SELECT id FROM students WHERE user_id = ?");
        $stmt->execute([$user['id']]);
        $student = $stmt->fetch();
        
        if ($student) {
            $sql .= " WHERE c.id IN (SELECT class_id FROM enrollments WHERE student_id = ? AND status = 'active')";
            $params[] = $student['id'];
        }
    }
    
    $sql .= " ORDER BY c.name ASC";
    
    $stmt = $db->prepare($sql);
    $stmt->execute($params);
    $classes = $stmt->fetchAll();
    
    successResponse($classes);
}

/**
 * Get single class
 */
function getClass() {
    $user = requireAuth();
    $classId = $_GET['id'] ?? null;
    
    if (!$classId) {
        errorResponse('Class ID is required');
    }
    
    $db = Database::getInstance()->getConnection();
    
    $stmt = $db->prepare("
        SELECT c.*, t.name as teacher_name, t.email as teacher_email, t.department
        FROM classes c
        JOIN teachers t ON c.teacher_id = t.id
        WHERE c.id = ?
    ");
    $stmt->execute([$classId]);
    $class = $stmt->fetch();
    
    if (!$class) {
        errorResponse('Class not found', 404);
    }
    
    // Get enrollments
    $stmt = $db->prepare("
        SELECT s.id, s.student_id, s.name, s.email, e.status as enrollment_status,
               e.enrollment_date, e.drop_reason, e.dropped_at
        FROM students s
        JOIN enrollments e ON s.id = e.student_id
        WHERE e.class_id = ?
        ORDER BY s.name ASC
    ");
    $stmt->execute([$classId]);
    $class['students'] = $stmt->fetchAll();
    
    successResponse($class);
}

/**
 * Create new class
 */
function createClass() {
    if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
        errorResponse('Method not allowed', 405);
    }
    
    $user = requireAuth(['teacher', 'admin']);
    
    $input = json_decode(file_get_contents('php://input'), true);
    
    $name = sanitizeInput($input['name'] ?? '');
    $code = sanitizeInput($input['code'] ?? '');
    $schedule = sanitizeInput($input['schedule'] ?? '');
    $startDate = $input['start_date'] ?? null;
    $endDate = $input['end_date'] ?? null;
    $absenceLimit = $input['absence_limit'] ?? 25;
    
    if (empty($name)) {
        errorResponse('Class name is required');
    }
    
    $db = Database::getInstance()->getConnection();
    
    // Get teacher ID
    $teacherId = $input['teacher_id'] ?? null;
    
    if ($user['role'] === 'teacher') {
        $stmt = $db->prepare("SELECT id FROM teachers WHERE user_id = ?");
        $stmt->execute([$user['id']]);
        $teacher = $stmt->fetch();
        $teacherId = $teacher['id'];
    }
    
    if (!$teacherId) {
        errorResponse('Teacher ID is required');
    }
    
    // Generate code if not provided
    if (empty($code)) {
        $code = strtoupper(substr($name, 0, 3)) . '_' . time();
    }
    
    try {
        // Check if code exists
        $stmt = $db->prepare("SELECT id FROM classes WHERE code = ?");
        $stmt->execute([$code]);
        if ($stmt->fetch()) {
            errorResponse('Class code already exists');
        }
        
        // Create class
        $stmt = $db->prepare("
            INSERT INTO classes (teacher_id, name, code, schedule, start_date, end_date, absence_limit)
            VALUES (?, ?, ?, ?, ?, ?, ?)
        ");
        $stmt->execute([$teacherId, $name, $code, $schedule, $startDate, $endDate, $absenceLimit]);
        
        $classId = $db->lastInsertId();
        
        successResponse([
            'id' => $classId,
            'name' => $name,
            'code' => $code
        ], 'Class created successfully');
        
    } catch (Exception $e) {
        errorResponse('Failed to create class: ' . $e->getMessage());
    }
}

/**
 * Update class
 */
function updateClass() {
    if ($_SERVER['REQUEST_METHOD'] !== 'POST' && $_SERVER['REQUEST_METHOD'] !== 'PUT') {
        errorResponse('Method not allowed', 405);
    }
    
    $user = requireAuth(['teacher', 'admin']);
    
    $input = json_decode(file_get_contents('php://input'), true);
    $classId = $input['id'] ?? null;
    
    if (!$classId) {
        errorResponse('Class ID is required');
    }
    
    $db = Database::getInstance()->getConnection();
    
    // Verify permission
    if ($user['role'] === 'teacher') {
        $stmt = $db->prepare("
            SELECT c.id FROM classes c
            JOIN teachers t ON c.teacher_id = t.id
            WHERE c.id = ? AND t.user_id = ?
        ");
        $stmt->execute([$classId, $user['id']]);
        if (!$stmt->fetch()) {
            errorResponse('Unauthorized', 403);
        }
    }
    
    $updates = [];
    $params = [];
    
    if (isset($input['name'])) {
        $updates[] = "name = ?";
        $params[] = sanitizeInput($input['name']);
    }
    if (isset($input['schedule'])) {
        $updates[] = "schedule = ?";
        $params[] = sanitizeInput($input['schedule']);
    }
    if (isset($input['start_date'])) {
        $updates[] = "start_date = ?";
        $params[] = $input['start_date'];
    }
    if (isset($input['end_date'])) {
        $updates[] = "end_date = ?";
        $params[] = $input['end_date'];
    }
    if (isset($input['absence_limit'])) {
        $updates[] = "absence_limit = ?";
        $params[] = $input['absence_limit'];
    }
    if (isset($input['status'])) {
        $updates[] = "status = ?";
        $params[] = sanitizeInput($input['status']);
    }
    
    if (empty($updates)) {
        errorResponse('No fields to update');
    }
    
    $params[] = $classId;
    $sql = "UPDATE classes SET " . implode(', ', $updates) . " WHERE id = ?";
    
    try {
        $stmt = $db->prepare($sql);
        $stmt->execute($params);
        successResponse(['id' => $classId], 'Class updated successfully');
    } catch (Exception $e) {
        errorResponse('Failed to update class: ' . $e->getMessage());
    }
}

/**
 * Delete class
 */
function deleteClass() {
    if ($_SERVER['REQUEST_METHOD'] !== 'POST' && $_SERVER['REQUEST_METHOD'] !== 'DELETE') {
        errorResponse('Method not allowed', 405);
    }
    
    $user = requireAuth(['admin']);
    
    $input = json_decode(file_get_contents('php://input'), true);
    $classId = $input['id'] ?? $_GET['id'] ?? null;
    
    if (!$classId) {
        errorResponse('Class ID is required');
    }
    
    $db = Database::getInstance()->getConnection();
    
    try {
        $stmt = $db->prepare("DELETE FROM classes WHERE id = ?");
        $stmt->execute([$classId]);
        successResponse(null, 'Class deleted successfully');
    } catch (Exception $e) {
        errorResponse('Failed to delete class: ' . $e->getMessage());
    }
}

/**
 * Enroll student in class
 */
function enrollStudent() {
    if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
        errorResponse('Method not allowed', 405);
    }
    
    $user = requireAuth(['teacher', 'admin']);
    
    $input = json_decode(file_get_contents('php://input'), true);
    
    $classId = $input['class_id'] ?? null;
    $studentId = $input['student_id'] ?? null;
    
    if (!$classId || !$studentId) {
        errorResponse('Class ID and Student ID are required');
    }
    
    $db = Database::getInstance()->getConnection();
    
    try {
        // Check if already enrolled
        $stmt = $db->prepare("SELECT id, status FROM enrollments WHERE class_id = ? AND student_id = ?");
        $stmt->execute([$classId, $studentId]);
        $existing = $stmt->fetch();
        
        if ($existing) {
            if ($existing['status'] === 'active') {
                errorResponse('Student already enrolled');
            } else {
                // Re-activate enrollment
                $stmt = $db->prepare("UPDATE enrollments SET status = 'active', enrollment_date = NOW() WHERE id = ?");
                $stmt->execute([$existing['id']]);
                successResponse(null, 'Student re-enrolled successfully');
                return;
            }
        }
        
        // Create enrollment
        $stmt = $db->prepare("INSERT INTO enrollments (class_id, student_id) VALUES (?, ?)");
        $stmt->execute([$classId, $studentId]);
        
        successResponse([
            'class_id' => $classId,
            'student_id' => $studentId
        ], 'Student enrolled successfully');
        
    } catch (Exception $e) {
        errorResponse('Failed to enroll student: ' . $e->getMessage());
    }
}

/**
 * Unenroll student from class
 */
function unenrollStudent() {
    if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
        errorResponse('Method not allowed', 405);
    }
    
    $user = requireAuth(['teacher', 'admin']);
    
    $input = json_decode(file_get_contents('php://input'), true);
    
    $classId = $input['class_id'] ?? null;
    $studentId = $input['student_id'] ?? null;
    $reason = sanitizeInput($input['reason'] ?? 'Manual unenrollment');
    
    if (!$classId || !$studentId) {
        errorResponse('Class ID and Student ID are required');
    }
    
    $db = Database::getInstance()->getConnection();
    
    try {
        $stmt = $db->prepare("
            UPDATE enrollments 
            SET status = 'dropped', drop_reason = ?, dropped_at = NOW()
            WHERE class_id = ? AND student_id = ? AND status = 'active'
        ");
        $stmt->execute([$reason, $classId, $studentId]);
        
        successResponse(null, 'Student unenrolled successfully');
    } catch (Exception $e) {
        errorResponse('Failed to unenroll student: ' . $e->getMessage());
    }
}

/**
 * Get enrollments
 */
function getEnrollments() {
    $user = requireAuth();
    
    $classId = $_GET['class_id'] ?? null;
    $studentId = $_GET['student_id'] ?? null;
    
    if (!$classId && !$studentId) {
        errorResponse('Either class_id or student_id is required');
    }
    
    $db = Database::getInstance()->getConnection();
    
    if ($classId) {
        $stmt = $db->prepare("
            SELECT e.*, s.student_id as student_number, s.name as student_name, s.email as student_email
            FROM enrollments e
            JOIN students s ON e.student_id = s.id
            WHERE e.class_id = ?
            ORDER BY s.name ASC
        ");
        $stmt->execute([$classId]);
    } else {
        $stmt = $db->prepare("
            SELECT e.*, c.name as class_name, c.code as class_code, t.name as teacher_name
            FROM enrollments e
            JOIN classes c ON e.class_id = c.id
            JOIN teachers t ON c.teacher_id = t.id
            WHERE e.student_id = ?
            ORDER BY c.name ASC
        ");
        $stmt->execute([$studentId]);
    }
    
    $enrollments = $stmt->fetchAll();
    successResponse($enrollments);
}
?>