<?php
// Copyright (c) 2026 Janat Yasser. All rights reserved.
/**
 * F.A.R.C.E. Attendance API
 * Handles attendance marking and face recognition
 */

require_once '../config.php';

$action = $_GET['action'] ?? '';

switch ($action) {
    case 'mark':
        markAttendance();
        break;
        
    case 'mark_face':
        markAttendanceWithFace();
        break;
        
    case 'bulk_mark':
        bulkMarkAttendance();
        break;
        
    case 'get_class_attendance':
        getClassAttendance();
        break;
        
    case 'get_student_attendance':
        getStudentAttendance();
        break;
        
    case 'excuse_absence':
        excuseAbsence();
        break;
        
    case 'cancel_lecture':
        cancelLecture();
        break;
        
    case 'generate_report':
        generateReport();
        break;
        
    default:
        errorResponse('Invalid action');
}

/**
 * Mark attendance manually
 */
function markAttendance() {
    if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
        errorResponse('Method not allowed', 405);
    }
    
    $user = requireAuth(['teacher', 'admin']);
    
    $input = json_decode(file_get_contents('php://input'), true);
    
    $classId = $input['class_id'] ?? $input['classId'] ?? null;
    $studentId = $input['student_id'] ?? $input['studentId'] ?? null;
    $date = $input['date'] ?? date('Y-m-d');
    $status = $input['status'] ?? 'present';
    
    if (!$classId || !$studentId) {
        errorResponse('Class ID and Student ID are required');
    }
    
    if (!in_array($status, ['present', 'absent', 'excused'])) {
        errorResponse('Invalid status');
    }
    
    $db = Database::getInstance()->getConnection();
    
    try {
        // Verify enrollment
        $stmt = $db->prepare("SELECT id FROM enrollments WHERE class_id = ? AND student_id = ? AND status = 'active'");
        $stmt->execute([$classId, $studentId]);
        if (!$stmt->fetch()) {
            errorResponse('Student not enrolled in this class');
        }
        
        // Insert or update attendance
        $stmt = $db->prepare("
            INSERT INTO attendance (class_id, student_id, date, status, marked_by)
            VALUES (?, ?, ?, ?, ?)
            ON DUPLICATE KEY UPDATE 
                status = VALUES(status),
                marked_by = VALUES(marked_by),
                updated_at = CURRENT_TIMESTAMP
        ");
        $stmt->execute([$classId, $studentId, $date, $status, $user['id']]);
        
        // Check if student should be dropped
        checkStudentDropStatus($studentId, $classId);
        
        successResponse([
            'class_id' => $classId,
            'student_id' => $studentId,
            'date' => $date,
            'status' => $status
        ], 'Attendance marked successfully');
        
    } catch (Exception $e) {
        errorResponse('Failed to mark attendance: ' . $e->getMessage());
    }
}

/**
 * Mark attendance with face recognition
 */
