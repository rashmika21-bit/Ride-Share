/* global afterEach, beforeEach, jest */

const express = require('express');
const request = require('supertest');

const authorize = require('../src/middleware/authorize');

describe('authorize middleware', () => {
  let app;

  beforeEach(() => {
    app = express();
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  test('allows a user with an allowed role', async () => {
    app.get(
      '/protected',
      (request, _response, next) => {
        request.user = { userId: 1, role: 'driver' };
        next();
      },
      authorize('driver', 'admin'),
      (_request, response) => {
        response.status(200).json({ success: true });
      }
    );

    const response = await request(app).get('/protected');

    expect(response.status).toBe(200);
    expect(response.body).toEqual({ success: true });
  });

  test('denies a user with a role that is not allowed', async () => {
    app.get(
      '/protected',
      (request, _response, next) => {
        request.user = { userId: 1, role: 'passenger' };
        next();
      },
      authorize('driver', 'admin'),
      (_request, response) => {
        response.status(200).json({ success: true });
      }
    );

    const response = await request(app).get('/protected');

    expect(response.status).toBe(403);
    expect(response.body).toEqual({
      success: false,
      message: 'You do not have permission to access this resource'
    });
  });

  test('returns 401 when authentication has not populated request.user', async () => {
    app.get('/protected', authorize('passenger'), (_request, response) => {
      response.status(200).json({ success: true });
    });

    const response = await request(app).get('/protected');

    expect(response.status).toBe(401);
    expect(response.body).toEqual({
      success: false,
      message: 'Authentication required'
    });
  });

  test('rejects invalid role configurations', () => {
    const invalidConfigurations = [
      [],
      ['manager'],
      ['driver', 'manager'],
      [42]
    ];

    invalidConfigurations.forEach((roles) => {
      expect(() => authorize(...roles)).toThrow(
        'Authorization middleware requires valid roles'
      );
    });
  });

  test('supports a single passenger role', async () => {
    app.get(
      '/protected',
      (request, _response, next) => {
        request.user = { userId: 2, role: 'passenger' };
        next();
      },
      authorize('passenger'),
      (_request, response) => {
        response.status(200).json({ success: true });
      }
    );

    const response = await request(app).get('/protected');

    expect(response.status).toBe(200);
    expect(response.body).toEqual({ success: true });
  });
});
