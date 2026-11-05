<?php
// Copyright (c) 2026 Janat Yasser. All rights reserved.
/**
 * F.A.R.C.E. Authentication API
 * Handles login, logout, and session management
 */

require_once '../config.php';

// Get action from query parameter
$action = $_GET['action'] ?? '';

// Route to appropriate handler
switch ($action) {
    case 'login':
        handleLogin();
        break;
        
    case 'logout':
        handleLogout();
        break;
        
    case 'check':
        checkSession();
        break;
        
    case 'register':
        handleRegister();
        break;
        
    default:
        errorResponse('Invalid action');
}

/**
 * Handle user login
 */
function handleLogin() {
    if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
        errorResponse('Method not allowed', 405);
    }
    
    $input = json_decode(file_get_contents('php://input'), true);
    
    $email = sanitizeInput($input['email'] ?? '');
    $password = $input['password'] ?? '';
    
    if (empty($email) || empty($password)) {
        errorResponse('Email and password are required');
    }
    
    if (!isValidEmail($email)) {
        errorResponse('Invalid email format');
    }
    
    $db = Database::getInstance()->getConnection();
    
    // Get user from database
    $stmt = $db->prepare("SELECT * FROM users WHERE email = ?");
    $stmt->execute([$email]);
    $user = $stmt->fetch();
    
    if (!$user) {
        errorResponse('Invalid credentials', 401);
    }
    
    // Verify password
    if (!password_verify($password, $user['password'])) {
        errorResponse('Invalid credentials', 401);
    }
    
    // Create session
    session_regenerate_id(true);
    $_SESSION['user_id'] = $user['id'];
    $_SESSION['user_email'] = $user['email'];
    $_SESSION['user_role'] = $user['role'];
    $_SESSION['user_name'] = $user['name'];
    $_SESSION['last_activity'] = time();
    
    // Get additional user data based on role
    $userData = [
        'id' => $user['id'],
        'email' => $user['email'],
        'role' => $user['role'],
        'name' => $user['name']
    ];
    
    // Get student data if student
    if ($user['role'] === 'student') {
        $stmt = $db->prepare("SELECT * FROM students WHERE user_id = ?");
        $stmt->execute([$user['id']]);
        $student = $stmt->fetch();
        if ($student) {
            $userData['student_data'] = $student;
        }
    }
    
    // Get teacher data if teacher
    if ($user['role'] === 'teacher') {
        $stmt = $db->prepare("SELECT * FROM teachers WHERE user_id = ?");
        $stmt->execute([$user['id']]);
        $teacher = $stmt->fetch();
        if ($teacher) {
            $userData['teacher_data'] = $teacher;
        }
    }
    
    successResponse($userData, 'Login successful');
}

/**
 * Handle user logout
 */
function handleLogout() {
    session_destroy();
    successResponse(null, 'Logged out successfully');
}

/**
 * Check if session is valid
 */
function checkSession() {
    if (!isset($_SESSION['user_id'])) {
        jsonResponse(['authenticated' => false]);
    }
    
    // Check session timeout
    if (isset($_SESSION['last_activity'])) {
        if (time() - $_SESSION['last_activity'] > SESSION_LIFETIME) {
            session_destroy();
            jsonResponse(['authenticated' => false, 'message' => 'Session expired']);
        }
    }
    
    $_SESSION['last_activity'] = time();
    
    $db = Database::getInstance()->getConnection();
    $stmt = $db->prepare("SELECT id, email, role, name FROM users WHERE id = ?");
    $stmt->execute([$_SESSION['user_id']]);
    $user = $stmt->fetch();
    
    if (!$user) {
        session_destroy();
        jsonResponse(['authenticated' => false]);
    }
    
    jsonResponse([
        'authenticated' => true,
        'user' => $user
    ]);
}

/**
 * Register new user (admin only)
 */
function handleRegister() {
    if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
        errorResponse('Method not allowed', 405);
    }
    
    $currentUser = requireAuth(['admin']);
    
    $input = json_decode(file_get_contents('php://input'), true);
    
    $email = sanitizeInput($input['email'] ?? '');
    $password = $input['password'] ?? 'default123';
    $role = sanitizeInput($input['role'] ?? '');
    $name = sanitizeInput($input['name'] ?? '');
    
    // Validate inputs
    if (empty($email) || empty($role) || empty($name)) {
        errorResponse('Email, role, and name are required');
    }
    
    if (!isValidEmail($email)) {
        errorResponse('Invalid email format');
    }
    
    if (!in_array($role, ['admin', 'teacher', 'student'])) {
        errorResponse('Invalid role');
    }
    
    $db = Database::getInstance()->getConnection();
    
    // Check if email already exists
    $stmt = $db->prepare("SELECT id FROM users WHERE email = ?");
    $stmt->execute([$email]);
    if ($stmt->fetch()) {
        errorResponse('Email already exists');
    }
    
    try {
        $db->beginTransaction();
        
        // Hash password
        $hashedPassword = password_hash($password, PASSWORD_DEFAULT);
        
        // Create user
        $stmt = $db->prepare("INSERT INTO users (email, password, role, name) VALUES (?, ?, ?, ?)");
        $stmt->execute([$email, $hashedPassword, $role, $name]);
        $userId = $db->lastInsertId();
        
        // Create role-specific record
        if ($role === 'student') {
            $studentId = $input['student_id'] ?? 'STU' . str_pad($userId, 6, '0', STR_PAD_LEFT);
            $phone = sanitizeInput($input['phone'] ?? '');
            
            $stmt = $db->prepare("INSERT INTO students (user_id, student_id, name, email, phone) VALUES (?, ?, ?, ?, ?)");
            $stmt->execute([$userId, $studentId, $name, $email, $phone]);
        }
        
        if ($role === 'teacher') {
            $department = sanitizeInput($input['department'] ?? '');
            $phone = sanitizeInput($input['phone'] ?? '');
            
            $stmt = $db->prepare("INSERT INTO teachers (user_id, name, email, department, phone) VALUES (?, ?, ?, ?, ?)");
            $stmt->execute([$userId, $name, $email, $department, $phone]);
        }
        
        $db->commit();
        
        successResponse([
            'user_id' => $userId,
            'email' => $email,
            'role' => $role
        ], 'User created successfully');
        
    } catch (Exception $e) {
        $db->rollBack();
        errorResponse('Failed to create user: ' . $e->getMessage());
    }
}
?>