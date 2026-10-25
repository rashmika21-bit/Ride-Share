/* global afterEach, beforeEach, jest */

process.env.JWT_SECRET = 'test-secret';
process.env.JWT_EXPIRES_IN = '1h';

jest.mock('../src/config/database', () => ({
  getPool: jest.fn()
}));

const bcrypt = require('bcrypt');
const jwt = require('jsonwebtoken');
const request = require('supertest');

const app = require('../src/app');
const { getPool } = require('../src/config/database');

function createToken(role) {
  return jwt.sign({ userId: 1, role }, process.env.JWT_SECRET, {
    expiresIn: '1h'
  });
}

describe('Protected users route', () => {
  let execute;

  beforeEach(() => {
    execute = jest.fn();
    getPool.mockReturnValue({ execute });
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  test('returns 401 without a token', async () => {
    const response = await request(app).get('/api/users');

    expect(response.status).toBe(401);
    expect(response.body).toEqual({
      success: false,
      message: 'Authentication required'
    });
    expect(execute).not.toHaveBeenCalled();
  });

  test('returns 401 with an invalid token', async () => {
    const response = await request(app)
      .get('/api/users')
      .set('Authorization', 'Bearer invalid-token');

    expect(response.status).toBe(401);
    expect(response.body).toEqual({
      success: false,
      message: 'Authentication required'
    });
    expect(execute).not.toHaveBeenCalled();
  });

  test.each(['passenger', 'driver'])(
    'returns 403 for a valid %s token',
    async (role) => {
      const response = await request(app)
        .get('/api/users')
        .set('Authorization', `Bearer ${createToken(role)}`);

      expect(response.status).toBe(403);
      expect(response.body).toEqual({
        success: false,
        message: 'You do not have permission to access this resource'
      });
      expect(execute).not.toHaveBeenCalled();
    }
  );

  test('reaches the users route with a valid admin token', async () => {
    execute.mockResolvedValueOnce([
      [
        {
          id: 1,
          name: 'Example User',
          email: 'example@example.com',
          role: 'passenger'
        }
      ]
    ]);

    const response = await request(app)
      .get('/api/users')
      .set('Authorization', `Bearer ${createToken('admin')}`);

    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      success: true,
      data: [
        {
          id: 1,
          name: 'Example User',
          email: 'example@example.com',
          role: 'passenger'
        }
      ]
    });
    expect(execute).toHaveBeenCalledWith(
      'SELECT id, name, email, role FROM users ORDER BY id'
    );
  });
});

describe('Public routes remain accessible', () => {
  let execute;

  beforeEach(() => {
    execute = jest.fn();
    getPool.mockReturnValue({ execute });
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  test('keeps the health endpoint public', async () => {
    const response = await request(app).get('/api/health');

    expect(response.status).toBe(200);
    expect(response.body.success).toBe(true);
  });

  test('keeps registration public', async () => {
    execute
      .mockResolvedValueOnce([[]])
      .mockResolvedValueOnce([{ insertId: 9 }]);

    const response = await request(app)
      .post('/api/auth/register')
      .send({
        name: 'Public Passenger',
        email: 'public@example.com',
        password: 'securepass123'
      });

    expect(response.status).toBe(201);
    expect(response.body.data.role).toBe('passenger');
  });

  test('keeps login public', async () => {
    const passwordHash = await bcrypt.hash('securepass123', 4);
    execute.mockResolvedValueOnce([
      [
        {
          id: 9,
          name: 'Public Passenger',
          email: 'public@example.com',
          role: 'passenger',
          password_hash: passwordHash
        }
      ]
    ]);

    const response = await request(app)
      .post('/api/auth/login')
      .send({
        email: 'public@example.com',
        password: 'securepass123'
      });

    expect(response.status).toBe(200);
    expect(response.body.success).toBe(true);
    expect(response.body.token).toEqual(expect.any(String));
  });
});
