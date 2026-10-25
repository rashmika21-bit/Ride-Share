const express = require('express');

const { getPool } = require('../config/database');

const router = express.Router();

router.get('/', async (_request, response, next) => {
  try {
    const pool = getPool();
    const [users] = await pool.execute(
      'SELECT id, name, email, role FROM users ORDER BY id'
    );

    response.status(200).json({
      success: true,
      data: users
    });
  } catch (error) {
    next(error);
  }
});

module.exports = router;