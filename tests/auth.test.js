/* global afterEach, beforeEach, jest */

process.env.JWT_SECRET = 'test-secret';
process.env.JWT_EXPIRES_IN = '1h';

jest.mock('../src/config/database', () => ({
  getPool: jest.fn()
}));

const request = require('supertest');
const jwt = require('jsonwebtoken');

const app = require('../src/app');
const { getPool } = require('../src/config/database');

describe('POST /api/auth/register', () => {
  let execute;

  beforeEach(() => {
    execute = jest.fn();
    getPool.mockReturnValue({ execute });
  });

  describe('POST /api/auth/login', () => {
    let execute;

    beforeEach(() => {
      execute = jest.fn();
      getPool.mockReturnValue({ execute });
    });

    afterEach(() => {
      jest.clearAllMocks();
    });

    test('returns a JWT and safe user data for valid credentials', async () => {
      const passwordHash = await require('bcrypt').hash('securepass123', 4);
      execute.mockResolvedValueOnce([
        [
          {
            id: 7,
            name: 'Example User',
            email: 'example@example.com',
            role: 'passenger',
            password_hash: passwordHash
          }
        ]
      ]);

      const response = await request(app)
        .post('/api/auth/login')
        .send({
          email: ' EXAMPLE@Example.COM ',
          password: 'securepass123'
        });

      expect(response.status).toBe(200);
      expect(response.body.success).toBe(true);
      expect(response.body.message).toBe('Login successful');
      expect(response.body.user).toEqual({
        id: 7,
        name: 'Example User',
        email: 'example@example.com',
        role: 'passenger'
      });
      expect(response.body.user.password_hash).toBeUndefined();
      expect(jwt.verify(response.body.token, 'test-secret')).toMatchObject({
        userId: 7,
        role: 'passenger'
      });
      expect(execute).toHaveBeenCalledWith(
        expect.stringContaining('SELECT id, name, email, role, password_hash'),
        ['example@example.com']
      );
    });

    test('returns the same unauthorized response for an unknown email', async () => {
      execute.mockResolvedValueOnce([[]]);

      const response = await request(app)
        .post('/api/auth/login')
        .send({
          email: 'unknown@example.com',
          password: 'securepass123'
        });

      expect(response.status).toBe(401);
      expect(response.body).toEqual({
        success: false,
        message: 'Invalid email or password'
      });
    });

    describe('POST /api/auth/register-driver', () => {
      let execute;
      let beginTransaction;
      let commit;
      let rollback;
      let release;

      beforeEach(() => {
        execute = jest.fn();
        beginTransaction = jest.fn();
        commit = jest.fn();
        rollback = jest.fn();
        release = jest.fn();
        getPool.mockReturnValue({
          getConnection: jest.fn().mockResolvedValue({
            beginTransaction,
            commit,
            execute,
            release,
            rollback
          })
        });
      });

      afterEach(() => {
        jest.clearAllMocks();
      });

      const validDriver = {
        name: '  Driver User  ',
        email: ' DRIVER@Example.COM ',
        password: 'securepass123',
        license_number: ' LIC-123 ',
        vehicle_model: 'Sedan',
        vehicle_number: ' VH-456 '
      };

      test('creates a driver user and profile in one transaction', async () => {
        execute
          .mockResolvedValueOnce([{ insertId: 21 }])
          .mockResolvedValueOnce([{ insertId: 8 }]);

        const response = await request(app)
          .post('/api/auth/register-driver')
          .send({ ...validDriver, role: 'admin' });

        expect(response.status).toBe(201);
        expect(response.body).toEqual({
          success: true,
          message: 'Driver registration successful',
          data: {
            user: {
              id: 21,
              name: 'Driver User',
              email: 'driver@example.com',
              role: 'driver'
            },
            driver: {
              id: 8,
              user_id: 21,
              license_number: 'LIC-123',
              vehicle_model: 'Sedan',
              vehicle_number: 'VH-456',
              availability_status: 'available'
            }
          }
        });
        expect(beginTransaction).toHaveBeenCalledTimes(1);
        expect(commit).toHaveBeenCalledTimes(1);
        expect(rollback).not.toHaveBeenCalled();
        expect(release).toHaveBeenCalledTimes(1);
        expect(execute.mock.calls[0][0]).toContain("VALUES (?, ?, ?, 'driver')");
        expect(execute.mock.calls[0][1][2]).not.toBe(validDriver.password);
        expect(
          await require('bcrypt').compare(
            validDriver.password,
            execute.mock.calls[0][1][2]
          )
        ).toBe(true);
        expect(execute.mock.calls[1][1]).toEqual([21, 'LIC-123', 'Sedan', 'VH-456']);
      });

      test.each([
        {},
        { ...validDriver, email: 'invalid-email' },
        { ...validDriver, password: 'short' },
        { ...validDriver, license_number: '   ' }
      ])('rejects invalid driver registration input: %j', async (payload) => {
        const response = await request(app)
          .post('/api/auth/register-driver')
          .send(payload);

        expect(response.status).toBe(400);
        expect(beginTransaction).not.toHaveBeenCalled();
        expect(execute).not.toHaveBeenCalled();
      });

      test.each(['email', 'license number', 'vehicle number'])(
        'returns a conflict for duplicate %s',
        async () => {
        const duplicateError = new Error('Duplicate entry');
        duplicateError.code = 'ER_DUP_ENTRY';
        execute.mockRejectedValueOnce(duplicateError);

        const response = await request(app)
          .post('/api/auth/register-driver')
          .send(validDriver);

        expect(response.status).toBe(409);
        expect(response.body).toEqual({
          success: false,
          message: 'Email, license number, or vehicle number is already registered'
        });
        expect(rollback).toHaveBeenCalledTimes(1);
        expect(release).toHaveBeenCalledTimes(1);
        }
      );

      test('rolls back when driver profile creation fails', async () => {
        const profileError = new Error('Profile insert failed');
        execute
          .mockResolvedValueOnce([{ insertId: 21 }])
          .mockRejectedValueOnce(profileError);

        const response = await request(app)
          .post('/api/auth/register-driver')
          .send(validDriver);

        expect(response.status).toBe(500);
        expect(response.body).toEqual({
          success: false,
          message: 'Internal server error'
        });
        expect(beginTransaction).toHaveBeenCalledTimes(1);
        expect(commit).not.toHaveBeenCalled();
        expect(rollback).toHaveBeenCalledTimes(1);
        expect(release).toHaveBeenCalledTimes(1);
      });

      test('does not expose password hash or database internals', async () => {
        execute
          .mockResolvedValueOnce([{ insertId: 21 }])
          .mockResolvedValueOnce([{ insertId: 8 }]);

        const response = await request(app)
          .post('/api/auth/register-driver')
          .send(validDriver);

        expect(response.body.data.user.password_hash).toBeUndefined();
        expect(JSON.stringify(response.body)).not.toContain('securepass123');
        expect(JSON.stringify(response.body)).not.toContain('INSERT INTO');
        expect(release).toHaveBeenCalledTimes(1);
      });
    });

    test('returns the same unauthorized response for an incorrect password', async () => {
      const passwordHash = await require('bcrypt').hash('differentpass', 4);
      execute.mockResolvedValueOnce([
        [
          {
            id: 7,
            name: 'Example User',
            email: 'example@example.com',
            role: 'passenger',
            password_hash: passwordHash
          }
        ]
      ]);

      const response = await request(app)
        .post('/api/auth/login')
        .send({
          email: 'example@example.com',
          password: 'securepass123'
        });

      expect(response.status).toBe(401);
      expect(response.body).toEqual({
        success: false,
        message: 'Invalid email or password'
      });
    });

    test('rejects missing login fields before querying the database', async () => {
      const response = await request(app)
        .post('/api/auth/login')
        .send({
          email: 'example@example.com'
        });

      expect(response.status).toBe(400);
      expect(response.body).toEqual({
        success: false,
        message: 'Email and password are required'
      });
      expect(getPool).not.toHaveBeenCalled();
    });
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  test('creates a passenger and returns safe user data', async () => {
    execute
      .mockResolvedValueOnce([[]])
      .mockResolvedValueOnce([{ insertId: 7 }]);

    const response = await request(app)
      .post('/api/auth/register')
      .send({
        name: ' Example User ',
        email: ' EXAMPLE@Example.COM ',
        password: 'securepass123',
        role: 'admin'
      });

    expect(response.status).toBe(201);
    expect(response.body).toEqual({
      success: true,
      message: 'Registration successful',
      data: {
        id: 7,
        name: 'Example User',
        email: 'example@example.com',
        role: 'passenger'
      }
    });
    expect(response.body.data.password_hash).toBeUndefined();
    expect(execute).toHaveBeenNthCalledWith(
      1,
      'SELECT id FROM users WHERE email = ? LIMIT 1',
      ['example@example.com']
    );

    const insertCall = execute.mock.calls[1];
    expect(insertCall[0]).toContain("VALUES (?, ?, ?, 'passenger')");
    expect(insertCall[1][0]).toBe('Example User');
    expect(insertCall[1][1]).toBe('example@example.com');
    expect(insertCall[1][2]).not.toBe('securepass123');
    expect(await require('bcrypt').compare('securepass123', insertCall[1][2])).toBe(
      true
    );
  });

  test('rejects invalid input before querying the database', async () => {
    const response = await request(app)
      .post('/api/auth/register')
      .send({
        name: 'Example User',
        email: 'not-an-email',
        password: 'short'
      });

    expect(response.status).toBe(400);
    expect(response.body).toEqual({
      success: false,
      message: 'Please provide a valid email address'
    });
    expect(getPool).not.toHaveBeenCalled();
  });

  test('returns conflict for an existing email', async () => {
    execute.mockResolvedValueOnce([[{ id: 3 }]]);

    const response = await request(app)
      .post('/api/auth/register')
      .send({
        name: 'Example User',
        email: 'example@example.com',
        password: 'securepass123'
      });

    expect(response.status).toBe(409);
    expect(response.body).toEqual({
      success: false,
      message: 'Email is already registered'
    });
    expect(execute).toHaveBeenCalledTimes(1);
  });

  test('handles a duplicate email reported by MySQL', async () => {
    const duplicateError = new Error('Duplicate entry');
    duplicateError.code = 'ER_DUP_ENTRY';
    execute
      .mockResolvedValueOnce([[]])
      .mockRejectedValueOnce(duplicateError);

    const response = await request(app)
      .post('/api/auth/register')
      .send({
        name: 'Example User',
        email: 'example@example.com',
        password: 'securepass123'
      });

    expect(response.status).toBe(409);
    expect(response.body.message).toBe('Email is already registered');
  });
});
