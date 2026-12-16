/* global afterEach, beforeEach, jest */

process.env.JWT_SECRET = 'test-secret';

jest.mock('../src/config/database', () => ({
  getPool: jest.fn()
}));

const jwt = require('jsonwebtoken');
const request = require('supertest');

const app = require('../src/app');
const { getPool } = require('../src/config/database');

function createToken(role = 'passenger') {
  return jwt.sign({ userId: 42, role }, process.env.JWT_SECRET, {
    expiresIn: '1h'
  });
}

describe('PATCH /api/rides/:id/complete', () => {
  let connection;
  let execute;
  let getConnection;
  let beginTransaction;
  let commit;
  let rollback;
  let release;

  beforeEach(() => {
    execute = jest.fn();
    beginTransaction = jest.fn().mockResolvedValue();
    commit = jest.fn().mockResolvedValue();
    rollback = jest.fn().mockResolvedValue();
    release = jest.fn();
    connection = {
      beginTransaction,
      commit,
      execute,
      release,
      rollback
    };
    getConnection = jest.fn().mockResolvedValue(connection);
    getPool.mockReturnValue({ getConnection });
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  function mockSuccessfulCompletion() {
    const completedRide = {
      id: 12,
      passenger_id: 42,
      driver_id: 7,
      pickup_location: 'Campus Gate',
      dropoff_location: 'Library',
      estimated_distance_km: 10,
      fare: 175,
      status: 'completed',
      requested_at: '2026-10-25 10:00:00',
      accepted_at: '2026-10-25 10:05:00',
      completed_at: '2026-10-25 10:30:00',
      cancelled_at: null
    };
    execute
      .mockResolvedValueOnce([[{ id: 7 }]])
      .mockResolvedValueOnce([[
        { id: 12, passenger_id: 42, driver_id: 7, status: 'in_progress' }
      ]])
      .mockResolvedValueOnce([{ affectedRows: 1 }])
      .mockResolvedValueOnce([{ affectedRows: 1 }])
      .mockResolvedValueOnce([[completedRide]]);

    return completedRide;
  }

  test('completes an in-progress ride assigned to the authenticated driver', async () => {
    const completedRide = mockSuccessfulCompletion();

    const response = await request(app)
      .patch('/api/rides/12/complete')
      .set('Authorization', `Bearer ${createToken('driver')}`);

    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      success: true,
      message: 'Ride completed successfully',
      data: completedRide
    });
    expect(execute).toHaveBeenNthCalledWith(
      1,
      expect.stringContaining('WHERE user_id = ?'),
      [42]
    );
    expect(execute).toHaveBeenNthCalledWith(
      3,
      expect.stringContaining("SET status = 'completed'"),
      [12, 7]
    );
    expect(execute).toHaveBeenNthCalledWith(
      4,
      expect.stringContaining("SET availability_status = 'available'"),
      [7]
    );
    expect(execute.mock.calls[2][0]).toContain(
      'completed_at = CURRENT_TIMESTAMP'
    );
    expect(beginTransaction).toHaveBeenCalledTimes(1);
    expect(commit).toHaveBeenCalledTimes(1);
    expect(rollback).not.toHaveBeenCalled();
    expect(release).toHaveBeenCalledTimes(1);
  });

  test('rejects unauthenticated requests without database access', async () => {
    const response = await request(app).patch('/api/rides/12/complete');

    expect(response.status).toBe(401);
    expect(getConnection).not.toHaveBeenCalled();
  });

  test('rejects passenger requests without database access', async () => {
    const response = await request(app)
      .patch('/api/rides/12/complete')
      .set('Authorization', `Bearer ${createToken('passenger')}`);

    expect(response.status).toBe(403);
    expect(getConnection).not.toHaveBeenCalled();
  });

  test.each([
    '/api/rides/0/complete',
    '/api/rides/-1/complete',
    '/api/rides/abc/complete',
    '/api/rides/1.5/complete'
  ])('rejects invalid ride ID %s without database access', async (path) => {
    const response = await request(app)
      .patch(path)
      .set('Authorization', `Bearer ${createToken('driver')}`);

    expect(response.status).toBe(400);
    expect(getConnection).not.toHaveBeenCalled();
  });

  test('returns 404 when the ride does not exist', async () => {
    execute
      .mockResolvedValueOnce([[{ id: 7 }]])
      .mockResolvedValueOnce([[]]);

    const response = await request(app)
      .patch('/api/rides/12/complete')
      .set('Authorization', `Bearer ${createToken('driver')}`);

    expect(response.status).toBe(404);
    expect(response.body.message).toBe('Ride not found');
    expect(rollback).toHaveBeenCalledTimes(1);
    expect(release).toHaveBeenCalledTimes(1);
  });

  test('returns 404 when the ride belongs to another driver', async () => {
    execute
      .mockResolvedValueOnce([[{ id: 7 }]])
      .mockResolvedValueOnce([[
        { id: 12, driver_id: 8, status: 'in_progress' }
      ]]);

    const response = await request(app)
      .patch('/api/rides/12/complete')
      .set('Authorization', `Bearer ${createToken('driver')}`);

    expect(response.status).toBe(404);
    expect(response.body.message).toBe('Ride not found');
    expect(rollback).toHaveBeenCalledTimes(1);
    expect(release).toHaveBeenCalledTimes(1);
  });

  test.each(['requested', 'accepted', 'completed', 'cancelled'])(
    'returns 409 when the ride status is %s',
    async (status) => {
      execute
        .mockResolvedValueOnce([[{ id: 7 }]])
        .mockResolvedValueOnce([[
          { id: 12, driver_id: 7, status }
        ]]);

      const response = await request(app)
        .patch('/api/rides/12/complete')
        .set('Authorization', `Bearer ${createToken('driver')}`);

      expect(response.status).toBe(409);
      expect(execute).toHaveBeenCalledTimes(2);
      expect(rollback).toHaveBeenCalledTimes(1);
      expect(release).toHaveBeenCalledTimes(1);
    }
  );

  test('forwards a driver lookup database error and releases the connection', async () => {
    execute.mockRejectedValueOnce(new Error('Driver lookup failed'));

    const response = await request(app)
      .patch('/api/rides/12/complete')
      .set('Authorization', `Bearer ${createToken('driver')}`);

    expect(response.status).toBe(500);
    expect(rollback).toHaveBeenCalledTimes(1);
    expect(release).toHaveBeenCalledTimes(1);
  });

  test('forwards a ride update database error and releases the connection', async () => {
    execute
      .mockResolvedValueOnce([[{ id: 7 }]])
      .mockResolvedValueOnce([[
        { id: 12, driver_id: 7, status: 'in_progress' }
      ]])
      .mockRejectedValueOnce(new Error('Ride update failed'));

    const response = await request(app)
      .patch('/api/rides/12/complete')
      .set('Authorization', `Bearer ${createToken('driver')}`);

    expect(response.status).toBe(500);
    expect(rollback).toHaveBeenCalledTimes(1);
    expect(release).toHaveBeenCalledTimes(1);
  });

  test('rolls back when making the driver available fails', async () => {
    execute
      .mockResolvedValueOnce([[{ id: 7 }]])
      .mockResolvedValueOnce([[
        { id: 12, driver_id: 7, status: 'in_progress' }
      ]])
      .mockResolvedValueOnce([{ affectedRows: 1 }])
      .mockRejectedValueOnce(new Error('Availability update failed'));

    const response = await request(app)
      .patch('/api/rides/12/complete')
      .set('Authorization', `Bearer ${createToken('driver')}`);

    expect(response.status).toBe(500);
    expect(rollback).toHaveBeenCalledTimes(1);
    expect(release).toHaveBeenCalledTimes(1);
  });

  test('rolls back when the driver availability update affects zero rows', async () => {
    execute
      .mockResolvedValueOnce([[{ id: 7 }]])
      .mockResolvedValueOnce([[
        { id: 12, driver_id: 7, status: 'in_progress' }
      ]])
      .mockResolvedValueOnce([{ affectedRows: 1 }])
      .mockResolvedValueOnce([{ affectedRows: 0 }]);

    const response = await request(app)
      .patch('/api/rides/12/complete')
      .set('Authorization', `Bearer ${createToken('driver')}`);

    expect(response.status).toBe(409);
    expect(rollback).toHaveBeenCalledTimes(1);
    expect(commit).not.toHaveBeenCalled();
    expect(release).toHaveBeenCalledTimes(1);
  });

  test('preserves the original error when rollback fails', async () => {
    execute.mockRejectedValueOnce(new Error('Driver lookup failed'));
    rollback.mockRejectedValueOnce(new Error('Rollback failed'));

    const response = await request(app)
      .patch('/api/rides/12/complete')
      .set('Authorization', `Bearer ${createToken('driver')}`);

    expect(response.status).toBe(500);
    expect(response.body).toEqual({
      success: false,
      message: 'Internal server error'
    });
    expect(release).toHaveBeenCalledTimes(1);
  });

  test('releases the connection when commit fails', async () => {
    mockSuccessfulCompletion();
    commit.mockRejectedValueOnce(new Error('Commit failed'));

    const response = await request(app)
      .patch('/api/rides/12/complete')
      .set('Authorization', `Bearer ${createToken('driver')}`);

    expect(response.status).toBe(500);
    expect(rollback).toHaveBeenCalledTimes(1);
    expect(release).toHaveBeenCalledTimes(1);
  });
});

