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
