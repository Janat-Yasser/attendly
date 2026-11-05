<?php
// Copyright (c) 2026 Janat Yasser. All rights reserved.
/**
 * Attendly authentication API
 *   POST login, POST logout, GET check,
 *   POST register (admin), POST reset_password (admin), POST change_password
 */

require_once __DIR__ . '/../config.php';

switch ($_GET['action'] ?? '') {
    case 'login':           handleLogin(); break;
    case 'logout':          handleLogout(); break;
    case 'check':           checkSession(); break;
    case 'register':        handleRegister(); break;
    case 'reset_password':  resetPassword(); break;
    case 'change_password': changePassword(); break;
    default:                errorResponse('Invalid action');
}

function profileFor($user) {
    $data = [
        'id' => (int) $user['id'],
        'email' => $user['email'],
        'role' => $user['role'],
        'name' => $user['name'],
        'must_change_password' => (bool) $user['must_change_password'],
    ];
    if ($user['role'] === 'student') $data['student_id'] = (int) studentIdFor($user);
    if ($user['role'] === 'teacher') $data['teacher_id'] = (int) teacherIdFor($user);
    return $data;
}

function handleLogin() {
    requireMethod('POST');
    $input = jsonInput();
    $email = strtolower(cleanText($input['email'] ?? ''));
    $password = (string) ($input['password'] ?? '');

    if ($email === '' || $password === '') errorResponse('Email and password are required');

    $stmt = db()->prepare('SELECT * FROM users WHERE email = ?');
    $stmt->execute([$email]);
    $user = $stmt->fetch();

    // Same message (and roughly the same time) whether the email exists or not
    $hash = $user['password'] ?? '$2y$10$jjAIAzQs2wCgkDdPPcyMTO.5Tu/nXheai1il3ypUFra4VZxnA/.ca';
    if (!password_verify($password, $hash) || !$user) errorResponse('Invalid email or password', 401);

    if (password_needs_rehash($user['password'], PASSWORD_DEFAULT)) {
        db()->prepare('UPDATE users SET password = ? WHERE id = ?')
            ->execute([password_hash($password, PASSWORD_DEFAULT), $user['id']]);
    }

    session_regenerate_id(true);
    $_SESSION['user_id'] = (int) $user['id'];
    $_SESSION['last_activity'] = time();

    successResponse(profileFor($user), 'Signed in');
}

function handleLogout() {
    requireMethod('POST');
    $_SESSION = [];
    session_destroy();
    successResponse(null, 'Signed out');
}

function checkSession() {
    $user = getCurrentUser();
    if (!$user) jsonResponse(['success' => true, 'authenticated' => false]);
    jsonResponse(['success' => true, 'authenticated' => true, 'user' => profileFor($user)]);
}

/**
 * Admin creates a teacher, student or admin account. The account gets a
 * generated one-time password, returned once, and must change it at first sign-in.
 */
function handleRegister() {
    requireMethod('POST');
    requireAuth(['admin']);
    $input = jsonInput();

    $email = strtolower(cleanText($input['email'] ?? ''));
    $role = cleanText($input['role'] ?? '');
    $name = cleanText($input['name'] ?? '', 120);
    $phone = cleanText($input['phone'] ?? '', 40);

    if ($name === '' || $email === '' || $role === '') errorResponse('Name, email and role are required');
    if (!isValidEmail($email)) errorResponse('That email address is not valid');
    if (!in_array($role, ['admin', 'teacher', 'student'], true)) errorResponse('Invalid role');

    $studentNumber = cleanText($input['student_number'] ?? '', 40);
    if ($role === 'student' && $studentNumber === '') errorResponse('Student number is required');

    $db = db();
    $stmt = $db->prepare('SELECT 1 FROM users WHERE email = ?');
    $stmt->execute([$email]);
    if ($stmt->fetchColumn()) errorResponse('An account with that email already exists');

    if ($role === 'student') {
        $stmt = $db->prepare('SELECT 1 FROM students WHERE student_id = ?');
        $stmt->execute([$studentNumber]);
        if ($stmt->fetchColumn()) errorResponse('That student number is already in use');
    }

    $tempPassword = generatePassword();
    $db->beginTransaction();
    try {
        $db->prepare('INSERT INTO users (email, password, role, name, must_change_password) VALUES (?, ?, ?, ?, TRUE)')
           ->execute([$email, password_hash($tempPassword, PASSWORD_DEFAULT), $role, $name]);
        $userId = (int) $db->lastInsertId();
        $recordId = null;

        if ($role === 'student') {
            $db->prepare('INSERT INTO students (user_id, student_id, name, email, phone) VALUES (?, ?, ?, ?, ?)')
               ->execute([$userId, $studentNumber, $name, $email, $phone]);
            $recordId = (int) $db->lastInsertId();
        } elseif ($role === 'teacher') {
            $db->prepare('INSERT INTO teachers (user_id, name, email, department, phone) VALUES (?, ?, ?, ?, ?)')
               ->execute([$userId, $name, $email, cleanText($input['department'] ?? '', 120), $phone]);
            $recordId = (int) $db->lastInsertId();
        }
        $db->commit();
    } catch (Throwable $e) {
        $db->rollBack();
        serverError($e, 'Could not create the account');
    }

    successResponse([
        'user_id' => $userId,
        'id' => $recordId,
        'email' => $email,
        'role' => $role,
        'temporary_password' => $tempPassword,
    ], 'Account created');
}

function resetPassword() {
    requireMethod('POST');
    $admin = requireAuth(['admin']);
    $userId = intParam(jsonInput()['user_id'] ?? null);
    if (!$userId) errorResponse('User ID is required');
    if ($userId === (int) $admin['id']) errorResponse('Use "Change password" for your own account');

    $tempPassword = generatePassword();
    $stmt = db()->prepare('UPDATE users SET password = ?, must_change_password = TRUE WHERE id = ?');
    $stmt->execute([password_hash($tempPassword, PASSWORD_DEFAULT), $userId]);
    if (!$stmt->rowCount()) errorResponse('User not found', 404);

    successResponse(['temporary_password' => $tempPassword], 'Password reset');
}

function changePassword() {
    requireMethod('POST');
    $user = requireAuth([], true);
    $input = jsonInput();
    $current = (string) ($input['current_password'] ?? '');
    $new = (string) ($input['new_password'] ?? '');

    $stmt = db()->prepare('SELECT password FROM users WHERE id = ?');
    $stmt->execute([$user['id']]);
    if (!password_verify($current, $stmt->fetchColumn())) errorResponse('Your current password is not right', 400);
    if (strlen($new) < MIN_PASSWORD_LENGTH) errorResponse('Use at least ' . MIN_PASSWORD_LENGTH . ' characters');
    if ($new === $current) errorResponse('Choose a password you haven\'t used here before');

    db()->prepare('UPDATE users SET password = ?, must_change_password = FALSE WHERE id = ?')
        ->execute([password_hash($new, PASSWORD_DEFAULT), $user['id']]);
    session_regenerate_id(true);

    $user['must_change_password'] = false;
    successResponse(profileFor($user), 'Password changed');
}