describe('PATCH /api/rides/:id/start', () => {
  let connection;
  let execute;
  let getConnection;
  let beginTransaction;
  let commit;
  let rollback;
  let release;

  beforeEach(() => {
    execute = jest.fn();
    beginTransaction = jest.fn().mockResolvedValue();
    commit = jest.fn().mockResolvedValue();
    rollback = jest.fn().mockResolvedValue();
    release = jest.fn();
    connection = {
      beginTransaction,
      commit,
      execute,
      release,
      rollback
    };
    getConnection = jest.fn().mockResolvedValue(connection);
    getPool.mockReturnValue({ getConnection });
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  function mockSuccessfulStart() {
    const startedRide = {
      id: 12,
      passenger_id: 42,
      driver_id: 7,
      pickup_location: 'Campus Gate',
      dropoff_location: 'Library',
      estimated_distance_km: 10,
      fare: 175,
      status: 'in_progress',
      requested_at: '2026-10-25 10:00:00',
      accepted_at: '2026-10-25 10:05:00',
      completed_at: null,
      cancelled_at: null
    };
    execute
      .mockResolvedValueOnce([[{ id: 7 }]])
      .mockResolvedValueOnce([[
        { id: 12, passenger_id: 42, driver_id: 7, status: 'accepted' }
      ]])
      .mockResolvedValueOnce([{ affectedRows: 1 }])
      .mockResolvedValueOnce([[startedRide]]);

    return startedRide;
  }

  test('starts an accepted ride assigned to the authenticated driver', async () => {
    const startedRide = mockSuccessfulStart();

    const response = await request(app)
      .patch('/api/rides/12/start')
      .set('Authorization', `Bearer ${createToken('driver')}`);

    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      success: true,
      message: 'Ride started successfully',
      data: startedRide
    });
    expect(execute).toHaveBeenNthCalledWith(
      1,
      expect.stringContaining('WHERE user_id = ?'),
      [42]
    );
    expect(execute).toHaveBeenNthCalledWith(
      3,
      expect.stringContaining("SET status = 'in_progress'"),
      [12, 7]
    );
    expect(beginTransaction).toHaveBeenCalledTimes(1);
    expect(commit).toHaveBeenCalledTimes(1);
    expect(rollback).not.toHaveBeenCalled();
    expect(release).toHaveBeenCalledTimes(1);
  });

  test('rejects passenger access without accessing the database', async () => {
    const response = await request(app)
      .patch('/api/rides/12/start')
      .set('Authorization', `Bearer ${createToken('passenger')}`);

    expect(response.status).toBe(403);
    expect(getConnection).not.toHaveBeenCalled();
  });

  test('rejects unauthenticated access without accessing the database', async () => {
    const response = await request(app).patch('/api/rides/12/start');

    expect(response.status).toBe(401);
    expect(getConnection).not.toHaveBeenCalled();
  });

  test.each([
    '/api/rides/0/start',
    '/api/rides/-1/start',
    '/api/rides/abc/start',
    '/api/rides/1.5/start'
  ])('rejects invalid ride ID %s without accessing the database', async (path) => {
    const response = await request(app)
      .patch(path)
      .set('Authorization', `Bearer ${createToken('driver')}`);

    expect(response.status).toBe(400);
    expect(getConnection).not.toHaveBeenCalled();
  });

  test('returns 404 when the ride does not exist', async () => {
    execute
      .mockResolvedValueOnce([[{ id: 7 }]])
      .mockResolvedValueOnce([[]]);

    const response = await request(app)
      .patch('/api/rides/12/start')
      .set('Authorization', `Bearer ${createToken('driver')}`);

    expect(response.status).toBe(404);
    expect(response.body.message).toBe('Ride not found');
    expect(rollback).toHaveBeenCalledTimes(1);
    expect(release).toHaveBeenCalledTimes(1);
  });

  test('returns 404 when the ride belongs to another driver', async () => {
    execute
      .mockResolvedValueOnce([[{ id: 7 }]])
      .mockResolvedValueOnce([[
        { id: 12, driver_id: 8, status: 'accepted' }
      ]]);

    const response = await request(app)
      .patch('/api/rides/12/start')
      .set('Authorization', `Bearer ${createToken('driver')}`);

    expect(response.status).toBe(404);
    expect(response.body.message).toBe('Ride not found');
    expect(rollback).toHaveBeenCalledTimes(1);
    expect(release).toHaveBeenCalledTimes(1);
  });

  test.each(['requested', 'in_progress', 'completed', 'cancelled'])(
    'returns 409 when the ride status is %s',
    async (status) => {
      execute
        .mockResolvedValueOnce([[{ id: 7 }]])
        .mockResolvedValueOnce([[
          { id: 12, driver_id: 7, status }
        ]]);

      const response = await request(app)
        .patch('/api/rides/12/start')
        .set('Authorization', `Bearer ${createToken('driver')}`);

      expect(response.status).toBe(409);
      expect(execute).toHaveBeenCalledTimes(2);
      expect(rollback).toHaveBeenCalledTimes(1);
      expect(release).toHaveBeenCalledTimes(1);
    }
  );

  test('forwards a driver lookup database error', async () => {
    execute.mockRejectedValueOnce(new Error('Driver lookup failed'));

    const response = await request(app)
      .patch('/api/rides/12/start')
      .set('Authorization', `Bearer ${createToken('driver')}`);

    expect(response.status).toBe(500);
    expect(rollback).toHaveBeenCalledTimes(1);
    expect(release).toHaveBeenCalledTimes(1);
  });

  test('forwards a ride lookup database error', async () => {
    execute
      .mockResolvedValueOnce([[{ id: 7 }]])
      .mockRejectedValueOnce(new Error('Ride lookup failed'));

    const response = await request(app)
      .patch('/api/rides/12/start')
      .set('Authorization', `Bearer ${createToken('driver')}`);

    expect(response.status).toBe(500);
    expect(rollback).toHaveBeenCalledTimes(1);
    expect(release).toHaveBeenCalledTimes(1);
  });

  test('releases the connection when the update fails', async () => {
    execute
      .mockResolvedValueOnce([[{ id: 7 }]])
      .mockResolvedValueOnce([[
        { id: 12, driver_id: 7, status: 'accepted' }
      ]])
      .mockRejectedValueOnce(new Error('Ride update failed'));

    const response = await request(app)
      .patch('/api/rides/12/start')
      .set('Authorization', `Bearer ${createToken('driver')}`);

    expect(response.status).toBe(500);
    expect(rollback).toHaveBeenCalledTimes(1);
    expect(release).toHaveBeenCalledTimes(1);
  });
});

