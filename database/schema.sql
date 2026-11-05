-- Copyright (c) 2026 Janat Yasser. All rights reserved.
--
-- Attendly database schema (MySQL 8 / MariaDB 10.5+).
--
--   mysql -u root -p < database/schema.sql
--   php database/setup.php        # creates the first admin account
--
-- Re-running this file drops and recreates every table.

CREATE DATABASE IF NOT EXISTS attendly CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
USE attendly;

SET FOREIGN_KEY_CHECKS = 0;
DROP TABLE IF EXISTS attendance, enrollments, classes, students, teachers, users;
SET FOREIGN_KEY_CHECKS = 1;

CREATE TABLE users (
    id                   INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    email                VARCHAR(255) NOT NULL UNIQUE,
    password             VARCHAR(255) NOT NULL,              -- password_hash() output
    role                 ENUM('admin', 'teacher', 'student') NOT NULL,
    name                 VARCHAR(120) NOT NULL,
    must_change_password BOOLEAN NOT NULL DEFAULT FALSE,     -- set for generated passwords
    created_at           TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB;

CREATE TABLE teachers (
    id          INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    user_id     INT UNSIGNED NOT NULL UNIQUE,
    name        VARCHAR(120) NOT NULL,
    email       VARCHAR(255) NOT NULL,
    department  VARCHAR(120) NOT NULL DEFAULT '',
    phone       VARCHAR(40)  NOT NULL DEFAULT '',
    created_at  TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE students (
    id          INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    user_id     INT UNSIGNED NOT NULL UNIQUE,
    student_id  VARCHAR(40)  NOT NULL UNIQUE,                -- the school's student number
    name        VARCHAR(120) NOT NULL,
    email       VARCHAR(255) NOT NULL,
    phone       VARCHAR(40)  NOT NULL DEFAULT '',
    created_at  TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE classes (
    id             INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    teacher_id     INT UNSIGNED NOT NULL,
    name           VARCHAR(160) NOT NULL,
    code           VARCHAR(40)  NOT NULL UNIQUE,
    schedule       VARCHAR(160) NOT NULL DEFAULT '',
    start_date     DATE NULL,
    end_date       DATE NULL,
    absence_limit  TINYINT UNSIGNED NOT NULL DEFAULT 25,     -- % of sessions a student may miss
    status         ENUM('active', 'archived') NOT NULL DEFAULT 'active',
    created_at     TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (teacher_id) REFERENCES teachers(id) ON DELETE RESTRICT,
    CHECK (absence_limit BETWEEN 1 AND 100)
) ENGINE=InnoDB;

CREATE TABLE enrollments (
    id               INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    class_id         INT UNSIGNED NOT NULL,
    student_id       INT UNSIGNED NOT NULL,                  -- students.id
    status           ENUM('active', 'dropped') NOT NULL DEFAULT 'active',
    enrollment_date  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    drop_reason      VARCHAR(255) NULL,
    dropped_at       DATETIME NULL,
    UNIQUE KEY one_enrollment (class_id, student_id),
    FOREIGN KEY (class_id)   REFERENCES classes(id)  ON DELETE CASCADE,
    FOREIGN KEY (student_id) REFERENCES students(id) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE attendance (
    id          INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    class_id    INT UNSIGNED NOT NULL,
    student_id  INT UNSIGNED NOT NULL,                       -- students.id
    date        DATE NOT NULL,
    status      ENUM('present', 'absent', 'excused') NOT NULL,
    notes       VARCHAR(255) NULL,
    marked_by   INT UNSIGNED NULL,                           -- users.id
    created_at  TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at  TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    UNIQUE KEY one_mark_per_day (class_id, student_id, date),
    KEY by_student (student_id, class_id),
    FOREIGN KEY (class_id)   REFERENCES classes(id)  ON DELETE CASCADE,
    FOREIGN KEY (student_id) REFERENCES students(id) ON DELETE CASCADE,
    FOREIGN KEY (marked_by)  REFERENCES users(id)    ON DELETE SET NULL
) ENGINE=InnoDB;
