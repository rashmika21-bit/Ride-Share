USE rideshare;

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
  KEY idx_rides_passenger_id (passenger_id),
  KEY idx_rides_driver_status (driver_id, status),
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
