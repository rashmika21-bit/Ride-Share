const express = require('express');

const { getPool } = require('../config/database');
const authorize = require('../middleware/authorize');

const router = express.Router();

// Demo fare settings are centralized so they can be changed without changing
// the booking flow. This project does not use live distance or map services.
const BASE_FARE = 50;
const FARE_PER_KILOMETRE = 12.5;
const MAX_DISTANCE_KM = 999999.99;
const MAX_FARE = 99999999.99;

router.get('/available', authorize('driver'), async (request, response, next) => {
  try {
    const pool = getPool();
    const [rides] = await pool.execute(
      'SELECT id, pickup_location, dropoff_location, estimated_distance_km, fare, requested_at FROM rides WHERE status = ? ORDER BY requested_at ASC',
      ['requested']
    );

    return response.status(200).json({
      success: true,
      data: rides
    });
  } catch (error) {
    return next(error);
  }
});

router.get('/driver', authorize('driver'), async (request, response, next) => {
  try {
    const pool = getPool();
    const [drivers] = await pool.execute(
      'SELECT id FROM drivers WHERE user_id = ? LIMIT 1',
      [request.user.userId]
    );

    if (drivers.length === 0) {
      return response.status(403).json({
        success: false,
        message: 'Driver profile is required'
      });
    }

    const [rides] = await pool.execute(
      `SELECT id, passenger_id, driver_id, pickup_location,
              dropoff_location, estimated_distance_km, fare, status,
              requested_at, accepted_at, completed_at, cancelled_at
       FROM rides
       WHERE driver_id = ?
         AND status IN ('accepted', 'in_progress', 'completed')
       ORDER BY updated_at DESC`,
      [drivers[0].id]
    );

    return response.status(200).json({
      success: true,
      data: rides
    });
  } catch (error) {
    return next(error);
  }
});

router.patch(
  '/:id/accept',
  authorize('driver'),
  async (request, response, next) => {
    const rideId = Number(request.params.id);

    if (
      !/^\d+$/.test(request.params.id) ||
      !Number.isSafeInteger(rideId) ||
      rideId <= 0
    ) {
      return response.status(400).json({
        success: false,
        message: 'Ride ID must be a positive integer'
      });
    }

    let connection;
    let transactionStarted = false;

    const rollbackSafely = async () => {
      if (transactionStarted && connection) {
        try {
          await connection.rollback();
        } catch {
          // Preserve the original response or error if rollback also fails.
        } finally {
          transactionStarted = false;
        }
      }
    };

    try {
      const pool = getPool();
      connection = await pool.getConnection();
      await connection.beginTransaction();
      transactionStarted = true;

      const [drivers] = await connection.execute(
        `SELECT id, availability_status
         FROM drivers
         WHERE user_id = ?
         LIMIT 1
         FOR UPDATE`,
        [request.user.userId]
      );

      if (drivers.length === 0) {
        await rollbackSafely();
        return response.status(403).json({
          success: false,
          message: 'Driver profile is required'
        });
      }

      if (drivers[0].availability_status !== 'available') {
        await rollbackSafely();
        return response.status(409).json({
          success: false,
          message: 'Driver is unavailable'
        });
      }

      const [rides] = await connection.execute(
        `SELECT id, passenger_id, driver_id, pickup_location,
                dropoff_location, estimated_distance_km, fare, status,
                requested_at, accepted_at, completed_at, cancelled_at
         FROM rides
         WHERE id = ?
         LIMIT 1
         FOR UPDATE`,
        [rideId]
      );

      if (rides.length === 0) {
        await rollbackSafely();
        return response.status(404).json({
          success: false,
          message: 'Ride not found'
        });
      }

      if (rides[0].status !== 'requested' || rides[0].driver_id !== null) {
        await rollbackSafely();
        return response.status(409).json({
          success: false,
          message: 'Only requested rides without a driver can be accepted'
        });
      }

      const [updateResult] = await connection.execute(
        `UPDATE rides
         SET driver_id = ?,
             status = 'accepted',
             accepted_at = CURRENT_TIMESTAMP
         WHERE id = ?
           AND status = 'requested'
           AND driver_id IS NULL`,
        [drivers[0].id, rideId]
      );

      if (updateResult.affectedRows === 0) {
        await rollbackSafely();
        return response.status(409).json({
          success: false,
          message: 'Ride is no longer available for acceptance'
        });
      }

      const [availabilityResult] = await connection.execute(
        `UPDATE drivers
         SET availability_status = 'unavailable'
         WHERE id = ?
           AND availability_status = 'available'`,
        [drivers[0].id]
      );

      if (availabilityResult.affectedRows !== 1) {
        await rollbackSafely();
        return response.status(409).json({
          success: false,
          message: 'Driver availability could not be updated'
        });
      }

      const [updatedRides] = await connection.execute(
        `SELECT id, passenger_id, driver_id, pickup_location,
                dropoff_location, estimated_distance_km, fare, status,
                requested_at, accepted_at, completed_at, cancelled_at
         FROM rides
         WHERE id = ?
         LIMIT 1`,
        [rideId]
      );

      await connection.commit();
      transactionStarted = false;

      return response.status(200).json({
        success: true,
        message: 'Ride accepted successfully',
        data: updatedRides[0]
      });
    } catch (error) {
      await rollbackSafely();
      return next(error);
    } finally {
      if (connection) {
        connection.release();
      }
    }
  }
);

