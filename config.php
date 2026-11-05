<?php
// Copyright (c) 2026 Janat Yasser. All rights reserved.
/**
 * Attendly backend configuration and shared helpers.
 *
 * Settings come from environment variables. For local use you can put them
 * in a .env file next to this one (see .env.example); real environment
 * variables win over the file.
 */

// ---------------------------------------------------------------- settings

(function () {
    $file = __DIR__ . '/.env';
    if (!is_readable($file)) return;
    foreach (file($file, FILE_IGNORE_NEW_LINES | FILE_SKIP_EMPTY_LINES) as $line) {
        if ($line[0] === '#' || strpos($line, '=') === false) continue;
        [$key, $value] = array_map('trim', explode('=', $line, 2));
        if (getenv($key) === false) putenv("$key=$value");
    }
})();

define('APP_DEBUG', getenv('APP_DEBUG') === '1');
define('DB_HOST', getenv('DB_HOST') ?: 'localhost');
define('DB_USER', getenv('DB_USER') ?: 'root');
define('DB_PASS', getenv('DB_PASS') ?: '');
define('DB_NAME', getenv('DB_NAME') ?: 'attendly');
// Only needed when the front-end is served from a different origin than the API.
define('ALLOWED_ORIGIN', getenv('ALLOWED_ORIGIN') ?: '');

define('SESSION_LIFETIME', 3600);   // seconds of inactivity before sign-out
define('MIN_PASSWORD_LENGTH', 10);
// A student is only flagged as over the absence limit once the class has met this many times,
// so one missed first lecture doesn't read as "100% absent".
define('MIN_SESSIONS_FOR_LIMIT', 4);

error_reporting(E_ALL);
ini_set('display_errors', APP_DEBUG ? '1' : '0');

// ---------------------------------------------------------------- HTTP setup

if (!defined('ATTENDLY_CLI')) {
    header('Content-Type: application/json; charset=utf-8');
    header('X-Content-Type-Options: nosniff');

    if (ALLOWED_ORIGIN !== '' && ($_SERVER['HTTP_ORIGIN'] ?? '') === ALLOWED_ORIGIN) {
        header('Access-Control-Allow-Origin: ' . ALLOWED_ORIGIN);
        header('Access-Control-Allow-Credentials: true');
        header('Access-Control-Allow-Methods: GET, POST, OPTIONS');
        header('Access-Control-Allow-Headers: Content-Type');
        header('Vary: Origin');
    }
    if (($_SERVER['REQUEST_METHOD'] ?? '') === 'OPTIONS') {
        http_response_code(204);
        exit;
    }

    session_set_cookie_params([
        'lifetime' => 0,
        'path'     => '/',
        'secure'   => !empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off',
        'httponly' => true,
        'samesite' => ALLOWED_ORIGIN !== '' ? 'None' : 'Lax',
    ]);
    session_name('attendly_session');
    session_start();
}

// ---------------------------------------------------------------- database

class Database {
    private static $instance = null;
    private $conn;

    private function __construct() {
        try {
            $this->conn = new PDO(
                'mysql:host=' . DB_HOST . ';dbname=' . DB_NAME . ';charset=utf8mb4',
                DB_USER,
                DB_PASS,
                [
                    PDO::ATTR_ERRMODE            => PDO::ERRMODE_EXCEPTION,
                    PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
                    PDO::ATTR_EMULATE_PREPARES   => false,
                ]
            );
        } catch (PDOException $e) {
            serverError($e, 'Could not connect to the database');
        }
    }

    public static function getInstance() {
        if (self::$instance === null) self::$instance = new self();
        return self::$instance;
    }

    public function getConnection() {
        return $this->conn;
    }

    private function __clone() {}

    public function __wakeup() {
        throw new Exception('Cannot unserialize singleton');
    }
}

function db() {
    return Database::getInstance()->getConnection();
}

// ---------------------------------------------------------------- responses

function jsonResponse($data, $statusCode = 200) {
    if (defined('ATTENDLY_CLI')) {
        echo json_encode($data) . PHP_EOL;
        exit($statusCode >= 400 ? 1 : 0);
    }
    http_response_code($statusCode);
    echo json_encode($data);
    exit;
}

function errorResponse($message, $statusCode = 400) {
    jsonResponse(['success' => false, 'error' => $message], $statusCode);
}

function successResponse($data = null, $message = 'Success') {
    jsonResponse(['success' => true, 'message' => $message, 'data' => $data]);
}

/** Log the real error, show the user a generic one (the details only with APP_DEBUG=1). */
function serverError(Throwable $e, $message = 'Something went wrong') {
    error_log('[attendly] ' . $e->getMessage() . ' @ ' . $e->getFile() . ':' . $e->getLine());
    errorResponse(APP_DEBUG ? $message . ': ' . $e->getMessage() : $message, 500);
}

set_exception_handler(function (Throwable $e) {
    serverError($e);
});

// ---------------------------------------------------------------- input

function requireMethod(...$methods) {
    if (!in_array($_SERVER['REQUEST_METHOD'] ?? '', $methods, true)) {
        errorResponse('Method not allowed', 405);
    }
}

function jsonInput() {
    static $input = null;
    if ($input === null) {
        $decoded = json_decode(file_get_contents('php://input'), true);
        $input = is_array($decoded) ? $decoded : [];
    }
    return $input;
}

/**
 * Trim and drop control characters. Values are stored as typed; the
 * front-end escapes everything it displays, so we don't HTML-encode here
 * (that turned names like O'Brien into O&#039;Brien).
 */
