<?php
// Copyright (c) 2026 Janat Yasser. All rights reserved.
/**
 * Attendly attendance API
 *   POST save_session   - the whole roster for one class and date (the main way to take attendance)
 *   POST mark           - one student
 *   GET  get_class_attendance, GET get_student_attendance
 *   POST excuse         - turn one mark into "excused" with a note
 *   POST cancel_session - a cancelled lecture: every absence that day becomes excused
 *   GET  report         - CSV for one class and month
 *   GET  overview       - admin dashboard numbers and the at-risk list
 * Teachers can only touch the classes they teach.
 */

require_once __DIR__ . '/../config.php';

const STATUSES = ['present', 'absent', 'excused'];

switch ($_GET['action'] ?? '') {
    case 'save_session':           saveSession(); break;
    case 'mark':                   markOne(); break;
    case 'get_class_attendance':   getClassAttendance(); break;
    case 'get_student_attendance': getStudentAttendance(); break;
    case 'excuse':                 excuse(); break;
    case 'cancel_session':         cancelSession(); break;
    case 'report':                 report(); break;
    case 'overview':               overview(); break;
    default:                       errorResponse('Invalid action');
}

function readDate($value) {
    $date = $value ?: date('Y-m-d');
    if (!isValidDate($date)) errorResponse('Date must look like 2026-11-05');
    if ($date > date('Y-m-d')) errorResponse("You can't take attendance for a future date");
    return $date;
}