router.patch(
  '/:id/start',
  authorize('driver'),
  async (request, response, next) => {
    const rideId = Number(request.params.id);

    if (
      !/^\d+$/.test(request.params.id) ||
      !Number.isSafeInteger(rideId) ||
      rideId <= 0
    ) {
      return response.status(400).json({
        success: false,
        message: 'Ride ID must be a positive integer'
      });
    }

    let connection;
    let transactionStarted = false;

    const rollbackSafely = async () => {
      if (transactionStarted && connection) {
        try {
          await connection.rollback();
        } catch {
          // Preserve the original response or error if rollback also fails.
        } finally {
          transactionStarted = false;
        }
      }
    };

    try {
      const pool = getPool();
      connection = await pool.getConnection();
      await connection.beginTransaction();
      transactionStarted = true;

      const [drivers] = await connection.execute(
        `SELECT id
         FROM drivers
         WHERE user_id = ?
         LIMIT 1
         FOR UPDATE`,
        [request.user.userId]
      );

      if (drivers.length === 0) {
        await rollbackSafely();
        return response.status(404).json({
          success: false,
          message: 'Ride not found'
        });
      }

      const [rides] = await connection.execute(
        `SELECT id, passenger_id, driver_id, pickup_location,
                dropoff_location, estimated_distance_km, fare, status,
                requested_at, accepted_at, completed_at, cancelled_at
         FROM rides
         WHERE id = ?
         LIMIT 1
         FOR UPDATE`,
        [rideId]
      );

      if (
        rides.length === 0 ||
        rides[0].driver_id !== drivers[0].id
      ) {
        await rollbackSafely();
        return response.status(404).json({
          success: false,
          message: 'Ride not found'
        });
      }

      if (rides[0].status !== 'accepted') {
        await rollbackSafely();
        return response.status(409).json({
          success: false,
          message: 'Only accepted rides can be started'
        });
      }

      const [updateResult] = await connection.execute(
        `UPDATE rides
         SET status = 'in_progress'
         WHERE id = ?
           AND driver_id = ?
           AND status = 'accepted'`,
        [rideId, drivers[0].id]
      );

      if (updateResult.affectedRows === 0) {
        await rollbackSafely();
        return response.status(409).json({
          success: false,
          message: 'Ride can no longer be started'
        });
      }

      const [updatedRides] = await connection.execute(
        `SELECT id, passenger_id, driver_id, pickup_location,
                dropoff_location, estimated_distance_km, fare, status,
                requested_at, accepted_at, completed_at, cancelled_at
         FROM rides
         WHERE id = ?
         LIMIT 1`,
        [rideId]
      );

      await connection.commit();
      transactionStarted = false;

      return response.status(200).json({
        success: true,
        message: 'Ride started successfully',
        data: updatedRides[0]
      });
    } catch (error) {
      await rollbackSafely();
      return next(error);
    } finally {
      if (connection) {
        connection.release();
      }
    }
  }
);