function cleanText($value, $maxLength = 255) {
    if (!is_scalar($value)) return '';
    $value = preg_replace('/[\x00-\x1F\x7F]/u', '', trim((string) $value));
    return mb_substr($value, 0, $maxLength);
}

function isValidEmail($email) {
    return filter_var($email, FILTER_VALIDATE_EMAIL) !== false;
}

function isValidDate($date) {
    $d = DateTime::createFromFormat('Y-m-d', (string) $date);
    return $d && $d->format('Y-m-d') === $date;
}

function intParam($value) {
    return filter_var($value, FILTER_VALIDATE_INT, ['options' => ['min_range' => 1]]) ?: null;
}

/** A readable one-time password for new accounts (no 0/O or 1/l). */
function generatePassword($length = 12) {
    $alphabet = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    $out = '';
    for ($i = 0; $i < $length; $i++) $out .= $alphabet[random_int(0, strlen($alphabet) - 1)];
    return $out;
}

/** Stop spreadsheet apps from running a cell that starts with = + - @ as a formula. */
function csvSafe($value) {
    $value = (string) $value;
    return preg_match('/^[=+\-@\t\r]/', $value) ? "'" . $value : $value;
}

// ---------------------------------------------------------------- auth

function getCurrentUser() {
    if (!isset($_SESSION['user_id'])) return null;

    if (time() - ($_SESSION['last_activity'] ?? 0) > SESSION_LIFETIME) {
        session_unset();
        session_destroy();
        return null;
    }
    $_SESSION['last_activity'] = time();

    $stmt = db()->prepare('SELECT id, email, role, name, must_change_password FROM users WHERE id = ?');
    $stmt->execute([$_SESSION['user_id']]);
    $user = $stmt->fetch();
    if (!$user) return null;
    $user['must_change_password'] = (bool) $user['must_change_password'];
    return $user;
}

/**
 * @param array $allowedRoles empty = any signed-in user
 * @param bool  $allowPendingPassword let users who must change their password through
 */
function requireAuth($allowedRoles = [], $allowPendingPassword = false) {
    $user = getCurrentUser();
    if (!$user) errorResponse('Please sign in', 401);
    if ($user['must_change_password'] && !$allowPendingPassword) {
        errorResponse('Please choose a new password first', 403);
    }
    if ($allowedRoles && !in_array($user['role'], $allowedRoles, true)) {
        errorResponse('You do not have permission to do that', 403);
    }
    return $user;
}

function teacherIdFor($user) {
    $stmt = db()->prepare('SELECT id FROM teachers WHERE user_id = ?');
    $stmt->execute([$user['id']]);
    return $stmt->fetchColumn() ?: null;
}

function studentIdFor($user) {
    $stmt = db()->prepare('SELECT id FROM students WHERE user_id = ?');
    $stmt->execute([$user['id']]);
    return $stmt->fetchColumn() ?: null;
}

/**
 * Admins can manage any class; teachers only the classes they teach.
 * Returns the class row, or stops with 403/404.
 */
function requireClassAccess($user, $classId) {
    $classId = intParam($classId);
    if (!$classId) errorResponse('Class ID is required');

    $stmt = db()->prepare('SELECT * FROM classes WHERE id = ?');
    $stmt->execute([$classId]);
    $class = $stmt->fetch();
    if (!$class) errorResponse('Class not found', 404);

    if ($user['role'] === 'admin') return $class;
    if ($user['role'] === 'teacher' && (int) $class['teacher_id'] === (int) teacherIdFor($user)) return $class;
    errorResponse('You do not teach this class', 403);
}

function isActivelyEnrolled($classId, $studentId) {
    $stmt = db()->prepare("SELECT 1 FROM enrollments WHERE class_id = ? AND student_id = ? AND status = 'active'");
    $stmt->execute([$classId, $studentId]);
    return (bool) $stmt->fetchColumn();
}

// ---------------------------------------------------------------- attendance rules

/**
 * Absence rate for one student in one class. Excused sessions don't count
 * either way. "over_limit" is only true once the class has met at least
 * MIN_SESSIONS_FOR_LIMIT times. Nobody is dropped automatically: teachers
 * and admins see the flag and decide.
 */
function absenceStanding($classId, $studentId, $absenceLimit) {
    $stmt = db()->prepare("
        SELECT
            SUM(status = 'present') AS present,
            SUM(status = 'absent')  AS absent,
            SUM(status = 'excused') AS excused
        FROM attendance WHERE class_id = ? AND student_id = ?
    ");
    $stmt->execute([$classId, $studentId]);
    $row = $stmt->fetch();

    $sessions = db()->prepare('SELECT COUNT(DISTINCT date) FROM attendance WHERE class_id = ?');
    $sessions->execute([$classId]);

    return standingFrom((int) $row['present'], (int) $row['absent'], (int) $row['excused'],
                        (int) $sessions->fetchColumn(), (int) $absenceLimit);
}

function standingFrom($present, $absent, $excused, $classSessions, $absenceLimit) {
    $counted = $present + $absent;
    $rate = $counted ? round($absent / $counted * 100, 1) : 0.0;
    $enough = $classSessions >= MIN_SESSIONS_FOR_LIMIT;
    $status = 'ok';
    if ($enough && $rate >= $absenceLimit) $status = 'over_limit';
    elseif ($counted && $rate >= $absenceLimit * 0.8) $status = 'at_risk';
    return [
        'present' => $present, 'absent' => $absent, 'excused' => $excused,
        'absence_rate' => $rate, 'absence_limit' => $absenceLimit,
        'class_sessions' => $classSessions, 'standing' => $status,
    ];
}
