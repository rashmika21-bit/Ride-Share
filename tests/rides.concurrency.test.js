/* global afterAll */

const path = require('path');

process.env.NODE_ENV = 'test';
require('dotenv').config({
  path: path.resolve(__dirname, '../.env.test')
});
process.env.NODE_ENV = 'test';

if (process.env.TEST_DB_NAME !== 'rideshare_test') {
  throw new Error(
    'TEST_DB_NAME must be exactly "rideshare_test"'
  );
}

if (
  typeof process.env.JWT_SECRET !== 'string' ||
  process.env.JWT_SECRET.trim() === ''
) {
  throw new Error('JWT_SECRET must be configured for integration tests');
}

const jwt = require('jsonwebtoken');
const request = require('supertest');
const app = require('../src/app');
const {
  closeDatabaseConnection,
  getPool
} = require('../src/config/database');

test(
  'allows exactly one of two drivers to accept a requested ride concurrently',
  async () => {
    const pool = getPool();
    const uniqueSuffix = `${process.pid}-${Date.now()}-${Math.floor(
      Math.random() * 1000000
    )}`;
    const vehicleSuffix = `${Date.now().toString().slice(-10)}${Math.floor(
      Math.random() * 10000
    ).toString().padStart(4, '0')}`;

    let passengerUserId;
    let driverOneUserId;
    let driverTwoUserId;
    let driverOneProfileId;
    let driverTwoProfileId;
    let rideId;

    try {
      const [passengerResult] = await pool.execute(
        `INSERT INTO users (name, email, password_hash, role)
         VALUES (?, ?, ?, 'passenger')`,
        [
          'Concurrency Passenger',
          `passenger-${uniqueSuffix}@example.test`,
          'integration-fixture-not-used-for-login',
        ]
      );
      passengerUserId = passengerResult.insertId;

      const [driverOneUserResult] = await pool.execute(
        `INSERT INTO users (name, email, password_hash, role)
         VALUES (?, ?, ?, 'driver')`,
        [
          'Concurrency Driver One',
          `driver-one-${uniqueSuffix}@example.test`,
          'integration-fixture-not-used-for-login',
        ]
      );
      driverOneUserId = driverOneUserResult.insertId;

      const [driverTwoUserResult] = await pool.execute(
        `INSERT INTO users (name, email, password_hash, role)
         VALUES (?, ?, ?, 'driver')`,
        [
          'Concurrency Driver Two',
          `driver-two-${uniqueSuffix}@example.test`,
          'integration-fixture-not-used-for-login',
        ]
      );
      driverTwoUserId = driverTwoUserResult.insertId;

      const [driverOneProfileResult] = await pool.execute(
        `INSERT INTO drivers (
           user_id,
           license_number,
           vehicle_model,
           vehicle_number,
           availability_status
         )
         VALUES (?, ?, ?, ?, 'available')`,
        [
          driverOneUserId,
          `LIC-${uniqueSuffix}-1`,
          'Integration Test Vehicle',
          `VEH-${vehicleSuffix}-1`,
        ]
      );
      driverOneProfileId = driverOneProfileResult.insertId;

      const [driverTwoProfileResult] = await pool.execute(
        `INSERT INTO drivers (
           user_id,
           license_number,
           vehicle_model,
           vehicle_number,
           availability_status
         )
         VALUES (?, ?, ?, ?, 'available')`,
        [
          driverTwoUserId,
          `LIC-${uniqueSuffix}-2`,
          'Integration Test Vehicle',
          `VEH-${vehicleSuffix}-2`,
        ]
      );
      driverTwoProfileId = driverTwoProfileResult.insertId;

      const [rideResult] = await pool.execute(
        `INSERT INTO rides (
           passenger_id,
           driver_id,
           pickup_location,
           dropoff_location,
           estimated_distance_km,
           fare,
           status
         )
         VALUES (?, NULL, ?, ?, ?, ?, 'requested')`,
        [
          passengerUserId,
          'Concurrency Pickup',
          'Concurrency Drop-off',
          10,
          175,
        ]
      );
      rideId = rideResult.insertId;

      const driverOneToken = jwt.sign(
        { userId: driverOneUserId, role: 'driver' },
        process.env.JWT_SECRET,
        { expiresIn: '1h' }
      );
      const driverTwoToken = jwt.sign(
        { userId: driverTwoUserId, role: 'driver' },
        process.env.JWT_SECRET,
        { expiresIn: '1h' }
      );

      const responses = await Promise.all([
        request(app)
          .patch(`/api/rides/${rideId}/accept`)
          .set('Authorization', `Bearer ${driverOneToken}`),
        request(app)
          .patch(`/api/rides/${rideId}/accept`)
          .set('Authorization', `Bearer ${driverTwoToken}`)
      ]);

      const successfulResponses = responses.filter(
        (response) => response.status === 200
      );
      const conflictResponses = responses.filter(
        (response) => response.status === 409
      );

      expect(successfulResponses).toHaveLength(1);
      expect(conflictResponses).toHaveLength(1);

      const [rideRows] = await pool.execute(
        `SELECT id, driver_id, status, accepted_at
         FROM rides
         WHERE id = ?`,
        [rideId]
      );

      expect(rideRows).toHaveLength(1);
      expect(rideRows[0].status).toBe('accepted');
      expect(rideRows[0].accepted_at).not.toBeNull();

      const assignedDriverId = rideRows[0].driver_id;
      expect([
        driverOneProfileId,
        driverTwoProfileId
      ]).toContain(assignedDriverId);

      const [driverOneRows] = await pool.execute(
        `SELECT availability_status
         FROM drivers
         WHERE id = ?`,
        [driverOneProfileId]
      );
      const [driverTwoRows] = await pool.execute(
        `SELECT availability_status
         FROM drivers
         WHERE id = ?`,
        [driverTwoProfileId]
      );

      expect(driverOneRows).toHaveLength(1);
      expect(driverTwoRows).toHaveLength(1);

      if (assignedDriverId === driverOneProfileId) {
        expect(driverOneRows[0].availability_status).toBe('unavailable');
        expect(driverTwoRows[0].availability_status).toBe('available');
      } else {
        expect(driverTwoRows[0].availability_status).toBe('unavailable');
        expect(driverOneRows[0].availability_status).toBe('available');
      }

      expect(successfulResponses[0].body.success).toBe(true);
      expect(successfulResponses[0].body.data.driver_id).toBe(
        assignedDriverId
      );
    } finally {
      if (rideId !== undefined) {
        await pool.execute('DELETE FROM rides WHERE id = ?', [rideId]);
      }
      if (driverOneProfileId !== undefined) {
        await pool.execute(
          'DELETE FROM drivers WHERE id = ?',
          [driverOneProfileId]
        );
      }
      if (driverTwoProfileId !== undefined) {
        await pool.execute(
          'DELETE FROM drivers WHERE id = ?',
          [driverTwoProfileId]
        );
      }
      if (passengerUserId !== undefined) {
        await pool.execute('DELETE FROM users WHERE id = ?', [
          passengerUserId
        ]);
      }
      if (driverOneUserId !== undefined) {
        await pool.execute('DELETE FROM users WHERE id = ?', [
          driverOneUserId
        ]);
      }
      if (driverTwoUserId !== undefined) {
        await pool.execute('DELETE FROM users WHERE id = ?', [
          driverTwoUserId
        ]);
      }
    }
  },
  30000
);

afterAll(async () => {
  await closeDatabaseConnection();
});