router.patch(
  '/:id/complete',
  authorize('driver'),
  async (request, response, next) => {
    const rideId = Number(request.params.id);

    if (
      !/^\d+$/.test(request.params.id) ||
      !Number.isSafeInteger(rideId) ||
      rideId <= 0
    ) {
      return response.status(400).json({
        success: false,
        message: 'Ride ID must be a positive integer'
      });
    }

    let connection;
    let transactionStarted = false;

    const rollbackSafely = async () => {
      if (transactionStarted && connection) {
        try {
          await connection.rollback();
        } catch {
          // Preserve the original response or error if rollback also fails.
        } finally {
          transactionStarted = false;
        }
      }
    };

    try {
      const pool = getPool();
      connection = await pool.getConnection();
      await connection.beginTransaction();
      transactionStarted = true;

      const [drivers] = await connection.execute(
        `SELECT id
         FROM drivers
         WHERE user_id = ?
         LIMIT 1
         FOR UPDATE`,
        [request.user.userId]
      );

      if (drivers.length === 0) {
        await rollbackSafely();
        return response.status(404).json({
          success: false,
          message: 'Ride not found'
        });
      }

      const [rides] = await connection.execute(
        `SELECT id, passenger_id, driver_id, pickup_location,
                dropoff_location, estimated_distance_km, fare, status,
                requested_at, accepted_at, completed_at, cancelled_at
         FROM rides
         WHERE id = ?
         LIMIT 1
         FOR UPDATE`,
        [rideId]
      );

      if (
        rides.length === 0 ||
        rides[0].driver_id !== drivers[0].id
      ) {
        await rollbackSafely();
        return response.status(404).json({
          success: false,
          message: 'Ride not found'
        });
      }

      if (rides[0].status !== 'in_progress') {
        await rollbackSafely();
        return response.status(409).json({
          success: false,
          message: 'Only in-progress rides can be completed'
        });
      }

      const [updateResult] = await connection.execute(
        `UPDATE rides
         SET status = 'completed',
             completed_at = CURRENT_TIMESTAMP
         WHERE id = ?
           AND driver_id = ?
           AND status = 'in_progress'`,
        [rideId, drivers[0].id]
      );

      if (updateResult.affectedRows === 0) {
        await rollbackSafely();
        return response.status(409).json({
          success: false,
          message: 'Ride can no longer be completed'
        });
      }

      const [availabilityResult] = await connection.execute(
        `UPDATE drivers
         SET availability_status = 'available'
         WHERE id = ?
           AND availability_status = 'unavailable'`,
        [drivers[0].id]
      );

      if (availabilityResult.affectedRows !== 1) {
        await rollbackSafely();
        return response.status(409).json({
          success: false,
          message: 'Driver availability could not be updated'
        });
      }

      const [updatedRides] = await connection.execute(
        `SELECT id, passenger_id, driver_id, pickup_location,
                dropoff_location, estimated_distance_km, fare, status,
                requested_at, accepted_at, completed_at, cancelled_at
         FROM rides
         WHERE id = ?
         LIMIT 1`,
        [rideId]
      );

      await connection.commit();
      transactionStarted = false;

      return response.status(200).json({
        success: true,
        message: 'Ride completed successfully',
        data: updatedRides[0]
      });
    } catch (error) {
      await rollbackSafely();
      return next(error);
    } finally {
      if (connection) {
        connection.release();
      }
    }
  }
);

router.get('/', authorize('passenger'), async (request, response, next) => {
  try {
    const pool = getPool();
    const [rides] = await pool.execute(
      'SELECT id, passenger_id, driver_id, pickup_location, dropoff_location, estimated_distance_km, fare, status, requested_at, accepted_at, completed_at, cancelled_at FROM rides WHERE passenger_id = ? ORDER BY requested_at DESC',
      [request.user.userId]
    );

    return response.status(200).json({
      success: true,
      data: rides
    });
  } catch (error) {
    return next(error);
  }
});

