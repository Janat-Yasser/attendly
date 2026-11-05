<?php
// Copyright (c) 2026 Janat Yasser. All rights reserved.
/**
 * Attendly classes API
 *   GET list, GET get, POST create, POST update, POST delete (admin),
 *   POST enroll, POST unenroll
 * Teachers can only see and change the classes they teach.
 */

require_once __DIR__ . '/../config.php';

switch ($_GET['action'] ?? '') {
    case 'list':     listClasses(); break;
    case 'get':      getClass(); break;
    case 'create':   createClass(); break;
    case 'update':   updateClass(); break;
    case 'delete':   deleteClass(); break;
    case 'enroll':   enrollStudent(); break;
    case 'unenroll': unenrollStudent(); break;
    default:         errorResponse('Invalid action');
}

function listClasses() {
    $user = requireAuth();
    $sql = "
        SELECT c.*, t.name AS teacher_name, t.department,
               (SELECT COUNT(*) FROM enrollments e WHERE e.class_id = c.id AND e.status = 'active') AS student_count,
               (SELECT COUNT(DISTINCT a.date) FROM attendance a WHERE a.class_id = c.id) AS session_count
        FROM classes c
        JOIN teachers t ON c.teacher_id = t.id
    ";
    $params = [];
    if ($user['role'] === 'teacher') {
        $sql .= ' WHERE c.teacher_id = ?';
        $params[] = teacherIdFor($user) ?: 0;
    } elseif ($user['role'] === 'student') {
        $sql .= " WHERE c.id IN (SELECT class_id FROM enrollments WHERE student_id = ? AND status = 'active')";
        $params[] = studentIdFor($user) ?: 0;
    }
    $sql .= ' ORDER BY c.name ASC';

    $stmt = db()->prepare($sql);
    $stmt->execute($params);
    successResponse(array_map('castClass', $stmt->fetchAll()));
}

function castClass($c) {
    foreach (['id', 'teacher_id', 'absence_limit', 'student_count', 'session_count'] as $k) {
        if (isset($c[$k])) $c[$k] = (int) $c[$k];
    }
    return $c;
}