describe('PATCH /api/rides/:id/accept', () => {
  let connection;
  let getConnection;
  let execute;
  let beginTransaction;
  let commit;
  let rollback;
  let release;

  beforeEach(() => {
    execute = jest.fn();
    beginTransaction = jest.fn().mockResolvedValue();
    commit = jest.fn().mockResolvedValue();
    rollback = jest.fn().mockResolvedValue();
    release = jest.fn();
    connection = {
      beginTransaction,
      commit,
      execute,
      release,
      rollback
    };
    getConnection = jest.fn().mockResolvedValue(connection);
    getPool.mockReturnValue({ getConnection });
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  function mockSuccessfulAcceptance() {
    const acceptedRide = {
      id: 12,
      passenger_id: 42,
      driver_id: 7,
      pickup_location: 'Campus Gate',
      dropoff_location: 'Library',
      estimated_distance_km: 10,
      fare: 175,
      status: 'accepted',
      requested_at: '2026-10-25 10:00:00',
      accepted_at: '2026-10-25 10:05:00',
      completed_at: null,
      cancelled_at: null
    };
    execute
      .mockResolvedValueOnce([[{ id: 7, availability_status: 'available' }]])
      .mockResolvedValueOnce([[
        { id: 12, passenger_id: 42, driver_id: null, status: 'requested' }
      ]])
      .mockResolvedValueOnce([{ affectedRows: 1 }])
      .mockResolvedValueOnce([{ affectedRows: 1 }])
      .mockResolvedValueOnce([[acceptedRide]]);

    return acceptedRide;
  }

  test('accepts a requested ride using the driver profile ID', async () => {
    const acceptedRide = mockSuccessfulAcceptance();

    const response = await request(app)
      .patch('/api/rides/12/accept')
      .set('Authorization', `Bearer ${createToken('driver')}`);

    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      success: true,
      message: 'Ride accepted successfully',
      data: acceptedRide
    });
    expect(getConnection).toHaveBeenCalledTimes(1);
    expect(execute).toHaveBeenNthCalledWith(
      1,
      expect.stringContaining('WHERE user_id = ?'),
      [42]
    );
    expect(execute).toHaveBeenNthCalledWith(
      3,
      expect.stringContaining('AND driver_id IS NULL'),
      [7, 12]
    );
    expect(execute).toHaveBeenNthCalledWith(
      4,
      expect.stringContaining("SET availability_status = 'unavailable'"),
      [7]
    );
    expect(beginTransaction).toHaveBeenCalledTimes(1);
    expect(commit).toHaveBeenCalledTimes(1);
    expect(rollback).not.toHaveBeenCalled();
    expect(release).toHaveBeenCalledTimes(1);
  });

  test('rejects a passenger token without accessing the database', async () => {
    const response = await request(app)
      .patch('/api/rides/12/accept')
      .set('Authorization', `Bearer ${createToken('passenger')}`);

    expect(response.status).toBe(403);
    expect(getConnection).not.toHaveBeenCalled();
  });

  test('rejects unauthenticated requests without accessing the database', async () => {
    const response = await request(app).patch('/api/rides/12/accept');

    expect(response.status).toBe(401);
    expect(getConnection).not.toHaveBeenCalled();
  });

  test.each([
    '/api/rides/0/accept',
    '/api/rides/-1/accept',
    '/api/rides/abc/accept',
    '/api/rides/1.5/accept'
  ])('rejects invalid ride ID %s without accessing the database', async (path) => {
    const response = await request(app)
      .patch(path)
      .set('Authorization', `Bearer ${createToken('driver')}`);

    expect(response.status).toBe(400);
    expect(getConnection).not.toHaveBeenCalled();
  });

  test('returns 403 when the driver profile is missing', async () => {
    execute.mockResolvedValueOnce([[]]);

    const response = await request(app)
      .patch('/api/rides/12/accept')
      .set('Authorization', `Bearer ${createToken('driver')}`);

    expect(response.status).toBe(403);
    expect(response.body.message).toBe('Driver profile is required');
    expect(rollback).toHaveBeenCalledTimes(1);
    expect(release).toHaveBeenCalledTimes(1);
  });

  test('returns 409 when the driver is unavailable', async () => {
    execute.mockResolvedValueOnce([[
      { id: 7, availability_status: 'unavailable' }
    ]]);

    const response = await request(app)
      .patch('/api/rides/12/accept')
      .set('Authorization', `Bearer ${createToken('driver')}`);

    expect(response.status).toBe(409);
    expect(response.body.message).toBe('Driver is unavailable');
    expect(execute).toHaveBeenCalledTimes(1);
    expect(rollback).toHaveBeenCalledTimes(1);
    expect(release).toHaveBeenCalledTimes(1);
  });

  test('returns 404 when the ride is missing', async () => {
    execute
      .mockResolvedValueOnce([[
        { id: 7, availability_status: 'available' }
      ]])
      .mockResolvedValueOnce([[]]);

    const response = await request(app)
      .patch('/api/rides/12/accept')
      .set('Authorization', `Bearer ${createToken('driver')}`);

    expect(response.status).toBe(404);
    expect(response.body.message).toBe('Ride not found');
    expect(rollback).toHaveBeenCalledTimes(1);
    expect(release).toHaveBeenCalledTimes(1);
  });

  test.each(['accepted', 'cancelled', 'in_progress', 'completed'])(
    'returns 409 when the ride status is %s',
    async (status) => {
      execute
        .mockResolvedValueOnce([[
          { id: 7, availability_status: 'available' }
        ]])
        .mockResolvedValueOnce([[
          { id: 12, driver_id: null, status }
        ]]);

      const response = await request(app)
        .patch('/api/rides/12/accept')
        .set('Authorization', `Bearer ${createToken('driver')}`);

      expect(response.status).toBe(409);
      expect(execute).toHaveBeenCalledTimes(2);
      expect(rollback).toHaveBeenCalledTimes(1);
      expect(release).toHaveBeenCalledTimes(1);
    }
  );

  test('returns 409 when the ride already has a driver', async () => {
    execute
      .mockResolvedValueOnce([[
        { id: 7, availability_status: 'available' }
      ]])
      .mockResolvedValueOnce([[
        { id: 12, driver_id: 8, status: 'requested' }
      ]]);

    const response = await request(app)
      .patch('/api/rides/12/accept')
      .set('Authorization', `Bearer ${createToken('driver')}`);

    expect(response.status).toBe(409);
    expect(rollback).toHaveBeenCalledTimes(1);
    expect(release).toHaveBeenCalledTimes(1);
  });

  test('returns 409 when the conditional update affects no rows', async () => {
    execute
      .mockResolvedValueOnce([[
        { id: 7, availability_status: 'available' }
      ]])
      .mockResolvedValueOnce([[
        { id: 12, driver_id: null, status: 'requested' }
      ]])
      .mockResolvedValueOnce([{ affectedRows: 0 }]);

    const response = await request(app)
      .patch('/api/rides/12/accept')
      .set('Authorization', `Bearer ${createToken('driver')}`);

    expect(response.status).toBe(409);
    expect(response.body.message).toBe('Ride is no longer available for acceptance');
    expect(rollback).toHaveBeenCalledTimes(1);
    expect(commit).not.toHaveBeenCalled();
    expect(release).toHaveBeenCalledTimes(1);
  });

  test('forwards a driver lookup database error and releases the connection', async () => {
    execute.mockRejectedValueOnce(new Error('Database unavailable'));

    const response = await request(app)
      .patch('/api/rides/12/accept')
      .set('Authorization', `Bearer ${createToken('driver')}`);

    expect(response.status).toBe(500);
    expect(rollback).toHaveBeenCalledTimes(1);
    expect(release).toHaveBeenCalledTimes(1);
  });

  test('rolls back and releases when ride update fails', async () => {
    execute
      .mockResolvedValueOnce([[
        { id: 7, availability_status: 'available' }
      ]])
      .mockResolvedValueOnce([[
        { id: 12, driver_id: null, status: 'requested' }
      ]])
      .mockRejectedValueOnce(new Error('Update failed'));

    const response = await request(app)
      .patch('/api/rides/12/accept')
      .set('Authorization', `Bearer ${createToken('driver')}`);

    expect(response.status).toBe(500);
    expect(rollback).toHaveBeenCalledTimes(1);
    expect(release).toHaveBeenCalledTimes(1);
  });

  test('rolls back when making the driver unavailable fails', async () => {
    execute
      .mockResolvedValueOnce([[
        { id: 7, availability_status: 'available' }
      ]])
      .mockResolvedValueOnce([[
        { id: 12, driver_id: null, status: 'requested' }
      ]])
      .mockResolvedValueOnce([{ affectedRows: 1 }])
      .mockRejectedValueOnce(new Error('Availability update failed'));

    const response = await request(app)
      .patch('/api/rides/12/accept')
      .set('Authorization', `Bearer ${createToken('driver')}`);

    expect(response.status).toBe(500);
    expect(rollback).toHaveBeenCalledTimes(1);
    expect(release).toHaveBeenCalledTimes(1);
  });

  test('rolls back when the driver availability update affects zero rows', async () => {
    execute
      .mockResolvedValueOnce([[
        { id: 7, availability_status: 'available' }
      ]])
      .mockResolvedValueOnce([[
        { id: 12, driver_id: null, status: 'requested' }
      ]])
      .mockResolvedValueOnce([{ affectedRows: 1 }])
      .mockResolvedValueOnce([{ affectedRows: 0 }]);

    const response = await request(app)
      .patch('/api/rides/12/accept')
      .set('Authorization', `Bearer ${createToken('driver')}`);

    expect(response.status).toBe(409);
    expect(rollback).toHaveBeenCalledTimes(1);
    expect(commit).not.toHaveBeenCalled();
    expect(release).toHaveBeenCalledTimes(1);
  });

  test('handles commit failure and releases the connection', async () => {
    mockSuccessfulAcceptance();
    commit.mockRejectedValueOnce(new Error('Commit failed'));

    const response = await request(app)
      .patch('/api/rides/12/accept')
      .set('Authorization', `Bearer ${createToken('driver')}`);

    expect(response.status).toBe(500);
    expect(rollback).toHaveBeenCalledTimes(1);
    expect(release).toHaveBeenCalledTimes(1);
  });

  test('preserves the original error when rollback fails', async () => {
    execute.mockRejectedValueOnce(new Error('Driver lookup failed'));
    rollback.mockRejectedValueOnce(new Error('Rollback failed'));

    const response = await request(app)
      .patch('/api/rides/12/accept')
      .set('Authorization', `Bearer ${createToken('driver')}`);

    expect(response.status).toBe(500);
    expect(response.body).toEqual({
      success: false,
      message: 'Internal server error'
    });
    expect(release).toHaveBeenCalledTimes(1);
  });

  test('releases the connection when transaction start fails', async () => {
    beginTransaction.mockRejectedValueOnce(new Error('Begin failed'));

    const response = await request(app)
      .patch('/api/rides/12/accept')
      .set('Authorization', `Bearer ${createToken('driver')}`);

    expect(response.status).toBe(500);
    expect(rollback).not.toHaveBeenCalled();
    expect(release).toHaveBeenCalledTimes(1);
  });
});