router.patch(
  '/:id/cancel',
  authorize('passenger'),
  async (request, response, next) => {
  const rideId = Number(request.params.id);

  if (
    !/^\d+$/.test(request.params.id) ||
    !Number.isSafeInteger(rideId) ||
    rideId <= 0
  ) {
    return response.status(400).json({
      success: false,
      message: 'Ride ID must be a positive integer'
    });
  }

  try {
    const passengerId = request.user.userId;
    const pool = getPool();
    const [updateResult] = await pool.execute(
      `UPDATE rides
       SET status = 'cancelled', cancelled_at = CURRENT_TIMESTAMP
       WHERE id = ? AND passenger_id = ? AND status = 'requested'`,
      [rideId, passengerId]
    );

    if (updateResult.affectedRows === 0) {
      const [matchingRides] = await pool.execute(
        'SELECT status FROM rides WHERE id = ? AND passenger_id = ? LIMIT 1',
        [rideId, passengerId]
      );

      if (matchingRides.length === 0) {
        return response.status(404).json({
          success: false,
          message: 'Ride not found'
        });
      }

      return response.status(409).json({
        success: false,
        message: 'Only requested rides can be cancelled'
      });
    }

    const [rides] = await pool.execute(
      'SELECT id, passenger_id, driver_id, pickup_location, dropoff_location, estimated_distance_km, fare, status, requested_at, accepted_at, completed_at, cancelled_at FROM rides WHERE id = ? AND passenger_id = ? LIMIT 1',
      [rideId, passengerId]
    );

    return response.status(200).json({
      success: true,
      data: rides[0]
    });
  } catch (error) {
    return next(error);
  }
  }
);

router.post('/', authorize('passenger'), async (request, response, next) => {
  try {
    const {
      pickup_location: pickupLocation,
      dropoff_location: dropoffLocation,
      estimated_distance_km: estimatedDistance
    } = request.body || {};

    if (
      typeof pickupLocation !== 'string' ||
      typeof dropoffLocation !== 'string'
    ) {
      return response.status(400).json({
        success: false,
        message: 'Pickup and drop-off locations are required'
      });
    }

    const normalizedPickupLocation = pickupLocation.trim();
    const normalizedDropoffLocation = dropoffLocation.trim();

    if (
      !normalizedPickupLocation ||
      !normalizedDropoffLocation ||
      normalizedPickupLocation.length > 255 ||
      normalizedDropoffLocation.length > 255
    ) {
      return response.status(400).json({
        success: false,
        message:
          'Pickup and drop-off locations must be non-empty and no longer than 255 characters'
      });
    }

    if (
      typeof estimatedDistance !== 'number' ||
      !Number.isFinite(estimatedDistance) ||
      estimatedDistance <= 0 ||
      estimatedDistance > MAX_DISTANCE_KM
    ) {
      return response.status(400).json({
        success: false,
        message:
          'Estimated distance must be a finite number greater than zero and no more than 999999.99 km'
      });
    }

    const distanceInHundredths = Math.round(estimatedDistance * 100);
    if (
      !Number.isSafeInteger(distanceInHundredths) ||
      Math.abs(estimatedDistance - distanceInHundredths / 100) >
        Number.EPSILON
    ) {
      return response.status(400).json({
        success: false,
        message: 'Estimated distance must have no more than 2 decimal places'
      });
    }

    const fare = Number(
      (BASE_FARE + estimatedDistance * FARE_PER_KILOMETRE).toFixed(2)
    );
    if (
      !Number.isFinite(fare) ||
      fare < 0 ||
      fare > MAX_FARE
    ) {
      return response.status(400).json({
        success: false,
        message: 'Calculated fare exceeds the supported database range'
      });
    }
    const passengerId = request.user.userId;
    const pool = getPool();
    const [result] = await pool.execute(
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
        passengerId,
        normalizedPickupLocation,
        normalizedDropoffLocation,
        estimatedDistance,
        fare
      ]
    );

    return response.status(201).json({
      success: true,
      data: {
        id: result.insertId,
        passenger_id: passengerId,
        pickup_location: normalizedPickupLocation,
        dropoff_location: normalizedDropoffLocation,
        estimated_distance_km: estimatedDistance,
        fare,
        status: 'requested'
      }
    });
  } catch (error) {
    return next(error);
  }
});

module.exports = router;
