<?php
// Copyright (c) 2026 Janat Yasser. All rights reserved.
/**
 * Creates the first admin account. Run once, from the command line, after
 * loading database/schema.sql:
 *
 *   php database/setup.php
 *
 * It asks for a name, an email and a password (at least 10 characters).
 * Uses the same DB_* environment variables as the app (see .env.example).
 */

if (PHP_SAPI !== 'cli') {
    http_response_code(404);
    exit;
}

define('ATTENDLY_CLI', true);
require __DIR__ . '/../config.php';

function ask($label, $hidden = false) {
    echo $label;
    if ($hidden && DIRECTORY_SEPARATOR === '/') {
        system('stty -echo');
        $value = trim((string) fgets(STDIN));
        system('stty echo');
        echo PHP_EOL;
        return $value;
    }
    return trim((string) fgets(STDIN));
}

$db = Database::getInstance()->getConnection();

$admins = (int) $db->query("SELECT COUNT(*) FROM users WHERE role = 'admin'")->fetchColumn();
if ($admins > 0) {
    echo "An admin account already exists. Sign in with it and add more from the app." . PHP_EOL;
    exit(0);
}

$name  = getenv('ADMIN_NAME')     ?: ask('Admin name: ');
$email = getenv('ADMIN_EMAIL')    ?: ask('Admin email: ');
$pass  = getenv('ADMIN_PASSWORD') ?: ask('Password (10+ characters): ', true);

if ($name === '' || !isValidEmail($email)) {
    fwrite(STDERR, "A name and a valid email are required." . PHP_EOL);
    exit(1);
}
if (strlen($pass) < MIN_PASSWORD_LENGTH) {
    fwrite(STDERR, "The password must be at least " . MIN_PASSWORD_LENGTH . " characters." . PHP_EOL);
    exit(1);
}

$stmt = $db->prepare("INSERT INTO users (email, password, role, name) VALUES (?, ?, 'admin', ?)");
$stmt->execute([strtolower($email), password_hash($pass, PASSWORD_DEFAULT), $name]);

echo "Admin account created for $email. Start the app and sign in." . PHP_EOL;
