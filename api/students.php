<?php
// Copyright (c) 2026 Janat Yasser. All rights reserved.
/**
 * Attendly students API
 *   GET list, GET get, POST update (admin), POST delete (admin),
 *   POST import_csv (admin), GET export_csv (admin)
 * New students are created with auth.php?action=register.
 */

require_once __DIR__ . '/../config.php';

switch ($_GET['action'] ?? '') {
    case 'list':       listStudents(); break;
    case 'get':        getStudent(); break;
    case 'update':     updateStudent(); break;
    case 'delete':     deleteStudent(); break;
    case 'import_csv': importCSV(); break;
    case 'export_csv': exportCSV(); break;
    default:           errorResponse('Invalid action');
}

function castStudent($s) {
    foreach (['id', 'user_id', 'class_count'] as $k) if (isset($s[$k])) $s[$k] = (int) $s[$k];
    return $s;
}

/** Admins see everyone; teachers see the students enrolled in their classes. */
function listStudents() {
    $user = requireAuth(['admin', 'teacher']);
    $sql = "
        SELECT s.id, s.user_id, s.student_id AS student_number, s.name, s.email, s.phone, s.created_at,
               (SELECT COUNT(*) FROM enrollments e WHERE e.student_id = s.id AND e.status = 'active') AS class_count
        FROM students s
    ";
    $params = [];
    if ($user['role'] === 'teacher') {
        $sql .= " WHERE s.id IN (SELECT e.student_id FROM enrollments e JOIN classes c ON c.id = e.class_id
                                 WHERE c.teacher_id = ? AND e.status = 'active')";
        $params[] = teacherIdFor($user) ?: 0;
    }
    $sql .= ' ORDER BY s.name ASC';
    $stmt = db()->prepare($sql);
    $stmt->execute($params);
    successResponse(array_map('castStudent', $stmt->fetchAll()));
}

