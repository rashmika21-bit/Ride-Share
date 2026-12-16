const express = require('express');

const { getPool } = require('../config/database');
const authorize = require('../middleware/authorize');

const router = express.Router();

// Demo fare settings are centralized so they can be changed without changing
// the booking flow.
const BASE_FARE = 50;
const FARE_PER_KILOMETRE = 12.5;
const MAX_DISTANCE_KM = 999999.99;
const MAX_FARE = 99999999.99;
const OSRM_TIMEOUT_MS = 10000;

function normalizeCoordinate(value, minimum, maximum, fieldName) {
  if (
    value === undefined ||
    value === null ||
    (typeof value !== 'number' && typeof value !== 'string') ||
    (typeof value === 'string' && value.trim() === '')
  ) {
    const error = new Error(`${fieldName} is required`);
    error.status = 400;
    throw error;
  }

  const numericValue =
    typeof value === 'number' ? value : Number(String(value).trim());

  if (
    !Number.isFinite(numericValue) ||
    numericValue < minimum ||
    numericValue > maximum
  ) {
    const error = new Error(`${fieldName} is invalid`);
    error.status = 400;
    throw error;
  }

  return Number(numericValue.toFixed(7));
}

async function getVerifiedDistanceKm(pickupLongitude, pickupLatitude, destinationLongitude, destinationLatitude) {
  const controller = new AbortController();
  let timedOut = false;
  const timeout = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, OSRM_TIMEOUT_MS);

  try {
    const url =
      'https://router.project-osrm.org/route/v1/driving/' +
      `${pickupLongitude},${pickupLatitude};` +
      `${destinationLongitude},${destinationLatitude}` +
      '?overview=false';

    const response = await fetch(url, { signal: controller.signal });
    if (!response.ok) {
      const error = new Error('OSRM upstream request failed');
      error.status = 502;
      throw error;
    }

    let body;
    try {
      body = await response.json();
    } catch {
      const error = new Error('OSRM returned malformed JSON');
      error.status = 502;
      throw error;
    }

    if (
      body?.code === 'NoRoute' ||
      body?.code === 'NoSegment'
    ) {
      const error = new Error('No road route found');
      error.status = 422;
      throw error;
    }

    if (body?.code !== 'Ok') {
      const error = new Error('OSRM returned an invalid response');
      error.status = 502;
      throw error;
    }

    if (!Object.prototype.hasOwnProperty.call(body, 'routes')) {
      const error = new Error('OSRM returned malformed route data');
      error.status = 502;
      throw error;
    }

    if (!Array.isArray(body.routes)) {
      const error = new Error('OSRM returned malformed route data');
      error.status = 502;
      throw error;
    }

    if (body.routes.length === 0) {
      const error = new Error('No road route found');
      error.status = 422;
      throw error;
    }

    const routeDistanceMetres = body.routes[0]?.distance;
    if (!Number.isFinite(routeDistanceMetres) || routeDistanceMetres <= 0) {
      const error = new Error('OSRM returned an invalid route distance');
      error.status = 502;
      throw error;
    }

    const verifiedDistanceKm = Number(
      (routeDistanceMetres / 1000).toFixed(2)
    );

    if (
      !Number.isFinite(verifiedDistanceKm) ||
      verifiedDistanceKm <= 0 ||
      verifiedDistanceKm > MAX_DISTANCE_KM
    ) {
      const error = new Error('Verified distance is outside the supported range');
      error.status = 422;
      throw error;
    }

    return verifiedDistanceKm;
  } catch (error) {
    if (timedOut || error.name === 'AbortError') {
      const timeoutError = new Error('OSRM request timed out');
      timeoutError.status = 504;
      throw timeoutError;
    }
    throw error;
  } finally {
    clearTimeout(timeout);
  }
}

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
      `SELECT rides.id, rides.passenger_id, rides.driver_id,
              rides.pickup_location, rides.dropoff_location,
              rides.estimated_distance_km, rides.fare, rides.status,
              rides.requested_at, rides.accepted_at, rides.completed_at,
              rides.cancelled_at,
              driver_user.name AS driver_name,
              driver_aggregates.average_rating AS driver_average_rating,
              COALESCE(driver_aggregates.rating_count, 0) AS driver_rating_count,
              passenger_rating.rating AS passenger_rating,
              passenger_rating.feedback AS passenger_feedback
       FROM rides
       LEFT JOIN drivers AS assigned_driver
         ON assigned_driver.id = rides.driver_id
       LEFT JOIN users AS driver_user
         ON driver_user.id = assigned_driver.user_id
       LEFT JOIN (
         SELECT rated_rides.driver_id,
                AVG(rating_entries.rating) AS average_rating,
                COUNT(rating_entries.ride_id) AS rating_count
         FROM ride_ratings AS rating_entries
         INNER JOIN rides AS rated_rides
           ON rated_rides.id = rating_entries.ride_id
         WHERE rated_rides.status = ?
           AND rated_rides.driver_id IS NOT NULL
         GROUP BY rated_rides.driver_id
       ) AS driver_aggregates
         ON driver_aggregates.driver_id = rides.driver_id
       LEFT JOIN ride_ratings AS passenger_rating
         ON passenger_rating.ride_id = rides.id
       WHERE rides.passenger_id = ?
       ORDER BY rides.requested_at DESC`,
      ['completed', request.user.userId]
    );

    return response.status(200).json({
      success: true,
      data: rides
    });
  } catch (error) {
    return next(error);
  }
});

