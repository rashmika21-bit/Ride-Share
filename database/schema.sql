CREATE DATABASE IF NOT EXISTS rideshare
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;

USE rideshare;

CREATE TABLE IF NOT EXISTS users (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  name VARCHAR(100) NOT NULL,
  email VARCHAR(255) NOT NULL,
  password_hash VARCHAR(255) NOT NULL,
  role ENUM('passenger', 'driver', 'admin') NOT NULL DEFAULT 'passenger',
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_users_email (email)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS drivers (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id INT UNSIGNED NOT NULL,
  license_number VARCHAR(50) NOT NULL,
  vehicle_model VARCHAR(100) NOT NULL,
  vehicle_number VARCHAR(30) NOT NULL,
  availability_status ENUM('available', 'unavailable') NOT NULL DEFAULT 'available',
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_drivers_user_id (user_id),
  UNIQUE KEY uq_drivers_license_number (license_number),
  UNIQUE KEY uq_drivers_vehicle_number (vehicle_number),
  CONSTRAINT fk_drivers_user
    FOREIGN KEY (user_id) REFERENCES users (id)
    ON UPDATE CASCADE
    ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS rides (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  passenger_id INT UNSIGNED NOT NULL,
  driver_id INT UNSIGNED NULL,
  pickup_location VARCHAR(255) NOT NULL,
  dropoff_location VARCHAR(255) NOT NULL,
  pickup_latitude DECIMAL(10,7) NULL,
  pickup_longitude DECIMAL(10,7) NULL,
  destination_latitude DECIMAL(10,7) NULL,
  destination_longitude DECIMAL(10,7) NULL,
  estimated_distance_km DECIMAL(8, 2) NOT NULL,
  fare DECIMAL(10, 2) NOT NULL,
  status ENUM('requested', 'accepted', 'in_progress', 'completed', 'cancelled')
    NOT NULL DEFAULT 'requested',
  requested_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  accepted_at TIMESTAMP NULL DEFAULT NULL,
  completed_at TIMESTAMP NULL DEFAULT NULL,
  cancelled_at TIMESTAMP NULL DEFAULT NULL,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_rides_passenger_requested_at (passenger_id, requested_at DESC),
  KEY idx_rides_driver_status (driver_id, status),
  KEY idx_rides_status_requested_at (status, requested_at),
  CONSTRAINT fk_rides_passenger
    FOREIGN KEY (passenger_id) REFERENCES users (id)
    ON UPDATE CASCADE
    ON DELETE RESTRICT,
  CONSTRAINT fk_rides_driver
    FOREIGN KEY (driver_id) REFERENCES drivers (id)
    ON UPDATE CASCADE
    ON DELETE SET NULL,
  CONSTRAINT chk_rides_distance CHECK (estimated_distance_km > 0),
  CONSTRAINT chk_rides_fare CHECK (fare >= 0)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS ride_ratings (
  ride_id INT UNSIGNED NOT NULL,
  rating INT NOT NULL,
  feedback TEXT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (ride_id),
  CONSTRAINT fk_ride_ratings_ride
    FOREIGN KEY (ride_id) REFERENCES rides (id)
    ON UPDATE CASCADE
    ON DELETE CASCADE,
  CONSTRAINT chk_ride_ratings_rating CHECK (rating BETWEEN 1 AND 5)
) ENGINE=InnoDB;