function markAttendanceWithFace() {
    if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
        errorResponse('Method not allowed', 405);
    }
    
    $user = requireAuth(['teacher', 'admin']);
    
    $classId = $_POST['class_id'] ?? null;
    $faceImage = $_POST['face_image'] ?? null;
    $date = $_POST['date'] ?? date('Y-m-d');
    
    if (!$classId || !$faceImage) {
        errorResponse('Class ID and face image are required');
    }
    
    $db = Database::getInstance()->getConnection();
    
    try {
        // Get enrolled students with face data
        $stmt = $db->prepare("
            SELECT s.id, s.name, s.face_data
            FROM students s
            JOIN enrollments e ON s.id = e.student_id
            WHERE e.class_id = ? AND e.status = 'active' AND s.face_registered = TRUE
        ");
        $stmt->execute([$classId]);
        $enrolledStudents = $stmt->fetchAll();
        
        if (empty($enrolledStudents)) {
            errorResponse('No students with registered faces in this class');
        }
        
        // Perform face recognition
        $recognition = recognizeFace($faceImage, $enrolledStudents);
        
        if (!$recognition['success']) {
            errorResponse($recognition['message']);
        }
        
        $studentId = $recognition['student_id'];
        $confidence = $recognition['confidence'];
        
        // Mark attendance
        $stmt = $db->prepare("
            INSERT INTO attendance (class_id, student_id, date, status, confidence, marked_by)
            VALUES (?, ?, ?, 'present', ?, ?)
            ON DUPLICATE KEY UPDATE 
                status = 'present',
                confidence = VALUES(confidence),
                marked_by = VALUES(marked_by),
                updated_at = CURRENT_TIMESTAMP
        ");
        $stmt->execute([$classId, $studentId, $date, $confidence, $user['id']]);
        
        successResponse([
            'student_id' => $studentId,
            'student_name' => $recognition['student_name'],
            'confidence' => $confidence,
            'status' => 'present'
        ], 'Attendance marked via face recognition');
        
    } catch (Exception $e) {
        errorResponse('Failed to process face recognition: ' . $e->getMessage());
    }
}

/**
 * Recognize face (simulation - replace with actual face recognition)
 */
function recognizeFace($faceImage, $enrolledStudents) {
    // Decode base64 image
    $imageData = base64_decode(preg_replace('#^data:image/\w+;base64,#i', '', $faceImage));
    
    // Save temp image
    $tempFile = UPLOAD_DIR . 'temp_face_' . time() . '.jpg';
    file_put_contents($tempFile, $imageData);
    
    // In production, use actual face recognition library here
    // For demo, randomly select a student
    if (count($enrolledStudents) > 0) {
        $matchedStudent = $enrolledStudents[array_rand($enrolledStudents)];
        $confidence = 0.85 + (mt_rand() / mt_getrandmax()) * 0.14;
        
        // Clean up
        if (file_exists($tempFile)) {
            unlink($tempFile);
        }
        
        return [
            'success' => true,
            'student_id' => $matchedStudent['id'],
            'student_name' => $matchedStudent['name'],
            'confidence' => $confidence
        ];
    }
    
    // Clean up
    if (file_exists($tempFile)) {
        unlink($tempFile);
    }
    
    return [
        'success' => false,
        'message' => 'No face match found'
    ];
}

/**
 * Bulk mark attendance
 */
function bulkMarkAttendance() {
    if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
        errorResponse('Method not allowed', 405);
    }
    
    $user = requireAuth(['teacher', 'admin']);
    
    $input = json_decode(file_get_contents('php://input'), true);
    
    $classId = $input['class_id'] ?? null;
    $date = $input['date'] ?? date('Y-m-d');
    $attendanceData = $input['attendance'] ?? [];
    
    if (!$classId || empty($attendanceData)) {
        errorResponse('Class ID and attendance data are required');
    }
    
    $db = Database::getInstance()->getConnection();
    
    try {
        $db->beginTransaction();
        
        $stmt = $db->prepare("
            INSERT INTO attendance (class_id, student_id, date, status, marked_by)
            VALUES (?, ?, ?, ?, ?)
            ON DUPLICATE KEY UPDATE 
                status = VALUES(status),
                marked_by = VALUES(marked_by),
                updated_at = CURRENT_TIMESTAMP
        ");
        
        foreach ($attendanceData as $record) {
            $studentId = $record['student_id'];
            $status = $record['status'] ?? 'absent';
            
            $stmt->execute([$classId, $studentId, $date, $status, $user['id']]);
        }
        
        $db->commit();
        successResponse(['count' => count($attendanceData)], 'Bulk attendance marked successfully');
        
    } catch (Exception $e) {
        $db->rollBack();
        errorResponse('Failed to mark bulk attendance: ' . $e->getMessage());
    }
}

/**
 * Get class attendance
 */
function getClassAttendance() {
    $user = requireAuth(['teacher', 'admin']);
    
    $classId = $_GET['class_id'] ?? null;
    $startDate = $_GET['start_date'] ?? null;
    $endDate = $_GET['end_date'] ?? null;
    
    if (!$classId) {
        errorResponse('Class ID is required');
    }
    
    $db = Database::getInstance()->getConnection();
    
    $sql = "
        SELECT 
            a.date,
            a.status,
            a.confidence,
            s.id as student_id,
            s.student_id as student_number,
            s.name as student_name,
            u.name as marked_by_name
        FROM attendance a
        JOIN students s ON a.student_id = s.id
        LEFT JOIN users u ON a.marked_by = u.id
        WHERE a.class_id = ?
    ";
    
    $params = [$classId];
    
    if ($startDate) {
        $sql .= " AND a.date >= ?";
        $params[] = $startDate;
    }
    
    if ($endDate) {
        $sql .= " AND a.date <= ?";
        $params[] = $endDate;
    }
    
    $sql .= " ORDER BY a.date DESC, s.name ASC";
    
    try {
        $stmt = $db->prepare($sql);
        $stmt->execute($params);
        $records = $stmt->fetchAll();
        
        successResponse($records);
    } catch (Exception $e) {
        errorResponse('Failed to get attendance: ' . $e->getMessage());
    }
}

/**
 * Get student attendance
 */
function getStudentAttendance() {
    $user = requireAuth();
    
    $studentId = $_GET['student_id'] ?? null;
    $classId = $_GET['class_id'] ?? null;
    
    // Students can only view their own attendance
    if ($user['role'] === 'student') {
        $db = Database::getInstance()->getConnection();
        $stmt = $db->prepare("SELECT id FROM students WHERE user_id = ?");
        $stmt->execute([$user['id']]);
        $student = $stmt->fetch();
        if (!$student || ($studentId && $student['id'] != $studentId)) {
            errorResponse('Unauthorized', 403);
        }
        $studentId = $student['id'];
    }
    
    if (!$studentId) {
        errorResponse('Student ID is required');
    }
    
    $db = Database::getInstance()->getConnection();
    
    $sql = "
        SELECT 
            a.date,
            a.status,
            a.confidence,
            c.id as class_id,
            c.name as class_name,
            c.code as class_code,
            t.name as teacher_name
        FROM attendance a
        JOIN classes c ON a.class_id = c.id
        JOIN teachers t ON c.teacher_id = t.id
        WHERE a.student_id = ?
    ";
    
    $params = [$studentId];
    
    if ($classId) {
        $sql .= " AND a.class_id = ?";
        $params[] = $classId;
    }
    
    $sql .= " ORDER BY a.date DESC";
    
    try {
        $stmt = $db->prepare($sql);
        $stmt->execute($params);
        $records = $stmt->fetchAll();
        
        successResponse($records);
    } catch (Exception $e) {
        errorResponse('Failed to get attendance: ' . $e->getMessage());
    }
}

/**
 * Excuse an absence
 */
function excuseAbsence() {
    if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
        errorResponse('Method not allowed', 405);
    }
    
    $user = requireAuth(['teacher', 'admin']);
    
    $input = json_decode(file_get_contents('php://input'), true);
    
    $attendanceId = $input['attendance_id'] ?? null;
    $notes = sanitizeInput($input['notes'] ?? '');
    
    if (!$attendanceId) {
        errorResponse('Attendance ID is required');
    }
    
    $db = Database::getInstance()->getConnection();
    
    try {
        $stmt = $db->prepare("UPDATE attendance SET status = 'excused', notes = ? WHERE id = ?");
        $stmt->execute([$notes, $attendanceId]);
        
        successResponse(null, 'Absence excused successfully');
    } catch (Exception $e) {
        errorResponse('Failed to excuse absence: ' . $e->getMessage());
    }
}