router.post('/:id/rating', authorize('passenger'), async (request, response, next) => {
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

  const { rating, feedback } = request.body || {};
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
    return response.status(400).json({
      success: false,
      message: 'Rating must be an integer between 1 and 5'
    });
  }

  if (feedback !== undefined && typeof feedback !== 'string') {
    return response.status(400).json({
      success: false,
      message: 'Feedback must be a string'
    });
  }

  const normalizedFeedback = feedback === undefined
    ? null
    : feedback.trim() || null;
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

    const [rides] = await connection.execute(
      `SELECT id, status, driver_id
       FROM rides
       WHERE id = ?
         AND passenger_id = ?
       LIMIT 1
       FOR UPDATE`,
      [rideId, request.user.userId]
    );

    if (rides.length === 0) {
      await rollbackSafely();
      return response.status(404).json({
        success: false,
        message: 'Ride not found'
      });
    }

    if (rides[0].status !== 'completed') {
      await rollbackSafely();
      return response.status(409).json({
        success: false,
        message: 'Only completed rides can be rated'
      });
    }

    if (rides[0].driver_id === null) {
      await rollbackSafely();
      return response.status(409).json({
        success: false,
        message: 'A ride must have an assigned driver to be rated'
      });
    }

    await connection.execute(
      `INSERT INTO ride_ratings (ride_id, rating, feedback)
       VALUES (?, ?, ?)`,
      [rideId, rating, normalizedFeedback]
    );

    await connection.commit();
    transactionStarted = false;

    return response.status(201).json({
      success: true,
      message: 'Ride rated successfully',
      data: {
        ride_id: rideId,
        rating,
        feedback: normalizedFeedback
      }
    });
  } catch (error) {
    await rollbackSafely();

    if (error.code === 'ER_DUP_ENTRY') {
      return response.status(409).json({
        success: false,
        message: 'This ride has already been rated'
      });
    }

    return next(error);
  } finally {
    if (connection) {
      connection.release();
    }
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
      pickup_latitude: pickupLatitudeValue,
      pickup_longitude: pickupLongitudeValue,
      destination_latitude: destinationLatitudeValue,
      destination_longitude: destinationLongitudeValue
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

    let pickupLatitude;
    let pickupLongitude;
    let destinationLatitude;
    let destinationLongitude;

    try {
      pickupLatitude = normalizeCoordinate(
        pickupLatitudeValue,
        -90,
        90,
        'Pickup latitude'
      );
      pickupLongitude = normalizeCoordinate(
        pickupLongitudeValue,
        -180,
        180,
        'Pickup longitude'
      );
      destinationLatitude = normalizeCoordinate(
        destinationLatitudeValue,
        -90,
        90,
        'Destination latitude'
      );
      destinationLongitude = normalizeCoordinate(
        destinationLongitudeValue,
        -180,
        180,
        'Destination longitude'
      );
    } catch (error) {
      if (error.status === 400) {
        return response.status(400).json({
          success: false,
          message: error.message
        });
      }
      throw error;
    }

    let verifiedDistanceKm;
    try {
      verifiedDistanceKm = await getVerifiedDistanceKm(
        pickupLongitude,
        pickupLatitude,
        destinationLongitude,
        destinationLatitude
      );
    } catch (error) {
      if (error.status === 422) {
        return response.status(422).json({
          success: false,
          message: 'No road route could be found'
        });
      }
      if (error.status === 504) {
        return response.status(504).json({
          success: false,
          message: 'Road route service timed out'
        });
      }
      return response.status(502).json({
        success: false,
        message: 'Road route service is unavailable'
      });
    }

    const fare = Number(
      (BASE_FARE + verifiedDistanceKm * FARE_PER_KILOMETRE).toFixed(2)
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
         pickup_latitude,
         pickup_longitude,
         destination_latitude,
         destination_longitude,
         estimated_distance_km,
         fare,
         status
       )
       VALUES (?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, 'requested')`,
      [
        passengerId,
        normalizedPickupLocation,
        normalizedDropoffLocation,
        pickupLatitude,
        pickupLongitude,
        destinationLatitude,
        destinationLongitude,
        verifiedDistanceKm,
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
        pickup_latitude: pickupLatitude,
        pickup_longitude: pickupLongitude,
        destination_latitude: destinationLatitude,
        destination_longitude: destinationLongitude,
        estimated_distance_km: verifiedDistanceKm,
        fare,
        status: 'requested'
      }
    });
  } catch (error) {
    return next(error);
  }
});

module.exports = router;
