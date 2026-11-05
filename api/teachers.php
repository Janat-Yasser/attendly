<?php
// Copyright (c) 2026 Janat Yasser. All rights reserved.
/**
 * Attendly teachers API
 *   GET list (admin), POST delete (admin; only teachers with no classes)
 * New teachers are created with auth.php?action=register.
 */

require_once __DIR__ . '/../config.php';

switch ($_GET['action'] ?? '') {
    case 'list':   listTeachers(); break;
    case 'delete': deleteTeacher(); break;
    default:       errorResponse('Invalid action');
}

function listTeachers() {
    requireAuth(['admin']);
    $rows = db()->query('
        SELECT t.id, t.user_id, t.name, t.email, t.department, t.phone, t.created_at,
               (SELECT COUNT(*) FROM classes c WHERE c.teacher_id = t.id) AS class_count
        FROM teachers t ORDER BY t.name ASC
    ')->fetchAll();
    foreach ($rows as &$r) {
        foreach (['id', 'user_id', 'class_count'] as $k) $r[$k] = (int) $r[$k];
    }
    successResponse($rows);
}

function deleteTeacher() {
    requireMethod('POST');
    requireAuth(['admin']);
    $id = intParam(jsonInput()['id'] ?? null);
    if (!$id) errorResponse('Teacher ID is required');

    $stmt = db()->prepare('SELECT user_id, (SELECT COUNT(*) FROM classes WHERE teacher_id = t.id) AS n FROM teachers t WHERE id = ?');
    $stmt->execute([$id]);
    $t = $stmt->fetch();
    if (!$t) errorResponse('Teacher not found', 404);
    if ((int) $t['n'] > 0) errorResponse('Move or delete this teacher\'s classes first');

    db()->prepare('DELETE FROM users WHERE id = ?')->execute([$t['user_id']]);   // cascades to teachers
    successResponse(null, 'Teacher deleted');
}