/**
 * Cancel lecture (excuse all absences for a date)
 */
function cancelLecture() {
    if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
        errorResponse('Method not allowed', 405);
    }
    
    $user = requireAuth(['teacher', 'admin']);
    
    $input = json_decode(file_get_contents('php://input'), true);
    
    $classId = $input['class_id'] ?? null;
    $date = $input['date'] ?? date('Y-m-d');
    
    if (!$classId) {
        errorResponse('Class ID is required');
    }
    
    $db = Database::getInstance()->getConnection();
    
    try {
        $stmt = $db->prepare("
            UPDATE attendance 
            SET status = 'excused', notes = 'Lecture cancelled' 
            WHERE class_id = ? AND date = ? AND status = 'absent'
        ");
        $stmt->execute([$classId, $date]);
        
        $affectedRows = $stmt->rowCount();
        
        successResponse(['excused_count' => $affectedRows], 'Lecture cancelled, absences excused');
    } catch (Exception $e) {
        errorResponse('Failed to cancel lecture: ' . $e->getMessage());
    }
}

/**
 * Generate attendance report (CSV)
 */
function generateReport() {
    $user = requireAuth(['teacher', 'admin']);
    
    $classId = $_GET['class_id'] ?? null;
    $month = $_GET['month'] ?? date('Y-m');
    
    if (!$classId) {
        errorResponse('Class ID is required');
    }
    
    $db = Database::getInstance()->getConnection();
    
    try {
        // Get class info
        $stmt = $db->prepare("
            SELECT c.*, t.name as teacher_name
            FROM classes c
            JOIN teachers t ON c.teacher_id = t.id
            WHERE c.id = ?
        ");
        $stmt->execute([$classId]);
        $class = $stmt->fetch();
        
        if (!$class) {
            errorResponse('Class not found', 404);
        }
        
        // Get attendance summary for the month
        $startDate = $month . '-01';
        $endDate = date('Y-m-t', strtotime($startDate));
        
        $stmt = $db->prepare("
            SELECT 
                s.student_id,
                s.name,
                COUNT(CASE WHEN a.status = 'present' THEN 1 END) as present,
                COUNT(CASE WHEN a.status = 'absent' THEN 1 END) as absent,
                COUNT(CASE WHEN a.status = 'excused' THEN 1 END) as excused,
                COUNT(a.id) as total,
                ROUND((COUNT(CASE WHEN a.status = 'absent' THEN 1 END) / NULLIF(COUNT(a.id), 0)) * 100, 2) as absence_percentage
            FROM students s
            JOIN enrollments e ON s.id = e.student_id
            LEFT JOIN attendance a ON s.id = a.student_id AND a.class_id = ? AND a.date BETWEEN ? AND ?
            WHERE e.class_id = ?
            GROUP BY s.id
            ORDER BY s.name
        ");
        $stmt->execute([$classId, $startDate, $endDate, $classId]);
        $report = $stmt->fetchAll();
        
        // Export as CSV
        header('Content-Type: text/csv');
        header('Content-Disposition: attachment; filename="attendance_report_' . $class['code'] . '_' . $month . '.csv"');
        
        $output = fopen('php://output', 'w');
        fputcsv($output, ['Attendance Report - ' . $class['name']]);
        fputcsv($output, ['Teacher: ' . $class['teacher_name']]);
        fputcsv($output, ['Period: ' . $month]);
        fputcsv($output, []);
        fputcsv($output, ['Student ID', 'Name', 'Present', 'Absent', 'Excused', 'Total', 'Absence %']);
        
        foreach ($report as $row) {
            fputcsv($output, [
                $row['student_id'],
                $row['name'],
                $row['present'],
                $row['absent'],
                $row['excused'],
                $row['total'],
                $row['absence_percentage'] . '%'
            ]);
        }
        
        fclose($output);
        exit;
        
    } catch (Exception $e) {
        errorResponse('Failed to generate report: ' . $e->getMessage());
    }
}

/**
 * Check if student should be dropped
 */
function checkStudentDropStatus($studentId, $classId) {
    $db = Database::getInstance()->getConnection();
    
    try {
        // Get current stats
        $stmt = $db->prepare("
            SELECT 
                COUNT(CASE WHEN status = 'absent' THEN 1 END) as absent_count,
                COUNT(id) as total_count
            FROM attendance
            WHERE student_id = ? AND class_id = ?
        ");
        $stmt->execute([$studentId, $classId]);
        $stats = $stmt->fetch();
        
        if ($stats['total_count'] == 0) return;
        
        $absencePercentage = ($stats['absent_count'] / $stats['total_count']) * 100;
        
        // Get class absence limit
        $stmt = $db->prepare("SELECT absence_limit FROM classes WHERE id = ?");
        $stmt->execute([$classId]);
        $class = $stmt->fetch();
        
        if (!$class) return;
        
        // Check if should drop
        if ($absencePercentage >= $class['absence_limit']) {
            $stmt = $db->prepare("
                UPDATE enrollments 
                SET status = 'dropped', 
                    drop_reason = ?,
                    dropped_at = NOW()
                WHERE student_id = ? AND class_id = ? AND status = 'active'
            ");
            $stmt->execute([
                "Exceeded absence limit: {$absencePercentage}%",
                $studentId,
                $classId
            ]);
        }
    } catch (Exception $e) {
        // Log error but don't fail the request
        error_log("Failed to check drop status: " . $e->getMessage());
    }
}
?>