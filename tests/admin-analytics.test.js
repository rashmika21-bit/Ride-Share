/* global afterEach, beforeEach, jest */

process.env.JWT_SECRET = 'test-secret';

jest.mock('../src/config/database', () => ({
  getPool: jest.fn()
}));

const jwt = require('jsonwebtoken');
const request = require('supertest');

const app = require('../src/app');
const { getPool } = require('../src/config/database');

function createToken(role) {
  return jwt.sign({ userId: 1, role }, process.env.JWT_SECRET, {
    expiresIn: '1h'
  });
}

describe('GET /api/admin/analytics', () => {
  let execute;

  beforeEach(() => {
    execute = jest.fn();
    getPool.mockReturnValue({ execute });
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  test('returns 401 without a token', async () => {
    const response = await request(app).get('/api/admin/analytics');

    expect(response.status).toBe(401);
    expect(execute).not.toHaveBeenCalled();
  });

  test.each(['passenger', 'driver'])(
    'returns 403 for a valid %s token',
    async (role) => {
      const response = await request(app)
        .get('/api/admin/analytics')
        .set('Authorization', `Bearer ${createToken(role)}`);

      expect(response.status).toBe(403);
      expect(execute).not.toHaveBeenCalled();
    }
  );

  test('returns aggregate values and a limited recent-rides list for admins', async () => {
    const recentRides = [
      {
        id: 21,
        passenger_name: 'Passenger One',
        driver_name: 'Driver One',
        pickup_location: 'Station',
        dropoff_location: 'Airport',
        fare: 25.5,
        status: 'completed',
        requested_at: '2026-12-01 10:00:00'
      },
      {
        id: 20,
        passenger_name: 'Passenger Two',
        driver_name: null,
        pickup_location: 'Library',
        dropoff_location: 'Campus',
        fare: 12,
        status: 'requested',
        requested_at: '2026-12-01 09:00:00'
      }
    ];
    execute
      .mockResolvedValueOnce([[
        { total_passengers: 8, total_drivers: 3 }
      ]])
      .mockResolvedValueOnce([[
        {
          total_rides: 20,
          requested: 2,
          accepted: 3,
          in_progress: 1,
          completed: 11,
          cancelled: 3
        }
      ]])
      .mockResolvedValueOnce([recentRides]);

    const response = await request(app)
      .get('/api/admin/analytics')
      .set('Authorization', `Bearer ${createToken('admin')}`);

    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      success: true,
      data: {
        totals: {
          passengers: 8,
          drivers: 3,
          rides: 20
        },
        rideStatusCounts: {
          requested: 2,
          accepted: 3,
          in_progress: 1,
          completed: 11,
          cancelled: 3,
          active: 6
        },
        recentRides
      }
    });
    expect(execute).toHaveBeenNthCalledWith(
      1,
      expect.stringContaining('FROM users'),
      ['passenger', 'driver']
    );
    expect(execute).toHaveBeenNthCalledWith(
      2,
      expect.stringContaining('FROM rides'),
      ['requested', 'accepted', 'in_progress', 'completed', 'cancelled']
    );
    expect(execute).toHaveBeenNthCalledWith(
      3,
      expect.stringContaining('LIMIT ?'),
      [10]
    );
    expect(response.body.data.recentRides[0]).not.toHaveProperty('password_hash');
    expect(response.body.data.recentRides[0]).not.toHaveProperty('email');
  });
});