function getStudent() {
    $user = requireAuth();
    $studentId = intParam($_GET['id'] ?? null);
    if ($user['role'] === 'student') {
        $own = (int) studentIdFor($user);
        if ($studentId && $studentId !== $own) errorResponse('You can only see your own record', 403);
        $studentId = $own;
    }
    if (!$studentId) errorResponse('Student ID is required');

    if ($user['role'] === 'teacher') {
        $stmt = db()->prepare("SELECT 1 FROM enrollments e JOIN classes c ON c.id = e.class_id
                               WHERE e.student_id = ? AND c.teacher_id = ?");
        $stmt->execute([$studentId, teacherIdFor($user) ?: 0]);
        if (!$stmt->fetchColumn()) errorResponse('This student is not in any of your classes', 403);
    }

    $stmt = db()->prepare('SELECT id, user_id, student_id AS student_number, name, email, phone, created_at FROM students WHERE id = ?');
    $stmt->execute([$studentId]);
    $student = $stmt->fetch();
    if (!$student) errorResponse('Student not found', 404);
    $student = castStudent($student);

    $stmt = db()->prepare("
        SELECT e.class_id, e.status AS enrollment_status, e.drop_reason, e.dropped_at,
               c.name AS class_name, c.code AS class_code, c.schedule, c.absence_limit, t.name AS teacher_name,
               (SELECT COUNT(DISTINCT a2.date) FROM attendance a2 WHERE a2.class_id = c.id) AS class_sessions,
               SUM(a.status = 'present') AS present, SUM(a.status = 'absent') AS absent, SUM(a.status = 'excused') AS excused
        FROM enrollments e
        JOIN classes c ON c.id = e.class_id
        JOIN teachers t ON t.id = c.teacher_id
        LEFT JOIN attendance a ON a.class_id = c.id AND a.student_id = e.student_id
        WHERE e.student_id = ? AND (? = 0 OR c.teacher_id = ?)
        GROUP BY e.id, c.id, t.id
        ORDER BY c.name
    ");
    // Teachers only see this student's standing in their own classes
    $onlyTeacher = $user['role'] === 'teacher' ? (int) teacherIdFor($user) : 0;
    $stmt->execute([$studentId, $onlyTeacher, $onlyTeacher]);
    $student['classes'] = array_map(function ($r) {
        return [
            'class_id' => (int) $r['class_id'], 'class_name' => $r['class_name'], 'class_code' => $r['class_code'],
            'schedule' => $r['schedule'], 'teacher_name' => $r['teacher_name'],
            'enrollment_status' => $r['enrollment_status'], 'drop_reason' => $r['drop_reason'],
            'standing' => standingFrom((int) $r['present'], (int) $r['absent'], (int) $r['excused'],
                                       (int) $r['class_sessions'], (int) $r['absence_limit']),
        ];
    }, $stmt->fetchAll());

    successResponse($student);
}

function updateStudent() {
    requireMethod('POST');
    requireAuth(['admin']);
    $input = jsonInput();
    $id = intParam($input['id'] ?? null);
    if (!$id) errorResponse('Student ID is required');

    $stmt = db()->prepare('SELECT user_id FROM students WHERE id = ?');
    $stmt->execute([$id]);
    $userId = $stmt->fetchColumn();
    if (!$userId) errorResponse('Student not found', 404);

    $fields = [];
    if (isset($input['name'])) {
        $fields['name'] = cleanText($input['name'], 120);
        if ($fields['name'] === '') errorResponse('Name cannot be empty');
    }
    if (isset($input['email'])) {
        $fields['email'] = strtolower(cleanText($input['email']));
        if (!isValidEmail($fields['email'])) errorResponse('That email address is not valid');
        $stmt = db()->prepare('SELECT 1 FROM users WHERE email = ? AND id <> ?');
        $stmt->execute([$fields['email'], $userId]);
        if ($stmt->fetchColumn()) errorResponse('An account with that email already exists');
    }
    if (isset($input['phone'])) $fields['phone'] = cleanText($input['phone'], 40);
    if (!$fields) errorResponse('Nothing to update');

    $db = db();
    $db->beginTransaction();
    $set = implode(', ', array_map(function ($k) { return "$k = ?"; }, array_keys($fields)));
    $db->prepare("UPDATE students SET $set WHERE id = ?")->execute([...array_values($fields), $id]);
    // Keep the login account in step with the student record
    $userFields = array_intersect_key($fields, ['name' => 1, 'email' => 1]);
    if ($userFields) {
        $set = implode(', ', array_map(function ($k) { return "$k = ?"; }, array_keys($userFields)));
        $db->prepare("UPDATE users SET $set WHERE id = ?")->execute([...array_values($userFields), $userId]);
    }
    $db->commit();
    successResponse(['id' => $id], 'Student updated');
}

function deleteStudent() {
    requireMethod('POST');
    requireAuth(['admin']);
    $id = intParam(jsonInput()['id'] ?? null);
    if (!$id) errorResponse('Student ID is required');

    $stmt = db()->prepare('SELECT user_id FROM students WHERE id = ?');
    $stmt->execute([$id]);
    $userId = $stmt->fetchColumn();
    if (!$userId) errorResponse('Student not found', 404);

    // Deleting the user cascades to the student, their enrollments and attendance
    db()->prepare('DELETE FROM users WHERE id = ?')->execute([$userId]);
    successResponse(null, 'Student deleted');
}

/**
 * CSV columns: student_number, name, email[, phone]. The first row is a header.
 * Each new account gets a one-time password; they're returned so the admin can hand them out.
 */
function importCSV() {
    requireMethod('POST');
    requireAuth(['admin']);
    $file = $_FILES['csv_file'] ?? null;
    if (!$file || $file['error'] !== UPLOAD_ERR_OK || !is_uploaded_file($file['tmp_name'])) errorResponse('Upload a CSV file');
    if ($file['size'] > 1024 * 1024) errorResponse('The file is too big (1 MB max)');

    $db = db();
    $created = [];
    $errors = [];
    $handle = fopen($file['tmp_name'], 'r');
    fgetcsv($handle);   // header
    $line = 1;
    while (($row = fgetcsv($handle)) !== false) {
        $line++;
        $number = cleanText($row[0] ?? '', 40);
        $name = cleanText($row[1] ?? '', 120);
        $email = strtolower(cleanText($row[2] ?? ''));
        $phone = cleanText($row[3] ?? '', 40);
        if ($number === '' && $name === '' && $email === '') continue;
        if ($number === '' || $name === '' || !isValidEmail($email)) { $errors[] = "Line $line: needs a student number, name and valid email"; continue; }

        $dup = $db->prepare('SELECT (SELECT COUNT(*) FROM students WHERE student_id = ?) + (SELECT COUNT(*) FROM users WHERE email = ?)');
        $dup->execute([$number, $email]);
        if ($dup->fetchColumn() > 0) { $errors[] = "Line $line: $number or $email already exists"; continue; }

        $temp = generatePassword();
        $db->beginTransaction();
        try {
            $db->prepare("INSERT INTO users (email, password, role, name, must_change_password) VALUES (?, ?, 'student', ?, TRUE)")
               ->execute([$email, password_hash($temp, PASSWORD_DEFAULT), $name]);
            $db->prepare('INSERT INTO students (user_id, student_id, name, email, phone) VALUES (?, ?, ?, ?, ?)')
               ->execute([$db->lastInsertId(), $number, $name, $email, $phone]);
            $db->commit();
            $created[] = ['student_number' => $number, 'name' => $name, 'email' => $email, 'temporary_password' => $temp];
        } catch (Throwable $e) {
            $db->rollBack();
            error_log('[attendly] import line ' . $line . ': ' . $e->getMessage());
            $errors[] = "Line $line: could not be saved";
        }
    }
    fclose($handle);
    successResponse(['created' => $created, 'errors' => $errors], count($created) . ' students imported');
}

function exportCSV() {
    requireAuth(['admin']);
    $rows = db()->query('SELECT student_id, name, email, phone, created_at FROM students ORDER BY name')->fetchAll();
    header('Content-Type: text/csv; charset=utf-8');
    header('Content-Disposition: attachment; filename="students_' . date('Y-m-d') . '.csv"');
    $out = fopen('php://output', 'w');
    fputcsv($out, ['Student number', 'Name', 'Email', 'Phone', 'Created']);
    foreach ($rows as $r) fputcsv($out, array_map('csvSafe', array_values($r)));
    fclose($out);
    exit;
}
