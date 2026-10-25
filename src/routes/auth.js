const bcrypt = require('bcrypt');
const express = require('express');
const jwt = require('jsonwebtoken');

const { getPool } = require('../config/database');

const router = express.Router();
const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const invalidCredentialsResponse = {
  success: false,
  message: 'Invalid email or password'
};

router.post('/register', async (request, response, next) => {
  try {
    const { name, email, password } = request.body;

    if (
      typeof name !== 'string' ||
      typeof email !== 'string' ||
      typeof password !== 'string'
    ) {
      return response.status(400).json({
        success: false,
        message: 'Name, email and password are required'
      });
    }

    const normalizedName = name.trim();
    const normalizedEmail = email.trim().toLowerCase();

    if (!normalizedName || !normalizedEmail) {
      return response.status(400).json({
        success: false,
        message: 'Name and email cannot be empty'
      });
    }

    if (!emailPattern.test(normalizedEmail)) {
      return response.status(400).json({
        success: false,
        message: 'Please provide a valid email address'
      });
    }

    if (password.length < 8) {
      return response.status(400).json({
        success: false,
        message: 'Password must be at least 8 characters long'
      });
    }

    const pool = getPool();
    const [existingUsers] = await pool.execute(
      'SELECT id FROM users WHERE email = ? LIMIT 1',
      [normalizedEmail]
    );

    if (existingUsers.length > 0) {
      return response.status(409).json({
        success: false,
        message: 'Email is already registered'
      });
    }

    const passwordHash = await bcrypt.hash(password, 12);
    const [result] = await pool.execute(
      `INSERT INTO users (name, email, password_hash, role)
       VALUES (?, ?, ?, 'passenger')`,
      [normalizedName, normalizedEmail, passwordHash]
    );

    return response.status(201).json({
      success: true,
      message: 'Registration successful',
      data: {
        id: result.insertId,
        name: normalizedName,
        email: normalizedEmail,
        role: 'passenger'
      }
    });
  } catch (error) {
    if (error.code === 'ER_DUP_ENTRY') {
      return response.status(409).json({
        success: false,
        message: 'Email is already registered'
      });
    }

    return next(error);
  }
});

router.post('/register-driver', async (request, response, next) => {
  let transactionStarted = false;
  let connection;

  try {
    const {
      name,
      email,
      password,
      license_number: licenseNumber,
      vehicle_model: vehicleModel,
      vehicle_number: vehicleNumber
    } = request.body;

    if (
      typeof name !== 'string' ||
      typeof email !== 'string' ||
      typeof password !== 'string' ||
      typeof licenseNumber !== 'string' ||
      typeof vehicleModel !== 'string' ||
      typeof vehicleNumber !== 'string'
    ) {
      return response.status(400).json({
        success: false,
        message: 'All driver registration fields are required'
      });
    }

    const normalizedName = name.trim();
    const normalizedEmail = email.trim().toLowerCase();
    const normalizedLicenseNumber = licenseNumber.trim();
    const normalizedVehicleModel = vehicleModel.trim();
    const normalizedVehicleNumber = vehicleNumber.trim();

    if (
      !normalizedName ||
      !normalizedEmail ||
      !normalizedLicenseNumber ||
      !normalizedVehicleModel ||
      !normalizedVehicleNumber
    ) {
      return response.status(400).json({
        success: false,
        message: 'All driver registration fields are required'
      });
    }

    if (!emailPattern.test(normalizedEmail)) {
      return response.status(400).json({
        success: false,
        message: 'Please provide a valid email address'
      });
    }

    if (password.length < 8) {
      return response.status(400).json({
        success: false,
        message: 'Password must be at least 8 characters long'
      });
    }

    if (
      normalizedLicenseNumber.length > 50 ||
      normalizedVehicleModel.length > 100 ||
      normalizedVehicleNumber.length > 30
    ) {
      return response.status(400).json({
        success: false,
        message: 'Driver or vehicle details exceed the allowed length'
      });
    }

    const passwordHash = await bcrypt.hash(password, 12);
    const pool = getPool();
    connection = await pool.getConnection();
    await connection.beginTransaction();
    transactionStarted = true;

    const [userResult] = await connection.execute(
      `INSERT INTO users (name, email, password_hash, role)
       VALUES (?, ?, ?, 'driver')`,
      [normalizedName, normalizedEmail, passwordHash]
    );

    const [driverResult] = await connection.execute(
      `INSERT INTO drivers (
         user_id,
         license_number,
         vehicle_model,
         vehicle_number
       )
       VALUES (?, ?, ?, ?)`,
      [
        userResult.insertId,
        normalizedLicenseNumber,
        normalizedVehicleModel,
        normalizedVehicleNumber
      ]
    );

    await connection.commit();
    transactionStarted = false;

    return response.status(201).json({
      success: true,
      message: 'Driver registration successful',
      data: {
        user: {
          id: userResult.insertId,
          name: normalizedName,
          email: normalizedEmail,
          role: 'driver'
        },
        driver: {
          id: driverResult.insertId,
          user_id: userResult.insertId,
          license_number: normalizedLicenseNumber,
          vehicle_model: normalizedVehicleModel,
          vehicle_number: normalizedVehicleNumber,
          availability_status: 'available'
        }
      }
    });
  } catch (error) {
    if (transactionStarted && connection) {
      try {
        await connection.rollback();
      } catch {
        // Preserve the original error response and avoid exposing database details.
      }
    }

    if (error.code === 'ER_DUP_ENTRY') {
      return response.status(409).json({
        success: false,
        message: 'Email, license number, or vehicle number is already registered'
      });
    }

    return next(error);
  } finally {
    if (connection) {
      connection.release();
    }
  }
});

router.post('/login', async (request, response, next) => {
  try {
    const { email, password } = request.body;

    if (
      typeof email !== 'string' ||
      typeof password !== 'string' ||
      !email.trim() ||
      !password.trim()
    ) {
      return response.status(400).json({
        success: false,
        message: 'Email and password are required'
      });
    }

    const normalizedEmail = email.trim().toLowerCase();
    const pool = getPool();
    const [users] = await pool.execute(
      `SELECT id, name, email, role, password_hash
       FROM users
       WHERE email = ?
       LIMIT 1`,
      [normalizedEmail]
    );

    if (users.length === 0) {
      return response.status(401).json(invalidCredentialsResponse);
    }

    const user = users[0];
    const passwordMatches = await bcrypt.compare(password, user.password_hash);

    if (!passwordMatches) {
      return response.status(401).json(invalidCredentialsResponse);
    }

    const token = jwt.sign(
      {
        userId: user.id,
        role: user.role
      },
      process.env.JWT_SECRET,
      {
        expiresIn: process.env.JWT_EXPIRES_IN || '1d'
      }
    );

    return response.status(200).json({
      success: true,
      message: 'Login successful',
      token,
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        role: user.role
      }
    });
  } catch (error) {
    return next(error);
  }
});

module.exports = router;