function getClass() {
    $user = requireAuth();
    $classId = intParam($_GET['id'] ?? null);
    if (!$classId) errorResponse('Class ID is required');

    if ($user['role'] === 'student') {
        if (!isActivelyEnrolled($classId, studentIdFor($user))) errorResponse('You are not enrolled in this class', 403);
    } else {
        requireClassAccess($user, $classId);
    }

    $stmt = db()->prepare('
        SELECT c.*, t.name AS teacher_name, t.email AS teacher_email, t.department
        FROM classes c JOIN teachers t ON c.teacher_id = t.id
        WHERE c.id = ?
    ');
    $stmt->execute([$classId]);
    $class = castClass($stmt->fetch());

    // Students see the class, not their classmates
    if ($user['role'] === 'student') successResponse($class);

    $sessions = db()->prepare('SELECT COUNT(DISTINCT date) FROM attendance WHERE class_id = ?');
    $sessions->execute([$classId]);
    $sessionCount = (int) $sessions->fetchColumn();
    $class['session_count'] = $sessionCount;

    $stmt = db()->prepare("
        SELECT s.id, s.student_id AS student_number, s.name, s.email, s.user_id,
               e.status AS enrollment_status, e.enrollment_date, e.drop_reason, e.dropped_at,
               SUM(a.status = 'present') AS present,
               SUM(a.status = 'absent')  AS absent,
               SUM(a.status = 'excused') AS excused
        FROM enrollments e
        JOIN students s ON s.id = e.student_id
        LEFT JOIN attendance a ON a.student_id = s.id AND a.class_id = e.class_id
        WHERE e.class_id = ?
        GROUP BY s.id, e.id
        ORDER BY e.status = 'dropped', s.name ASC
    ");
    $stmt->execute([$classId]);
    $class['students'] = array_map(function ($s) use ($class, $sessionCount) {
        $s['id'] = (int) $s['id'];
        $s['user_id'] = (int) $s['user_id'];
        return $s + ['standing' => standingFrom((int) $s['present'], (int) $s['absent'], (int) $s['excused'],
                                                $sessionCount, $class['absence_limit'])];
    }, $stmt->fetchAll());

    successResponse($class);
}

function readClassFields($input, $partial) {
    $fields = [];
    if (!$partial || array_key_exists('name', $input)) {
        $fields['name'] = cleanText($input['name'] ?? '', 160);
        if ($fields['name'] === '') errorResponse('Class name is required');
    }
    if (array_key_exists('schedule', $input)) $fields['schedule'] = cleanText($input['schedule'], 160);
    foreach (['start_date', 'end_date'] as $k) {
        if (!array_key_exists($k, $input)) continue;
        $v = $input[$k] === '' ? null : $input[$k];
        if ($v !== null && !isValidDate($v)) errorResponse("$k must be a date like 2026-09-01");
        $fields[$k] = $v;
    }
    if (!$partial || array_key_exists('absence_limit', $input)) {
        $limit = filter_var($input['absence_limit'] ?? 25, FILTER_VALIDATE_INT, ['options' => ['min_range' => 1, 'max_range' => 100]]);
        if ($limit === false) errorResponse('Absence limit must be a whole number from 1 to 100');
        $fields['absence_limit'] = $limit;
    }
    if (array_key_exists('status', $input)) {
        if (!in_array($input['status'], ['active', 'archived'], true)) errorResponse('Invalid status');
        $fields['status'] = $input['status'];
    }
    return $fields;
}

function createClass() {
    requireMethod('POST');
    $user = requireAuth(['teacher', 'admin']);
    $input = jsonInput();
    $fields = readClassFields($input, false);

    $teacherId = $user['role'] === 'teacher' ? teacherIdFor($user) : intParam($input['teacher_id'] ?? null);
    if (!$teacherId) errorResponse('Choose a teacher for this class');
    $stmt = db()->prepare('SELECT 1 FROM teachers WHERE id = ?');
    $stmt->execute([$teacherId]);
    if (!$stmt->fetchColumn()) errorResponse('That teacher does not exist');

    $code = strtoupper(cleanText($input['code'] ?? '', 40));
    if ($code === '') {
        $code = strtoupper(preg_replace('/[^A-Za-z]/', '', $fields['name'])) ?: 'CLS';
        $code = substr($code, 0, 4) . '-' . strtoupper(bin2hex(random_bytes(2)));
    }
    $stmt = db()->prepare('SELECT 1 FROM classes WHERE code = ?');
    $stmt->execute([$code]);
    if ($stmt->fetchColumn()) errorResponse('That class code is already in use');

    $fields['teacher_id'] = $teacherId;
    $fields['code'] = $code;
    $cols = array_keys($fields);
    db()->prepare('INSERT INTO classes (' . implode(', ', $cols) . ') VALUES (' . rtrim(str_repeat('?, ', count($cols)), ', ') . ')')
        ->execute(array_values($fields));

    successResponse(['id' => (int) db()->lastInsertId(), 'name' => $fields['name'], 'code' => $code], 'Class created');
}

function updateClass() {
    requireMethod('POST');
    $user = requireAuth(['teacher', 'admin']);
    $input = jsonInput();
    $class = requireClassAccess($user, $input['id'] ?? null);
    $fields = readClassFields($input, true);
    if (!$fields) errorResponse('Nothing to update');

    $set = implode(', ', array_map(function ($k) { return "$k = ?"; }, array_keys($fields)));
    db()->prepare("UPDATE classes SET $set WHERE id = ?")->execute([...array_values($fields), $class['id']]);
    successResponse(['id' => (int) $class['id']], 'Class updated');
}

function deleteClass() {
    requireMethod('POST');
    requireAuth(['admin']);
    $classId = intParam(jsonInput()['id'] ?? null);
    if (!$classId) errorResponse('Class ID is required');
    $stmt = db()->prepare('DELETE FROM classes WHERE id = ?');
    $stmt->execute([$classId]);
    if (!$stmt->rowCount()) errorResponse('Class not found', 404);
    successResponse(null, 'Class deleted');
}

function enrollStudent() {
    requireMethod('POST');
    $user = requireAuth(['teacher', 'admin']);
    $input = jsonInput();
    $class = requireClassAccess($user, $input['class_id'] ?? null);
    $studentId = intParam($input['student_id'] ?? null);
    if (!$studentId) errorResponse('Student ID is required');

    $stmt = db()->prepare('SELECT 1 FROM students WHERE id = ?');
    $stmt->execute([$studentId]);
    if (!$stmt->fetchColumn()) errorResponse('Student not found', 404);

    $stmt = db()->prepare('SELECT id, status FROM enrollments WHERE class_id = ? AND student_id = ?');
    $stmt->execute([$class['id'], $studentId]);
    $existing = $stmt->fetch();

    if ($existing && $existing['status'] === 'active') errorResponse('Student is already enrolled');
    if ($existing) {
        db()->prepare("UPDATE enrollments SET status = 'active', enrollment_date = NOW(), drop_reason = NULL, dropped_at = NULL WHERE id = ?")
            ->execute([$existing['id']]);
        successResponse(null, 'Student re-enrolled');
    }
    db()->prepare('INSERT INTO enrollments (class_id, student_id) VALUES (?, ?)')->execute([$class['id'], $studentId]);
    successResponse(['class_id' => (int) $class['id'], 'student_id' => $studentId], 'Student enrolled');
}

function unenrollStudent() {
    requireMethod('POST');
    $user = requireAuth(['teacher', 'admin']);
    $input = jsonInput();
    $class = requireClassAccess($user, $input['class_id'] ?? null);
    $studentId = intParam($input['student_id'] ?? null);
    if (!$studentId) errorResponse('Student ID is required');
    $reason = cleanText($input['reason'] ?? '') ?: 'Removed by ' . $user['name'];

    $stmt = db()->prepare("UPDATE enrollments SET status = 'dropped', drop_reason = ?, dropped_at = NOW()
                           WHERE class_id = ? AND student_id = ? AND status = 'active'");
    $stmt->execute([$reason, $class['id'], $studentId]);
    if (!$stmt->rowCount()) errorResponse('Student is not enrolled in this class', 404);
    successResponse(null, 'Student removed from class');
}
