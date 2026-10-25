const request = require('supertest');

const app = require('../src/app');

describe('GET /api/health', () => {
  test('returns an API health response', async () => {
    const response = await request(app).get('/api/health');

    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      success: true,
      message: 'RideShare API is running'
    });
  });
});
