CREATE DATABASE IF NOT EXISTS ppe_monitoring;
USE ppe_monitoring;

-- Users table for system operators/administrators
CREATE TABLE IF NOT EXISTS users (
    id INT AUTO_INCREMENT PRIMARY KEY,
    username VARCHAR(50) NOT NULL UNIQUE,
    email VARCHAR(100) NOT NULL UNIQUE,
    password_hash VARCHAR(255) NOT NULL,
    role VARCHAR(20) DEFAULT 'operator', -- 'admin', 'operator', 'supervisor'
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Workers list for database identification
CREATE TABLE IF NOT EXISTS workers (
    id INT AUTO_INCREMENT PRIMARY KEY,
    name VARCHAR(100) NOT NULL,
    employee_code VARCHAR(50) NOT NULL UNIQUE,
    department VARCHAR(100) NOT NULL,
    status VARCHAR(20) DEFAULT 'active', -- 'active', 'inactive'
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Historical scans and detection records
CREATE TABLE IF NOT EXISTS detections (
    id INT AUTO_INCREMENT PRIMARY KEY,
    worker_id INT NULL,
    image_path VARCHAR(255) NULL,
    helmet_detected BOOLEAN NOT NULL DEFAULT FALSE,
    vest_detected BOOLEAN NOT NULL DEFAULT FALSE,
    gloves_detected BOOLEAN NOT NULL DEFAULT FALSE,
    mask_detected BOOLEAN NOT NULL DEFAULT FALSE,
    is_compliant BOOLEAN NOT NULL DEFAULT FALSE,
    timestamp TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (worker_id) REFERENCES workers(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Violation alerts generated from detections
CREATE TABLE IF NOT EXISTS alerts (
    id INT AUTO_INCREMENT PRIMARY KEY,
    detection_id INT NOT NULL,
    worker_id INT NULL,
    violation_type VARCHAR(100) NOT NULL, -- 'Missing Helmet', 'Missing Vest', 'Missing Gloves', 'Missing Mask', 'Multiple Violations'
    severity VARCHAR(20) NOT NULL, -- 'low', 'medium', 'high'
    status VARCHAR(20) DEFAULT 'unresolved', -- 'unresolved', 'resolved'
    resolved_by INT NULL,
    resolved_at TIMESTAMP NULL,
    notes TEXT NULL,
    timestamp TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (detection_id) REFERENCES detections(id) ON DELETE CASCADE,
    FOREIGN KEY (worker_id) REFERENCES workers(id) ON DELETE SET NULL,
    FOREIGN KEY (resolved_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Add indexes for performance optimization
CREATE INDEX idx_detections_worker ON detections(worker_id);
CREATE INDEX idx_detections_compliance ON detections(is_compliant);
CREATE INDEX idx_alerts_status ON alerts(status);
CREATE INDEX idx_alerts_worker ON alerts(worker_id);