function upsertMark($classId, $studentId, $date, $status, $userId, $notes = null) {
    db()->prepare('
        INSERT INTO attendance (class_id, student_id, date, status, notes, marked_by)
        VALUES (?, ?, ?, ?, ?, ?)
        ON DUPLICATE KEY UPDATE status = VALUES(status), notes = VALUES(notes), marked_by = VALUES(marked_by)
    ')->execute([$classId, $studentId, $date, $status, $notes, $userId]);
}

function saveSession() {
    requireMethod('POST');
    $user = requireAuth(['teacher', 'admin']);
    $input = jsonInput();
    $class = requireClassAccess($user, $input['class_id'] ?? null);
    $date = readDate($input['date'] ?? null);
    $marks = $input['marks'] ?? [];
    if (!is_array($marks) || !$marks) errorResponse('No attendance to save');

    $stmt = db()->prepare("SELECT student_id FROM enrollments WHERE class_id = ? AND status = 'active'");
    $stmt->execute([$class['id']]);
    $enrolled = array_map('intval', $stmt->fetchAll(PDO::FETCH_COLUMN));

    $clean = [];
    foreach ($marks as $m) {
        $sid = intParam($m['student_id'] ?? null);
        $status = $m['status'] ?? '';
        if (!$sid || !in_array($sid, $enrolled, true)) errorResponse('Every student must be enrolled in this class');
        if (!in_array($status, STATUSES, true)) errorResponse('Status must be present, absent or excused');
        $clean[$sid] = [$status, cleanText($m['notes'] ?? '') ?: null];
    }

    $db = db();
    $db->beginTransaction();
    foreach ($clean as $sid => [$status, $notes]) upsertMark($class['id'], $sid, $date, $status, $user['id'], $notes);
    $db->commit();

    successResponse(['class_id' => (int) $class['id'], 'date' => $date, 'saved' => count($clean)], 'Attendance saved');
}

function markOne() {
    requireMethod('POST');
    $user = requireAuth(['teacher', 'admin']);
    $input = jsonInput();
    $class = requireClassAccess($user, $input['class_id'] ?? null);
    $studentId = intParam($input['student_id'] ?? null);
    $status = $input['status'] ?? '';
    $date = readDate($input['date'] ?? null);

    if (!$studentId || !isActivelyEnrolled($class['id'], $studentId)) errorResponse('That student is not enrolled in this class');
    if (!in_array($status, STATUSES, true)) errorResponse('Status must be present, absent or excused');

    upsertMark($class['id'], $studentId, $date, $status, $user['id'], cleanText($input['notes'] ?? '') ?: null);
    successResponse([
        'class_id' => (int) $class['id'], 'student_id' => $studentId, 'date' => $date, 'status' => $status,
        'standing' => absenceStanding($class['id'], $studentId, $class['absence_limit']),
    ], 'Attendance saved');
}

function getClassAttendance() {
    $user = requireAuth(['teacher', 'admin']);
    $class = requireClassAccess($user, $_GET['class_id'] ?? null);

    $sql = '
        SELECT a.id, a.date, a.status, a.notes, a.student_id, s.student_id AS student_number,
               s.name AS student_name, u.name AS marked_by_name
        FROM attendance a
        JOIN students s ON a.student_id = s.id
        LEFT JOIN users u ON a.marked_by = u.id
        WHERE a.class_id = ?
    ';
    $params = [$class['id']];
    foreach (['start_date' => '>=', 'end_date' => '<='] as $k => $op) {
        if (empty($_GET[$k])) continue;
        if (!isValidDate($_GET[$k])) errorResponse("$k must be a date");
        $sql .= " AND a.date $op ?";
        $params[] = $_GET[$k];
    }
    if (!empty($_GET['date'])) {
        if (!isValidDate($_GET['date'])) errorResponse('date must be a date');
        $sql .= ' AND a.date = ?';
        $params[] = $_GET['date'];
    }
    $sql .= ' ORDER BY a.date DESC, s.name ASC';

    $stmt = db()->prepare($sql);
    $stmt->execute($params);
    $rows = $stmt->fetchAll();
    foreach ($rows as &$r) { $r['id'] = (int) $r['id']; $r['student_id'] = (int) $r['student_id']; }
    successResponse($rows);
}

function getStudentAttendance() {
    $user = requireAuth();
    $studentId = intParam($_GET['student_id'] ?? null);
    $classId = intParam($_GET['class_id'] ?? null);

    if ($user['role'] === 'student') {
        $own = (int) studentIdFor($user);
        if ($studentId && $studentId !== $own) errorResponse('You can only see your own attendance', 403);
        $studentId = $own;
    }
    if (!$studentId) errorResponse('Student ID is required');

    $sql = '
        SELECT a.id, a.date, a.status, a.notes, c.id AS class_id, c.name AS class_name, c.code AS class_code,
               t.name AS teacher_name
        FROM attendance a
        JOIN classes c ON a.class_id = c.id
        JOIN teachers t ON c.teacher_id = t.id
        WHERE a.student_id = ?
    ';
    $params = [$studentId];
    if ($user['role'] === 'teacher') {   // only the teacher's own classes
        $sql .= ' AND c.teacher_id = ?';
        $params[] = teacherIdFor($user) ?: 0;
    }
    if ($classId) {
        $sql .= ' AND c.id = ?';
        $params[] = $classId;
    }
    $sql .= ' ORDER BY a.date DESC, c.name';

    $stmt = db()->prepare($sql);
    $stmt->execute($params);
    $rows = $stmt->fetchAll();
    foreach ($rows as &$r) { $r['id'] = (int) $r['id']; $r['class_id'] = (int) $r['class_id']; }
    successResponse($rows);
}

function excuse() {
    requireMethod('POST');
    $user = requireAuth(['teacher', 'admin']);
    $input = jsonInput();
    $id = intParam($input['attendance_id'] ?? null);
    if (!$id) errorResponse('Attendance ID is required');

    $stmt = db()->prepare('SELECT class_id FROM attendance WHERE id = ?');
    $stmt->execute([$id]);
    $classId = $stmt->fetchColumn();
    if (!$classId) errorResponse('Attendance record not found', 404);
    requireClassAccess($user, $classId);

    $notes = cleanText($input['notes'] ?? '') ?: 'Excused by ' . $user['name'];
    db()->prepare("UPDATE attendance SET status = 'excused', notes = ?, marked_by = ? WHERE id = ?")
        ->execute([$notes, $user['id'], $id]);
    successResponse(null, 'Absence excused');
}

function cancelSession() {
    requireMethod('POST');
    $user = requireAuth(['teacher', 'admin']);
    $input = jsonInput();
    $class = requireClassAccess($user, $input['class_id'] ?? null);
    $date = readDate($input['date'] ?? null);

    $stmt = db()->prepare("UPDATE attendance SET status = 'excused', notes = 'Lecture cancelled', marked_by = ?
                           WHERE class_id = ? AND date = ? AND status = 'absent'");
    $stmt->execute([$user['id'], $class['id'], $date]);
    successResponse(['excused' => $stmt->rowCount()], 'Lecture cancelled; absences that day are excused');
}

function report() {
    $user = requireAuth(['teacher', 'admin']);
    $class = requireClassAccess($user, $_GET['class_id'] ?? null);
    $month = $_GET['month'] ?? date('Y-m');
    if (!preg_match('/^\d{4}-\d{2}$/', $month) || !isValidDate("$month-01")) errorResponse('Month must look like 2026-11');
    $start = "$month-01";
    $end = date('Y-m-t', strtotime($start));

    $stmt = db()->prepare("
        SELECT s.student_id, s.name,
               SUM(a.status = 'present') AS present, SUM(a.status = 'absent') AS absent, SUM(a.status = 'excused') AS excused
        FROM enrollments e
        JOIN students s ON s.id = e.student_id
        LEFT JOIN attendance a ON a.student_id = s.id AND a.class_id = e.class_id AND a.date BETWEEN ? AND ?
        WHERE e.class_id = ?
        GROUP BY s.id ORDER BY s.name
    ");
    $stmt->execute([$start, $end, $class['id']]);

    header('Content-Type: text/csv; charset=utf-8');
    header('Content-Disposition: attachment; filename="attendance_' . preg_replace('/[^A-Za-z0-9_-]/', '', $class['code']) . "_$month.csv\"");
    $out = fopen('php://output', 'w');
    fputcsv($out, ['Student number', 'Name', 'Present', 'Absent', 'Excused', 'Absence %']);
    foreach ($stmt->fetchAll() as $r) {
        $counted = (int) $r['present'] + (int) $r['absent'];
        fputcsv($out, [csvSafe($r['student_id']), csvSafe($r['name']), (int) $r['present'], (int) $r['absent'], (int) $r['excused'],
                       $counted ? round($r['absent'] / $counted * 100, 1) : 0]);
    }
    fclose($out);
    exit;
}

/** Numbers for the admin dashboard, plus every student at risk or over a class's limit. */
function overview() {
    requireAuth(['admin']);
    $db = db();
    $counts = $db->query("
        SELECT (SELECT COUNT(*) FROM students) AS students,
               (SELECT COUNT(*) FROM teachers) AS teachers,
               (SELECT COUNT(*) FROM classes WHERE status = 'active') AS classes,
               (SELECT COUNT(*) FROM attendance) AS records
    ")->fetch();

    $rate = $db->query("
        SELECT SUM(status = 'present') AS present, SUM(status = 'absent') AS absent
        FROM attendance WHERE date >= CURDATE() - INTERVAL 30 DAY
    ")->fetch();
    $counted = (int) $rate['present'] + (int) $rate['absent'];

    $rows = $db->query("
        SELECT s.id AS student_id, s.name AS student_name, s.student_id AS student_number,
               c.id AS class_id, c.name AS class_name, c.absence_limit,
               (SELECT COUNT(DISTINCT a2.date) FROM attendance a2 WHERE a2.class_id = c.id) AS class_sessions,
               SUM(a.status = 'present') AS present, SUM(a.status = 'absent') AS absent, SUM(a.status = 'excused') AS excused
        FROM enrollments e
        JOIN students s ON s.id = e.student_id
        JOIN classes c ON c.id = e.class_id
        LEFT JOIN attendance a ON a.student_id = s.id AND a.class_id = c.id
        WHERE e.status = 'active' AND c.status = 'active'
        GROUP BY e.id, s.id, c.id
    ")->fetchAll();

    $atRisk = [];
    foreach ($rows as $r) {
        $st = standingFrom((int) $r['present'], (int) $r['absent'], (int) $r['excused'], (int) $r['class_sessions'], (int) $r['absence_limit']);
        if ($st['standing'] === 'ok') continue;
        $atRisk[] = [
            'student_id' => (int) $r['student_id'], 'student_name' => $r['student_name'], 'student_number' => $r['student_number'],
            'class_id' => (int) $r['class_id'], 'class_name' => $r['class_name'], 'standing' => $st,
        ];
    }
    usort($atRisk, function ($a, $b) { return $b['standing']['absence_rate'] <=> $a['standing']['absence_rate']; });

    successResponse([
        'students' => (int) $counts['students'], 'teachers' => (int) $counts['teachers'],
        'classes' => (int) $counts['classes'], 'records' => (int) $counts['records'],
        'attendance_rate_30d' => $counted ? round($rate['present'] / $counted * 100, 1) : null,
        'at_risk' => $atRisk,
    ]);
}
