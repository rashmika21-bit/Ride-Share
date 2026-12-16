const express = require('express');

const { getPool } = require('../config/database');

const router = express.Router();
const recentRidesLimit = 10;

router.get('/analytics', async (_request, response, next) => {
  try {
    const pool = getPool();
    const [[userCounts]] = await pool.execute(
      `SELECT
         COALESCE(SUM(role = ?), 0) AS total_passengers,
         COALESCE(SUM(role = ?), 0) AS total_drivers
       FROM users`,
      ['passenger', 'driver']
    );
    const [[rideCounts]] = await pool.execute(
      `SELECT
         COUNT(*) AS total_rides,
         COALESCE(SUM(status = ?), 0) AS requested,
         COALESCE(SUM(status = ?), 0) AS accepted,
         COALESCE(SUM(status = ?), 0) AS in_progress,
         COALESCE(SUM(status = ?), 0) AS completed,
         COALESCE(SUM(status = ?), 0) AS cancelled
       FROM rides`,
      ['requested', 'accepted', 'in_progress', 'completed', 'cancelled']
    );
    const [recentRides] = await pool.execute(
      `SELECT
         rides.id,
         passengers.name AS passenger_name,
         drivers.name AS driver_name,
         rides.pickup_location,
         rides.dropoff_location,
         rides.fare,
         rides.status,
         rides.requested_at
       FROM rides
       INNER JOIN users AS passengers
         ON passengers.id = rides.passenger_id
       LEFT JOIN drivers AS driver_profiles
         ON driver_profiles.id = rides.driver_id
       LEFT JOIN users AS drivers
         ON drivers.id = driver_profiles.user_id
       ORDER BY rides.requested_at DESC, rides.id DESC
       LIMIT ?`,
      [recentRidesLimit]
    );

    const requested = Number(rideCounts.requested);
    const accepted = Number(rideCounts.accepted);
    const inProgress = Number(rideCounts.in_progress);

    return response.status(200).json({
      success: true,
      data: {
        totals: {
          passengers: Number(userCounts.total_passengers),
          drivers: Number(userCounts.total_drivers),
          rides: Number(rideCounts.total_rides)
        },
        rideStatusCounts: {
          requested,
          accepted,
          in_progress: inProgress,
          completed: Number(rideCounts.completed),
          cancelled: Number(rideCounts.cancelled),
          active: requested + accepted + inProgress
        },
        recentRides
      }
    });
  } catch (error) {
    return next(error);
  }
});

module.exports = router;
