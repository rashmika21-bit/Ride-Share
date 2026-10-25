/* global afterEach, beforeEach, jest */

process.env.JWT_SECRET = 'test-secret';

const express = require('express');
const jwt = require('jsonwebtoken');
const request = require('supertest');

const authenticate = require('../src/middleware/auth');

describe('authenticate middleware', () => {
  let app;

  beforeEach(() => {
    app = express();
    app.get('/protected', authenticate, (request, response) => {
      response.status(200).json({
        success: true,
        user: request.user
      });
    });
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  test.each([
    ['missing header', undefined],
    ['malformed scheme', 'Basic token'],
    ['missing token', 'Bearer'],
    ['multiple token values', 'Bearer token extra']
  ])('returns 401 for a %s', async (_description, authorizationHeader) => {
    const requestBuilder = request(app).get('/protected');

    if (authorizationHeader) {
      requestBuilder.set('Authorization', authorizationHeader);
    }

    const response = await requestBuilder;

    expect(response.status).toBe(401);
    expect(response.body).toEqual({
      success: false,
      message: 'Authentication required'
    });
  });

  test('returns 401 for an invalid token', async () => {
    const response = await request(app)
      .get('/protected')
      .set('Authorization', 'Bearer invalid-token');

    expect(response.status).toBe(401);
    expect(response.body).toEqual({
      success: false,
      message: 'Authentication required'
    });
  });

  test('returns 401 for an expired token', async () => {
    const expiredToken = jwt.sign(
      { userId: 4, role: 'passenger' },
      process.env.JWT_SECRET,
      { expiresIn: -1 }
    );

    const response = await request(app)
      .get('/protected')
      .set('Authorization', `Bearer ${expiredToken}`);

    expect(response.status).toBe(401);
    expect(response.body).toEqual({
      success: false,
      message: 'Authentication required'
    });
  });

  test('attaches a valid token payload to request.user', async () => {
    const token = jwt.sign(
      { userId: 4, role: 'driver' },
      process.env.JWT_SECRET,
      { expiresIn: '1h' }
    );

    const response = await request(app)
      .get('/protected')
      .set('Authorization', `Bearer ${token}`);

    expect(response.status).toBe(200);
    expect(response.body.success).toBe(true);
    expect(response.body.user).toMatchObject({
      userId: 4,
      role: 'driver'
    });
  });
});