describe('GET /api/rides/available', () => {
  let execute;

  beforeEach(() => {
    execute = jest.fn();
    getPool.mockReturnValue({ execute });
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  test('returns requested rides for an authenticated driver', async () => {
    const rides = [
      {
        id: 12,
        pickup_location: 'Campus Gate',
        dropoff_location: 'Library',
        estimated_distance_km: 10,
        fare: 175,
        requested_at: '2026-10-25 10:00:00'
      }
    ];
    execute.mockResolvedValueOnce([rides]);

    const response = await request(app)
      .get('/api/rides/available')
      .set('Authorization', `Bearer ${createToken('driver')}`);

    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      success: true,
      data: rides
    });
    expect(execute).toHaveBeenCalledWith(
      'SELECT id, pickup_location, dropoff_location, estimated_distance_km, fare, requested_at FROM rides WHERE status = ? ORDER BY requested_at ASC',
      ['requested']
    );
  });

  test('returns an empty array when no requested rides are available', async () => {
    execute.mockResolvedValueOnce([[]]);

    const response = await request(app)
      .get('/api/rides/available')
      .set('Authorization', `Bearer ${createToken('driver')}`);

    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      success: true,
      data: []
    });
  });

  describe('GET /api/rides/driver', () => {
    let execute;

    beforeEach(() => {
      execute = jest.fn();
      getPool.mockReturnValue({ execute });
    });

    afterEach(() => {
      jest.clearAllMocks();
    });

    test('returns assigned accepted and in-progress rides for the authenticated driver', async () => {
      const rides = [
        {
          id: 12,
          passenger_id: 21,
          driver_id: 7,
          pickup_location: 'Campus Gate',
          dropoff_location: 'Library',
          estimated_distance_km: 10,
          fare: 175,
          status: 'in_progress',
          requested_at: '2026-10-25 10:00:00',
          accepted_at: '2026-10-25 10:05:00',
          completed_at: null,
          cancelled_at: null
        },
        {
          id: 11,
          passenger_id: 22,
          driver_id: 7,
          pickup_location: 'Hostel',
          dropoff_location: 'Campus Gate',
          estimated_distance_km: 5,
          fare: 112.5,
          status: 'accepted',
          requested_at: '2026-10-25 09:00:00',
          accepted_at: '2026-10-25 09:05:00',
          completed_at: null,
          cancelled_at: null
        }
      ];
      execute
        .mockResolvedValueOnce([[{ id: 7 }]])
        .mockResolvedValueOnce([rides]);

      const response = await request(app)
        .get('/api/rides/driver')
        .set('Authorization', `Bearer ${createToken('driver')}`);

      expect(response.status).toBe(200);
      expect(response.body).toEqual({
        success: true,
        data: rides
      });
      expect(execute).toHaveBeenNthCalledWith(
        1,
        'SELECT id FROM drivers WHERE user_id = ? LIMIT 1',
        [42]
      );
      expect(execute).toHaveBeenNthCalledWith(
        2,
        expect.stringContaining('WHERE driver_id = ?'),
        [7]
      );
      expect(execute.mock.calls[1][0]).toContain(
        "status IN ('accepted', 'in_progress', 'completed')"
      );
      expect(execute.mock.calls[1][0]).toContain('ORDER BY updated_at DESC');
    });

    test('returns an empty array when the driver has no assigned rides', async () => {
      execute
        .mockResolvedValueOnce([[{ id: 7 }]])
        .mockResolvedValueOnce([[]]);

      const response = await request(app)
        .get('/api/rides/driver')
        .set('Authorization', `Bearer ${createToken('driver')}`);

      expect(response.status).toBe(200);
      expect(response.body).toEqual({
        success: true,
        data: []
      });
    });

    test('returns 403 when the driver profile is missing', async () => {
      execute.mockResolvedValueOnce([[]]);

      const response = await request(app)
        .get('/api/rides/driver')
        .set('Authorization', `Bearer ${createToken('driver')}`);

      expect(response.status).toBe(403);
      expect(response.body).toEqual({
        success: false,
        message: 'Driver profile is required'
      });
      expect(execute).toHaveBeenCalledTimes(1);
    });

    test('rejects passenger requests without database access', async () => {
      const response = await request(app)
        .get('/api/rides/driver')
        .set('Authorization', `Bearer ${createToken('passenger')}`);

      expect(response.status).toBe(403);
      expect(getPool).not.toHaveBeenCalled();
    });

    test('rejects unauthenticated requests without database access', async () => {
      const response = await request(app).get('/api/rides/driver');

      expect(response.status).toBe(401);
      expect(getPool).not.toHaveBeenCalled();
    });

    test('forwards database errors as internal server errors', async () => {
      execute.mockRejectedValueOnce(new Error('Database unavailable'));

      const response = await request(app)
        .get('/api/rides/driver')
        .set('Authorization', `Bearer ${createToken('driver')}`);

      expect(response.status).toBe(500);
      expect(response.body).toEqual({
        success: false,
        message: 'Internal server error'
      });
    });
  });

  test('rejects a passenger token', async () => {
    const response = await request(app)
      .get('/api/rides/available')
      .set('Authorization', `Bearer ${createToken('passenger')}`);

    expect(response.status).toBe(403);
    expect(execute).not.toHaveBeenCalled();
  });

  test('rejects unauthenticated requests', async () => {
    const response = await request(app).get('/api/rides/available');

    expect(response.status).toBe(401);
    expect(execute).not.toHaveBeenCalled();
  });

  test('forwards database errors to the error handler', async () => {
    execute.mockRejectedValueOnce(new Error('Database unavailable'));

    const response = await request(app)
      .get('/api/rides/available')
      .set('Authorization', `Bearer ${createToken('driver')}`);

    expect(response.status).toBe(500);
    expect(response.body).toEqual({
      success: false,
      message: 'Internal server error'
    });
  });
});

