-- =====================================================================
-- Smart Terrace Garden (AgriSense IoT - Nhom 8)
-- Thiet ke CSDL Quan He Chuan 3NF (6 bang co day du Khoa Ngoai / FK)
-- Tuong thich MySQL 8.x / MySQL Workbench EER Diagram / MariaDB (XAMPP)
-- =====================================================================

CREATE DATABASE IF NOT EXISTS `garden_db`
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;

USE `garden_db`;

-- Xoa bang cu theo thu tu nguoc khoa ngoai de tao lai sach se co day du lien ket FK
SET FOREIGN_KEY_CHECKS = 0;
DROP TABLE IF EXISTS `email_logs`;
DROP TABLE IF EXISTS `actuator_logs`;
DROP TABLE IF EXISTS `ai_diagnoses`;
DROP TABLE IF EXISTS `sensor_readings`;
DROP TABLE IF EXISTS `gardens`;
DROP TABLE IF EXISTS `users`;
SET FOREIGN_KEY_CHECKS = 1;

-- =====================================================================
-- 1. USERS: Tai khoan quan tri vien / chu vuon (1 User -> N Gardens / Logs / Emails)
-- =====================================================================
CREATE TABLE `users` (
  `id` INT NOT NULL AUTO_INCREMENT,
  `username` VARCHAR(64) NOT NULL,
  `full_name` VARCHAR(120) NOT NULL DEFAULT '',
  `email` VARCHAR(120) NOT NULL DEFAULT '',
  `role` VARCHAR(24) NOT NULL DEFAULT 'farmer',
  `password_hash` VARCHAR(255) NOT NULL,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `last_login_at` DATETIME NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_users_username` (`username`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- =====================================================================
-- 2. GARDENS: Vuon rau / Tram ESP32-S3 (FK: owner_id -> users.id)
-- =====================================================================
CREATE TABLE `gardens` (
  `id` INT NOT NULL AUTO_INCREMENT,
  `owner_id` INT NULL,
  `code` VARCHAR(32) NOT NULL,
  `name` VARCHAR(120) NOT NULL,
  `crop_type` VARCHAR(64) NOT NULL DEFAULT 'Xa lach',
  `device_mcu` VARCHAR(64) NOT NULL DEFAULT 'ESP32-S3',
  `location` VARCHAR(160) NOT NULL DEFAULT 'San thuong',
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_gardens_code` (`code`),
  KEY `ix_gardens_owner_id` (`owner_id`),
  CONSTRAINT `fk_gardens_owner`
    FOREIGN KEY (`owner_id`) REFERENCES `users` (`id`)
    ON DELETE SET NULL ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- =====================================================================
-- 3. SENSOR_READINGS: Du lieu cam bien ESP32-S3 (FK: garden_id -> gardens.id)
-- =====================================================================
CREATE TABLE `sensor_readings` (
  `id` INT NOT NULL AUTO_INCREMENT,
  `garden_id` INT NULL DEFAULT 1,
  `recorded_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `temp` FLOAT NOT NULL DEFAULT 0,
  `hum` FLOAT NOT NULL DEFAULT 0,
  `lux` INT NOT NULL DEFAULT 0,
  `soil_adc` INT NOT NULL DEFAULT 0,
  `soil_pct` INT NOT NULL DEFAULT 0,
  `pump` TINYINT(1) NOT NULL DEFAULT 0,
  `pump_pwm` INT NOT NULL DEFAULT 0,
  `shade` VARCHAR(16) NOT NULL DEFAULT 'OPEN',
  `cha_dir` INT NOT NULL DEFAULT 0,
  `cha_pwm` INT NOT NULL DEFAULT 0,
  `mode` VARCHAR(16) NOT NULL DEFAULT 'AUTO',
  `all_off` TINYINT(1) NOT NULL DEFAULT 0,
  `oled_ok` TINYINT(1) NOT NULL DEFAULT 0,
  `aht_ok` TINYINT(1) NOT NULL DEFAULT 0,
  `bh_ok` TINYINT(1) NOT NULL DEFAULT 0,
  `source` VARCHAR(16) NOT NULL DEFAULT 'serial',
  PRIMARY KEY (`id`),
  KEY `ix_sensor_readings_garden_id` (`garden_id`),
  KEY `ix_sensor_readings_recorded_at` (`recorded_at`),
  CONSTRAINT `fk_sensor_readings_garden`
    FOREIGN KEY (`garden_id`) REFERENCES `gardens` (`id`)
    ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- =====================================================================
-- 4. AI_DIAGNOSES: Lich su chan doan AI Brain YOLOv8
--    FK: garden_id -> gardens.id
--    FK: sensor_reading_id -> sensor_readings.id
-- =====================================================================
CREATE TABLE `ai_diagnoses` (
  `id` INT NOT NULL AUTO_INCREMENT,
  `garden_id` INT NULL DEFAULT 1,
  `sensor_reading_id` INT NULL,
  `analyzed_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `source` VARCHAR(32) NOT NULL DEFAULT 'camera',
  `inference_ms` FLOAT NOT NULL DEFAULT 0,
  `vegetative_count` INT NOT NULL DEFAULT 0,
  `harvest_count` INT NOT NULL DEFAULT 0,
  `damaged_count` INT NOT NULL DEFAULT 0,
  `disease_label` VARCHAR(32) NOT NULL DEFAULT 'unknown',
  `disease_confidence` FLOAT NOT NULL DEFAULT 0,
  `led_status` VARCHAR(16) NOT NULL DEFAULT 'YELLOW',
  `summary_vi` VARCHAR(255) NOT NULL DEFAULT '',
  `advice_vi` VARCHAR(255) NOT NULL DEFAULT '',
  `annotated_url` VARCHAR(255) NOT NULL DEFAULT '',
  PRIMARY KEY (`id`),
  KEY `ix_ai_diagnoses_garden_id` (`garden_id`),
  KEY `ix_ai_diagnoses_sensor_id` (`sensor_reading_id`),
  KEY `ix_ai_diagnoses_analyzed_at` (`analyzed_at`),
  CONSTRAINT `fk_ai_diagnoses_garden`
    FOREIGN KEY (`garden_id`) REFERENCES `gardens` (`id`)
    ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT `fk_ai_diagnoses_sensor`
    FOREIGN KEY (`sensor_reading_id`) REFERENCES `sensor_readings` (`id`)
    ON DELETE SET NULL ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- =====================================================================
-- 5. ACTUATOR_LOGS: Nhat ky dieu khien thiet bi (Bom, Mai che, Phun thuoc, AI)
--    FK: garden_id -> gardens.id
--    FK: user_id -> users.id
--    FK: sensor_reading_id -> sensor_readings.id
--    FK: ai_diagnosis_id -> ai_diagnoses.id
-- =====================================================================
CREATE TABLE `actuator_logs` (
  `id` INT NOT NULL AUTO_INCREMENT,
  `garden_id` INT NULL DEFAULT 1,
  `user_id` INT NULL,
  `sensor_reading_id` INT NULL,
  `ai_diagnosis_id` INT NULL,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `device` VARCHAR(16) NOT NULL,
  `action` VARCHAR(32) NOT NULL,
  `pwm` INT NOT NULL DEFAULT 0,
  `mode` VARCHAR(16) NOT NULL DEFAULT 'MANUAL',
  `triggered_by` VARCHAR(16) NOT NULL DEFAULT 'USER',
  `reason` VARCHAR(255) NOT NULL DEFAULT '',
  PRIMARY KEY (`id`),
  KEY `ix_actuator_logs_garden_id` (`garden_id`),
  KEY `ix_actuator_logs_user_id` (`user_id`),
  KEY `ix_actuator_logs_sensor_id` (`sensor_reading_id`),
  KEY `ix_actuator_logs_ai_id` (`ai_diagnosis_id`),
  KEY `ix_actuator_logs_created_at` (`created_at`),
  KEY `ix_actuator_logs_device` (`device`),
  CONSTRAINT `fk_actuator_logs_garden`
    FOREIGN KEY (`garden_id`) REFERENCES `gardens` (`id`)
    ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT `fk_actuator_logs_user`
    FOREIGN KEY (`user_id`) REFERENCES `users` (`id`)
    ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT `fk_actuator_logs_sensor`
    FOREIGN KEY (`sensor_reading_id`) REFERENCES `sensor_readings` (`id`)
    ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT `fk_actuator_logs_ai`
    FOREIGN KEY (`ai_diagnosis_id`) REFERENCES `ai_diagnoses` (`id`)
    ON DELETE SET NULL ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- =====================================================================
-- 6. EMAIL_LOGS: Lich su gui thong bao / bao cao qua Gmail SMTP
--    FK: garden_id -> gardens.id
--    FK: user_id -> users.id
--    FK: ai_diagnosis_id -> ai_diagnoses.id
--    FK: actuator_log_id -> actuator_logs.id
-- =====================================================================
CREATE TABLE `email_logs` (
  `id` INT NOT NULL AUTO_INCREMENT,
  `garden_id` INT NULL DEFAULT 1,
  `user_id` INT NULL,
  `ai_diagnosis_id` INT NULL,
  `actuator_log_id` INT NULL,
  `sent_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `recipient` VARCHAR(160) NOT NULL,
  `event_type` VARCHAR(32) NOT NULL,
  `subject` VARCHAR(255) NOT NULL,
  `status` VARCHAR(16) NOT NULL DEFAULT 'SENT',
  `error_msg` VARCHAR(255) NOT NULL DEFAULT '',
  PRIMARY KEY (`id`),
  KEY `ix_email_logs_garden_id` (`garden_id`),
  KEY `ix_email_logs_user_id` (`user_id`),
  KEY `ix_email_logs_ai_id` (`ai_diagnosis_id`),
  KEY `ix_email_logs_actuator_id` (`actuator_log_id`),
  KEY `ix_email_logs_sent_at` (`sent_at`),
  CONSTRAINT `fk_email_logs_garden`
    FOREIGN KEY (`garden_id`) REFERENCES `gardens` (`id`)
    ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT `fk_email_logs_user`
    FOREIGN KEY (`user_id`) REFERENCES `users` (`id`)
    ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT `fk_email_logs_ai`
    FOREIGN KEY (`ai_diagnosis_id`) REFERENCES `ai_diagnoses` (`id`)
    ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT `fk_email_logs_actuator`
    FOREIGN KEY (`actuator_log_id`) REFERENCES `actuator_logs` (`id`)
    ON DELETE SET NULL ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- =====================================================================
-- Kiem tra ket qua: 6 bang + 11 lien ket Khoa Ngoai (FOREIGN KEY)
-- =====================================================================
SHOW TABLES;
SELECT
  TABLE_NAME,
  COLUMN_NAME,
  CONSTRAINT_NAME,
  REFERENCED_TABLE_NAME,
  REFERENCED_COLUMN_NAME
FROM information_schema.KEY_COLUMN_USAGE
WHERE TABLE_SCHEMA = 'garden_db'
  AND REFERENCED_TABLE_NAME IS NOT NULL
ORDER BY TABLE_NAME, COLUMN_NAME;
