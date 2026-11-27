ALTER TABLE rides
  ADD COLUMN pickup_latitude DECIMAL(10,7) NULL,
  ADD COLUMN pickup_longitude DECIMAL(10,7) NULL,
  ADD COLUMN destination_latitude DECIMAL(10,7) NULL,
  ADD COLUMN destination_longitude DECIMAL(10,7) NULL;