describe('GET /api/rides', () => {
  let execute;

  beforeEach(() => {
    execute = jest.fn();
    getPool.mockReturnValue({ execute });
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  test('returns rides belonging to the authenticated passenger', async () => {
    const rides = [
      {
        id: 12,
        passenger_id: 42,
        driver_id: null,
        pickup_location: 'Campus Gate',
        dropoff_location: 'Library',
        estimated_distance_km: 10,
        fare: 175,
        status: 'requested',
        requested_at: '2026-10-25 10:00:00',
        accepted_at: null,
        completed_at: null,
        cancelled_at: null,
        driver_name: null,
        driver_average_rating: null,
        driver_rating_count: 0,
        passenger_rating: null,
        passenger_feedback: null
      }
    ];
    execute.mockResolvedValueOnce([rides]);

    const response = await request(app)
      .get('/api/rides')
      .set('Authorization', `Bearer ${createToken()}`);

    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      success: true,
      data: rides
    });
    expect(execute).toHaveBeenCalledWith(
      expect.stringContaining('GROUP BY rated_rides.driver_id'),
      ['completed', 42]
    );
    expect(execute.mock.calls[0][0]).toContain(
      'AVG(rating_entries.rating) AS average_rating'
    );
    expect(execute.mock.calls[0][0]).toContain(
      'passenger_rating.feedback AS passenger_feedback'
    );
  });

  test('returns a driver average and count aggregated from multiple ratings', async () => {
    execute.mockResolvedValueOnce([[
      {
        id: 12,
        driver_id: 7,
        driver_name: 'Driver One',
        driver_average_rating: 4.5,
        driver_rating_count: 2,
        passenger_rating: null,
        passenger_feedback: null
      }
    ]]);

    const response = await request(app)
      .get('/api/rides')
      .set('Authorization', `Bearer ${createToken()}`);

    expect(response.status).toBe(200);
    expect(response.body.data[0]).toMatchObject({
      driver_name: 'Driver One',
      driver_average_rating: 4.5,
      driver_rating_count: 2
    });
    expect(execute.mock.calls[0][0]).toContain(
      'COUNT(rating_entries.ride_id) AS rating_count'
    );
  });

  test('returns a null average and zero count for a driver without ratings', async () => {
    execute.mockResolvedValueOnce([[
      {
        id: 12,
        driver_id: 7,
        driver_name: 'Driver One',
        driver_average_rating: null,
        driver_rating_count: 0,
        passenger_rating: null,
        passenger_feedback: null
      }
    ]]);

    const response = await request(app)
      .get('/api/rides')
      .set('Authorization', `Bearer ${createToken()}`);

    expect(response.body.data[0]).toMatchObject({
      driver_name: 'Driver One',
      driver_average_rating: null,
      driver_rating_count: 0
    });
  });

  test('returns the authenticated passenger rating and feedback for the ride', async () => {
    execute.mockResolvedValueOnce([[
      {
        id: 12,
        driver_id: 7,
        driver_name: 'Driver One',
        driver_average_rating: 5,
        driver_rating_count: 1,
        passenger_rating: 5,
        passenger_feedback: 'Very professional driver'
      }
    ]]);

    const response = await request(app)
      .get('/api/rides')
      .set('Authorization', `Bearer ${createToken()}`);

    expect(response.body.data[0]).toMatchObject({
      passenger_rating: 5,
      passenger_feedback: 'Very professional driver'
    });
    expect(execute.mock.calls[0][0]).toContain(
      'LEFT JOIN ride_ratings AS passenger_rating'
    );
  });

  test('returns null passenger rating fields for an unrated completed ride', async () => {
    execute.mockResolvedValueOnce([[
      {
        id: 12,
        status: 'completed',
        driver_id: 7,
        driver_name: 'Driver One',
        driver_average_rating: 4,
        driver_rating_count: 3,
        passenger_rating: null,
        passenger_feedback: null
      }
    ]]);

    const response = await request(app)
      .get('/api/rides')
      .set('Authorization', `Bearer ${createToken()}`);

    expect(response.body.data[0]).toMatchObject({
      status: 'completed',
      passenger_rating: null,
      passenger_feedback: null
    });
  });

  test('returns null driver details and zero ratings for an unassigned ride', async () => {
    execute.mockResolvedValueOnce([[
      {
        id: 12,
        driver_id: null,
        driver_name: null,
        driver_average_rating: null,
        driver_rating_count: 0,
        passenger_rating: null,
        passenger_feedback: null
      }
    ]]);

    const response = await request(app)
      .get('/api/rides')
      .set('Authorization', `Bearer ${createToken()}`);

    expect(response.body.data[0]).toMatchObject({
      driver_id: null,
      driver_name: null,
      driver_average_rating: null,
      driver_rating_count: 0,
      passenger_rating: null,
      passenger_feedback: null
    });
  });

  test('returns multiple rides for the same driver without duplicating them', async () => {
    execute.mockResolvedValueOnce([[
      {
        id: 12,
        driver_id: 7,
        driver_name: 'Driver One',
        driver_average_rating: 4.5,
        driver_rating_count: 2
      },
      {
        id: 11,
        driver_id: 7,
        driver_name: 'Driver One',
        driver_average_rating: 4.5,
        driver_rating_count: 2
      }
    ]]);

    const response = await request(app)
      .get('/api/rides')
      .set('Authorization', `Bearer ${createToken()}`);

    expect(response.body.data).toHaveLength(2);
    expect(response.body.data.map((ride) => ride.id)).toEqual([12, 11]);
    expect(execute.mock.calls[0][0]).toContain(
      'GROUP BY rated_rides.driver_id'
    );
  });

  test('returns an empty array when the passenger has no rides', async () => {
    execute.mockResolvedValueOnce([[]]);

    const response = await request(app)
      .get('/api/rides')
      .set('Authorization', `Bearer ${createToken()}`);

    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      success: true,
      data: []
    });
    expect(execute).toHaveBeenCalledWith(
      expect.any(String),
      ['completed', 42]
    );
  });

  test('uses the authenticated passenger ID as the query parameter', async () => {
    execute.mockResolvedValueOnce([[]]);
    const token = jwt.sign(
      { userId: 73, role: 'passenger' },
      process.env.JWT_SECRET,
      { expiresIn: '1h' }
    );

    await request(app)
      .get('/api/rides')
      .set('Authorization', `Bearer ${token}`);

    expect(execute).toHaveBeenCalledWith(
      expect.any(String),
      ['completed', 73]
    );
  });

  test('forwards database errors to the error handler', async () => {
    execute.mockRejectedValueOnce(new Error('Database unavailable'));

    const response = await request(app)
      .get('/api/rides')
      .set('Authorization', `Bearer ${createToken()}`);

    expect(response.status).toBe(500);
    expect(response.body).toEqual({
      success: false,
      message: 'Internal server error'
    });
  });

  test('rejects a driver token', async () => {
    const response = await request(app)
      .get('/api/rides')
      .set('Authorization', `Bearer ${createToken('driver')}`);

    expect(response.status).toBe(403);
    expect(execute).not.toHaveBeenCalled();
  });

  test('rejects unauthenticated requests', async () => {
    const response = await request(app).get('/api/rides');

    expect(response.status).toBe(401);
    expect(execute).not.toHaveBeenCalled();
  });
});

describe('POST /api/rides', () => {
  let execute;
  const originalFetch = global.fetch;

  const validCoordinates = {
    pickup_latitude: 28.61390009,
    pickup_longitude: 77.20900009,
    destination_latitude: 28.53551609,
    destination_longitude: 77.39102609
  };

  function createBookingPayload(overrides = {}) {
    return {
      pickup_location: 'Campus Gate',
      dropoff_location: 'Library',
      ...validCoordinates,
      ...overrides
    };
  }

  function mockOsrmSuccess(distanceMetres = 10000) {
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: jest.fn().mockResolvedValue({
        code: 'Ok',
        routes: [{ distance: distanceMetres }]
      })
    });
  }

  beforeEach(() => {
    execute = jest.fn();
    getPool.mockReturnValue({ execute });
    global.fetch = jest.fn();
  });

  describe('PATCH /api/rides/:id/cancel', () => {
    let execute;

    beforeEach(() => {
      execute = jest.fn();
      getPool.mockReturnValue({ execute });
    });

    afterEach(() => {
      jest.clearAllMocks();
    });

    test('cancels an owned requested ride and returns its updated data', async () => {
      const cancelledRide = {
        id: 12,
        passenger_id: 42,
        driver_id: null,
        pickup_location: 'Campus Gate',
        dropoff_location: 'Library',
        estimated_distance_km: 10,
        fare: 175,
        status: 'cancelled',
        requested_at: '2026-10-25 10:00:00',
        accepted_at: null,
        completed_at: null,
        cancelled_at: '2026-10-25 10:05:00'
      };
      execute
        .mockResolvedValueOnce([{ affectedRows: 1 }])
        .mockResolvedValueOnce([[cancelledRide]]);

      const response = await request(app)
        .patch('/api/rides/12/cancel')
        .set('Authorization', `Bearer ${createToken()}`);

      expect(response.status).toBe(200);
      expect(response.body).toEqual({
        success: true,
        data: cancelledRide
      });
      expect(execute).toHaveBeenNthCalledWith(
        1,
        expect.stringContaining(
          "SET status = 'cancelled', cancelled_at = CURRENT_TIMESTAMP"
        ),
        [12, 42]
      );
      expect(execute.mock.calls[0][0]).toContain(
        "WHERE id = ? AND passenger_id = ? AND status = 'requested'"
      );
    });

    test.each(['/api/rides/0/cancel', '/api/rides/-1/cancel', '/api/rides/abc/cancel', '/api/rides/1.5/cancel'])(
      'returns 400 for an invalid ride ID: %s',
      async (path) => {
        const response = await request(app)
          .patch(path)
          .set('Authorization', `Bearer ${createToken()}`);

        expect(response.status).toBe(400);
        expect(response.body).toEqual({
          success: false,
          message: 'Ride ID must be a positive integer'
        });
        expect(execute).not.toHaveBeenCalled();
      }
    );

    test('does not disclose another passenger ride', async () => {
      execute
        .mockResolvedValueOnce([{ affectedRows: 0 }])
        .mockResolvedValueOnce([[]]);

      const response = await request(app)
        .patch('/api/rides/12/cancel')
        .set('Authorization', `Bearer ${createToken()}`);

      expect(response.status).toBe(404);
      expect(response.body).toEqual({
        success: false,
        message: 'Ride not found'
      });
      expect(execute).toHaveBeenNthCalledWith(
        2,
        'SELECT status FROM rides WHERE id = ? AND passenger_id = ? LIMIT 1',
        [12, 42]
      );
    });

    test('returns not found for a nonexistent ride', async () => {
      execute
        .mockResolvedValueOnce([{ affectedRows: 0 }])
        .mockResolvedValueOnce([[]]);

      const response = await request(app)
        .patch('/api/rides/999/cancel')
        .set('Authorization', `Bearer ${createToken()}`);

      expect(response.status).toBe(404);
      expect(response.body.message).toBe('Ride not found');
    });

    test.each(['accepted', 'in_progress', 'completed', 'cancelled'])(
      'returns a conflict for a ride with status %s',
      async (status) => {
        execute
          .mockResolvedValueOnce([{ affectedRows: 0 }])
          .mockResolvedValueOnce([[{ status }]]);

        const response = await request(app)
          .patch('/api/rides/12/cancel')
          .set('Authorization', `Bearer ${createToken()}`);

        expect(response.status).toBe(409);
        expect(response.body).toEqual({
          success: false,
          message: 'Only requested rides can be cancelled'
        });
      }
    );

    test('prevents cancellation when the status changes concurrently', async () => {
      execute
        .mockResolvedValueOnce([{ affectedRows: 0 }])
        .mockResolvedValueOnce([[{ status: 'accepted' }]]);

      const response = await request(app)
        .patch('/api/rides/12/cancel')
        .set('Authorization', `Bearer ${createToken()}`);

      expect(response.status).toBe(409);
      expect(execute.mock.calls[0][0]).toContain(
        "AND status = 'requested'"
      );
      expect(execute).toHaveBeenCalledTimes(2);
    });

    test('forwards database errors to the error handler', async () => {
      execute.mockRejectedValueOnce(new Error('Database unavailable'));

      const response = await request(app)
        .patch('/api/rides/12/cancel')
        .set('Authorization', `Bearer ${createToken()}`);

      expect(response.status).toBe(500);
      expect(response.body).toEqual({
        success: false,
        message: 'Internal server error'
      });
    });

    describe('POST /api/rides/:id/rating', () => {
      let connection;
      let execute;
      let getConnection;
      let beginTransaction;
      let commit;
      let rollback;
      let release;

      beforeEach(() => {
        execute = jest.fn();
        beginTransaction = jest.fn().mockResolvedValue();
        commit = jest.fn().mockResolvedValue();
        rollback = jest.fn().mockResolvedValue();
        release = jest.fn();
        connection = {
          beginTransaction,
          commit,
          execute,
          release,
          rollback
        };
        getConnection = jest.fn().mockResolvedValue(connection);
        getPool.mockReturnValue({ getConnection });
      });

      afterEach(() => {
        jest.clearAllMocks();
      });

      function mockRateableRide(ride = {}) {
        execute.mockResolvedValueOnce([[
          {
            id: 12,
            status: 'completed',
            driver_id: 7,
            ...ride
          }
        ]]);
      }

      test('submits a rating and feedback for an owned completed ride', async () => {
        mockRateableRide();
        execute.mockResolvedValueOnce([{ affectedRows: 1 }]);

        const response = await request(app)
          .post('/api/rides/12/rating')
          .set('Authorization', `Bearer ${createToken()}`)
          .send({ rating: 5, feedback: 'Very professional driver' });

        expect(response.status).toBe(201);
        expect(response.body).toEqual({
          success: true,
          message: 'Ride rated successfully',
          data: {
            ride_id: 12,
            rating: 5,
            feedback: 'Very professional driver'
          }
        });
        expect(execute).toHaveBeenNthCalledWith(
          1,
          expect.stringContaining('passenger_id = ?'),
          [12, 42]
        );
        expect(execute).toHaveBeenNthCalledWith(
          2,
          expect.stringContaining('INSERT INTO ride_ratings (ride_id, rating, feedback)'),
          [12, 5, 'Very professional driver']
        );
        expect(beginTransaction).toHaveBeenCalledTimes(1);
        expect(commit).toHaveBeenCalledTimes(1);
        expect(rollback).not.toHaveBeenCalled();
        expect(release).toHaveBeenCalledTimes(1);
      });

      test('allows feedback to be omitted', async () => {
        mockRateableRide();
        execute.mockResolvedValueOnce([{ affectedRows: 1 }]);

        const response = await request(app)
          .post('/api/rides/12/rating')
          .set('Authorization', `Bearer ${createToken()}`)
          .send({ rating: 4 });

        expect(response.status).toBe(201);
        expect(response.body.data.feedback).toBeNull();
        expect(execute).toHaveBeenNthCalledWith(
          2,
          expect.stringContaining('INSERT INTO ride_ratings'),
          [12, 4, null]
        );
      });

      test.each(['0', '-1', 'abc', '1.5', '9007199254740992'])(
        'rejects invalid ride ID %s',
        async (rideId) => {
          const response = await request(app)
            .post(`/api/rides/${rideId}/rating`)
            .set('Authorization', `Bearer ${createToken()}`)
            .send({ rating: 5 });

          expect(response.status).toBe(400);
          expect(getConnection).not.toHaveBeenCalled();
        }
      );

      test.each([
        [0, 'below the allowed range'],
        [6, 'above the allowed range'],
        [2.5, 'a decimal'],
        ['5', 'a numeric string'],
        ['not numeric', 'non-numeric']
      ])('rejects rating %j (%s)', async (rating) => {
        const response = await request(app)
          .post('/api/rides/12/rating')
          .set('Authorization', `Bearer ${createToken()}`)
          .send({ rating });

        expect(response.status).toBe(400);
        expect(getConnection).not.toHaveBeenCalled();
      });

      test.each([42, null, {}, []])(
        'rejects feedback of type %s',
        async (feedback) => {
          const response = await request(app)
            .post('/api/rides/12/rating')
            .set('Authorization', `Bearer ${createToken()}`)
            .send({ rating: 5, feedback });

          expect(response.status).toBe(400);
          expect(getConnection).not.toHaveBeenCalled();
        }
      );

      test('rejects unauthenticated requests', async () => {
        const response = await request(app)
          .post('/api/rides/12/rating')
          .send({ rating: 5 });

        expect(response.status).toBe(401);
        expect(getConnection).not.toHaveBeenCalled();
      });

      test.each(['driver', 'admin'])(
        'rejects a %s account',
        async (role) => {
          const response = await request(app)
            .post('/api/rides/12/rating')
            .set('Authorization', `Bearer ${createToken(role)}`)
            .send({ rating: 5 });

          expect(response.status).toBe(403);
          expect(getConnection).not.toHaveBeenCalled();
        }
      );

      test('returns 404 when a passenger attempts to rate another passenger ride', async () => {
        execute.mockResolvedValueOnce([[]]);
        const otherPassengerToken = jwt.sign(
          { userId: 73, role: 'passenger' },
          process.env.JWT_SECRET,
          { expiresIn: '1h' }
        );

        const response = await request(app)
          .post('/api/rides/12/rating')
          .set('Authorization', `Bearer ${otherPassengerToken}`)
          .send({ rating: 5, passenger_id: 42 });

        expect(response.status).toBe(404);
        expect(execute).toHaveBeenCalledWith(
          expect.stringContaining('passenger_id = ?'),
          [12, 73]
        );
        expect(rollback).toHaveBeenCalledTimes(1);
        expect(execute).toHaveBeenCalledTimes(1);
      });

      test('returns 404 when the ride does not exist', async () => {
        execute.mockResolvedValueOnce([[]]);

        const response = await request(app)
          .post('/api/rides/12/rating')
          .set('Authorization', `Bearer ${createToken()}`)
          .send({ rating: 5 });

        expect(response.status).toBe(404);
        expect(rollback).toHaveBeenCalledTimes(1);
      });

      test('rejects rides that are not completed', async () => {
        mockRateableRide({ status: 'in_progress' });

        const response = await request(app)
          .post('/api/rides/12/rating')
          .set('Authorization', `Bearer ${createToken()}`)
          .send({ rating: 5 });

        expect(response.status).toBe(409);
        expect(execute).toHaveBeenCalledTimes(1);
        expect(rollback).toHaveBeenCalledTimes(1);
      });

      test('rejects completed rides without an assigned driver', async () => {
        mockRateableRide({ driver_id: null });

        const response = await request(app)
          .post('/api/rides/12/rating')
          .set('Authorization', `Bearer ${createToken()}`)
          .send({ rating: 5 });

        expect(response.status).toBe(409);
        expect(execute).toHaveBeenCalledTimes(1);
        expect(rollback).toHaveBeenCalledTimes(1);
      });

      test('returns 409 when the ride already has a rating', async () => {
        mockRateableRide();
        const duplicateError = new Error('Duplicate entry');
        duplicateError.code = 'ER_DUP_ENTRY';
        execute.mockRejectedValueOnce(duplicateError);

        const response = await request(app)
          .post('/api/rides/12/rating')
          .set('Authorization', `Bearer ${createToken()}`)
          .send({ rating: 5 });

        expect(response.status).toBe(409);
        expect(response.body).toEqual({
          success: false,
          message: 'This ride has already been rated'
        });
        expect(rollback).toHaveBeenCalledTimes(1);
        expect(release).toHaveBeenCalledTimes(1);
      });
    });

    test('rejects a driver token', async () => {
      const response = await request(app)
        .patch('/api/rides/12/cancel')
        .set('Authorization', `Bearer ${createToken('driver')}`);

      expect(response.status).toBe(403);
      expect(execute).not.toHaveBeenCalled();
    });

    test('rejects unauthenticated requests', async () => {
      const response = await request(app).patch('/api/rides/12/cancel');

      expect(response.status).toBe(401);
      expect(execute).not.toHaveBeenCalled();
    });
  });

  afterEach(() => {
    global.fetch = originalFetch;
    jest.clearAllMocks();
  });

  test('creates a passenger ride with a server-calculated fare', async () => {
    mockOsrmSuccess(10000);
    execute.mockResolvedValueOnce([{ insertId: 12 }]);

    const response = await request(app)
      .post('/api/rides')
      .set('Authorization', `Bearer ${createToken()}`)
      .send(createBookingPayload({
        pickup_location: '  Campus Gate ',
        dropoff_location: ' Library ',
        estimated_distance_km: 999,
        fare: 1
      }));

    expect(response.status).toBe(201);
    expect(response.body).toEqual({
      success: true,
      data: {
        id: 12,
        passenger_id: 42,
        pickup_location: 'Campus Gate',
        dropoff_location: 'Library',
        pickup_latitude: 28.6139001,
        pickup_longitude: 77.2090001,
        destination_latitude: 28.5355161,
        destination_longitude: 77.3910261,
        estimated_distance_km: 10,
        fare: 175,
        status: 'requested'
      }
    });
    expect(global.fetch).toHaveBeenCalledWith(
      'https://router.project-osrm.org/route/v1/driving/77.2090001,28.6139001;77.3910261,28.5355161?overview=false',
      expect.objectContaining({ signal: expect.any(AbortSignal) })
    );
    expect(execute).toHaveBeenCalledWith(
      expect.stringContaining('INSERT INTO rides'),
      [
        42,
        'Campus Gate',
        'Library',
        28.6139001,
        77.2090001,
        28.5355161,
        77.3910261,
        10,
        175
      ]
    );
    expect(execute.mock.calls[0][0]).toContain(
      "VALUES (?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, 'requested')"
    );
  });

  test('ignores client-supplied ownership, fare, and status fields', async () => {
    mockOsrmSuccess(2000);
    execute.mockResolvedValueOnce([{ insertId: 13 }]);

    const response = await request(app)
      .post('/api/rides')
      .set('Authorization', `Bearer ${createToken()}`)
      .send(createBookingPayload({
        passenger_id: 999,
        driver_id: 888,
        fare: 1,
        status: 'completed',
        estimated_distance_km: 999
      }));

    expect(response.status).toBe(201);
    expect(response.body.data).toMatchObject({
      id: 13,
      passenger_id: 42,
      pickup_latitude: 28.6139001,
      pickup_longitude: 77.2090001,
      destination_latitude: 28.5355161,
      destination_longitude: 77.3910261,
      estimated_distance_km: 2,
      fare: 75,
      status: 'requested'
    });
    expect(execute.mock.calls[0][1]).toEqual([
      42,
      'Campus Gate',
      'Library',
      28.6139001,
      77.2090001,
      28.5355161,
      77.3910261,
      2,
      75
    ]);
  });

  test.each([
    [createBookingPayload({ pickup_location: '' }), 'empty pickup location'],
    [createBookingPayload({ pickup_location: '   ' }), 'whitespace pickup location'],
    [createBookingPayload({ dropoff_location: '' }), 'empty drop-off location'],
    [createBookingPayload({ dropoff_location: '   ' }), 'whitespace drop-off location'],
    [createBookingPayload({ dropoff_location: 'x'.repeat(256) }), 'drop-off location over 255 characters'],
    [createBookingPayload({ pickup_location: 123 }), 'non-string pickup location'],
    [createBookingPayload({ dropoff_location: 123 }), 'non-string drop-off location'],
    [{ dropoff_location: 'Library', ...validCoordinates }, 'missing pickup location'],
    [{ pickup_location: 'Campus Gate', ...validCoordinates }, 'missing drop-off location'],
    [createBookingPayload({ pickup_latitude: undefined }), 'missing pickup latitude'],
    [createBookingPayload({ pickup_latitude: '' }), 'empty pickup latitude'],
    [createBookingPayload({ pickup_latitude: 'far' }), 'non-numeric pickup latitude'],
    [createBookingPayload({ pickup_latitude: null }), 'null pickup latitude'],
    [createBookingPayload({ pickup_latitude: true }), 'boolean pickup latitude'],
    [createBookingPayload({ pickup_latitude: {} }), 'object pickup latitude'],
    [createBookingPayload({ pickup_latitude: 'Infinity' }), 'non-finite pickup latitude'],
    [createBookingPayload({ pickup_latitude: -90.0001 }), 'pickup latitude below range'],
    [createBookingPayload({ pickup_latitude: 90.0001 }), 'pickup latitude above range'],
    [createBookingPayload({ pickup_longitude: undefined }), 'missing pickup longitude'],
    [createBookingPayload({ pickup_longitude: '' }), 'empty pickup longitude'],
    [createBookingPayload({ pickup_longitude: 'far' }), 'non-numeric pickup longitude'],
    [createBookingPayload({ pickup_longitude: null }), 'null pickup longitude'],
    [createBookingPayload({ pickup_longitude: false }), 'boolean pickup longitude'],
    [createBookingPayload({ pickup_longitude: {} }), 'object pickup longitude'],
    [createBookingPayload({ pickup_longitude: 'NaN' }), 'non-finite pickup longitude'],
    [createBookingPayload({ pickup_longitude: -180.0001 }), 'pickup longitude below range'],
    [createBookingPayload({ pickup_longitude: 180.0001 }), 'pickup longitude above range'],
    [createBookingPayload({ destination_latitude: undefined }), 'missing destination latitude'],
    [createBookingPayload({ destination_latitude: '' }), 'empty destination latitude'],
    [createBookingPayload({ destination_latitude: 'far' }), 'non-numeric destination latitude'],
    [createBookingPayload({ destination_latitude: null }), 'null destination latitude'],
    [createBookingPayload({ destination_latitude: true }), 'boolean destination latitude'],
    [createBookingPayload({ destination_latitude: {} }), 'object destination latitude'],
    [createBookingPayload({ destination_latitude: 'Infinity' }), 'non-finite destination latitude'],
    [createBookingPayload({ destination_latitude: -90.0001 }), 'destination latitude below range'],
    [createBookingPayload({ destination_latitude: 90.0001 }), 'destination latitude above range'],
    [createBookingPayload({ destination_longitude: undefined }), 'missing destination longitude'],
    [createBookingPayload({ destination_longitude: '' }), 'empty destination longitude'],
    [createBookingPayload({ destination_longitude: 'far' }), 'non-numeric destination longitude'],
    [createBookingPayload({ destination_longitude: null }), 'null destination longitude'],
    [createBookingPayload({ destination_longitude: false }), 'boolean destination longitude'],
    [createBookingPayload({ destination_longitude: {} }), 'object destination longitude'],
    [createBookingPayload({ destination_longitude: 'NaN' }), 'non-finite destination longitude'],
    [createBookingPayload({ destination_longitude: -180.0001 }), 'destination longitude below range'],
    [createBookingPayload({ destination_longitude: 180.0001 }), 'destination longitude above range']
  ])('rejects invalid booking input: %j', async (booking) => {
    const response = await request(app)
      .post('/api/rides')
      .set('Authorization', `Bearer ${createToken()}`)
      .send(booking);

    expect(response.status).toBe(400);
    expect(response.body.success).toBe(false);
    expect(global.fetch).not.toHaveBeenCalled();
    expect(execute).not.toHaveBeenCalled();
  });

  test('returns 502 for a non-OK OSRM HTTP response', async () => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: false,
      json: jest.fn()
    });

    const response = await request(app)
      .post('/api/rides')
      .set('Authorization', `Bearer ${createToken()}`)
      .send(createBookingPayload());

    expect(response.status).toBe(502);
    expect(response.body).toEqual({
      success: false,
      message: 'Road route service is unavailable'
    });
    expect(execute).not.toHaveBeenCalled();
  });

  test('returns 502 for malformed OSRM JSON', async () => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: jest.fn().mockRejectedValue(new SyntaxError('Invalid JSON'))
    });

    const response = await request(app)
      .post('/api/rides')
      .set('Authorization', `Bearer ${createToken()}`)
      .send(createBookingPayload());

    expect(response.status).toBe(502);
    expect(execute).not.toHaveBeenCalled();
  });

  test.each(['NoRoute', 'NoSegment'])(
    'returns 422 for OSRM %s',
    async (code) => {
      global.fetch = jest.fn().mockResolvedValue({
        ok: true,
        json: jest.fn().mockResolvedValue({ code })
      });

      const response = await request(app)
        .post('/api/rides')
        .set('Authorization', `Bearer ${createToken()}`)
        .send(createBookingPayload());

      expect(response.status).toBe(422);
      expect(response.body).toEqual({
        success: false,
        message: 'No road route could be found'
      });
      expect(execute).not.toHaveBeenCalled();
    }
  );

  test('returns 422 for OSRM Ok with empty routes', async () => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: jest.fn().mockResolvedValue({
        code: 'Ok',
        routes: []
      })
    });

    const response = await request(app)
      .post('/api/rides')
      .set('Authorization', `Bearer ${createToken()}`)
      .send(createBookingPayload());

    expect(response.status).toBe(422);
    expect(execute).not.toHaveBeenCalled();
  });

  test.each([
    [{ code: 'Ok' }, 'missing routes'],
    [{ code: 'Ok', routes: {} }, 'non-array routes']
  ])('returns 502 for %s OSRM response', async (body) => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: jest.fn().mockResolvedValue(body)
    });

    const response = await request(app)
      .post('/api/rides')
      .set('Authorization', `Bearer ${createToken()}`)
      .send(createBookingPayload());

    expect(response.status).toBe(502);
    expect(execute).not.toHaveBeenCalled();
  });

  test.each([
    [{ code: 'Ok', routes: [{}] }, 'missing route distance'],
    [{ code: 'Ok', routes: [{ distance: null }] }, 'null route distance'],
    [{ code: 'Ok', routes: [{ distance: 'far' }] }, 'non-numeric route distance'],
    [{ code: 'Ok', routes: [{ distance: 0 }] }, 'zero route distance'],
    [{ code: 'Ok', routes: [{ distance: -100 }] }, 'negative route distance']
  ])('returns 502 for %s OSRM response', async (body) => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: jest.fn().mockResolvedValue(body)
    });

    const response = await request(app)
      .post('/api/rides')
      .set('Authorization', `Bearer ${createToken()}`)
      .send(createBookingPayload());

    expect(response.status).toBe(502);
    expect(execute).not.toHaveBeenCalled();
  });

  test('returns 422 when OSRM distance exceeds the supported maximum', async () => {
    mockOsrmSuccess(100000000000);

    const response = await request(app)
      .post('/api/rides')
      .set('Authorization', `Bearer ${createToken()}`)
      .send(createBookingPayload());

    expect(response.status).toBe(422);
    expect(execute).not.toHaveBeenCalled();
  });

  test('returns 504 for an aborted OSRM request', async () => {
    const abortError = new Error('The operation was aborted');
    abortError.name = 'AbortError';
    global.fetch = jest.fn().mockRejectedValue(abortError);

    const response = await request(app)
      .post('/api/rides')
      .set('Authorization', `Bearer ${createToken()}`)
      .send(createBookingPayload());

    expect(response.status).toBe(504);
    expect(response.body).toEqual({
      success: false,
      message: 'Road route service timed out'
    });
    expect(execute).not.toHaveBeenCalled();
  });

  test.each(['driver', 'admin'])(
    'allows only passengers: rejects a %s token',
    async (role) => {
      const response = await request(app)
        .post('/api/rides')
        .set('Authorization', `Bearer ${createToken(role)}`)
          .send(createBookingPayload());

      expect(response.status).toBe(403);
      expect(global.fetch).not.toHaveBeenCalled();
      expect(execute).not.toHaveBeenCalled();
    }
  );

  test('forwards unexpected database errors to the error handler', async () => {
    mockOsrmSuccess(10000);
    execute.mockRejectedValueOnce(new Error('Database unavailable'));

    const response = await request(app)
      .post('/api/rides')
      .set('Authorization', `Bearer ${createToken()}`)
      .send(createBookingPayload());

    expect(response.status).toBe(500);
    expect(response.body).toEqual({
      success: false,
      message: 'Internal server error'
    });
  });

  test('rejects unauthenticated requests', async () => {
    const response = await request(app)
      .post('/api/rides')
      .send(createBookingPayload());

    expect(response.status).toBe(401);
    expect(global.fetch).not.toHaveBeenCalled();
    expect(execute).not.toHaveBeenCalled();
  });
});
