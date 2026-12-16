/* global Buffer */

require('dotenv').config();

const bcrypt = require('bcrypt');

const { closeDatabaseConnection, getPool } = require('../src/config/database');

const bcryptRounds = 12;
const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const adminEnvironmentVariables = ['ADMIN_NAME', 'ADMIN_EMAIL', 'ADMIN_PASSWORD'];

function createInputError(message) {
  const error = new Error(message);
  error.code = 'ADMIN_INPUT_ERROR';
  return error;
}

function readAdminCredentials() {
  const missingVariables = adminEnvironmentVariables.filter((variableName) => {
    const value = process.env[variableName];
    return typeof value !== 'string' || value.trim() === '';
  });

  if (missingVariables.length > 0) {
    throw createInputError(
      `Set the required environment variables: ${missingVariables.join(', ')}.`
    );
  }

  if (process.env.NODE_ENV === 'test') {
    throw createInputError('Admin provisioning is disabled in test mode.');
  }

  const name = process.env.ADMIN_NAME.trim();
  const email = process.env.ADMIN_EMAIL.trim().toLowerCase();
  const password = process.env.ADMIN_PASSWORD;

  if (
    Array.from(name).length > 100 ||
    Array.from(email).length > 255 ||
    !emailPattern.test(email)
  ) {
    throw createInputError('Provide a valid admin name and email within the allowed lengths.');
  }

  const passwordLength = Buffer.byteLength(password, 'utf8');
  if (password.length < 8 || passwordLength > 72) {
    throw createInputError(
      'The admin password must be at least 8 characters and no more than 72 UTF-8 bytes.'
    );
  }

  return { name, email, password };
}

async function createAdmin() {
  try {
    const credentials = readAdminCredentials();
    const pool = getPool();
    const [existingUsers] = await pool.execute(
      'SELECT id FROM users WHERE email = ? LIMIT 1',
      [credentials.email]
    );

    if (existingUsers.length > 0) {
      const error = new Error('An account already uses that email.');
      error.code = 'ADMIN_EMAIL_IN_USE';
      throw error;
    }

    const passwordHash = await bcrypt.hash(credentials.password, bcryptRounds);
    await pool.execute(
      `INSERT INTO users (name, email, password_hash, role)
       VALUES (?, ?, ?, ?)`,
      [credentials.name, credentials.email, passwordHash, 'admin']
    );

    console.log('Admin account created successfully.');
  } catch (error) {
    if (error.code === 'ADMIN_INPUT_ERROR' || error.code === 'ADMIN_EMAIL_IN_USE') {
      console.error(error.message);
    } else if (error.code === 'ER_DUP_ENTRY') {
      console.error('An account already uses that email; no admin account was created.');
    } else {
      console.error('Admin provisioning failed. Check the database configuration and connection.');
      if (error.code) {
        console.error(`Database error code: ${error.code}`);
      }
    }
    process.exitCode = 1;
  } finally {
    delete process.env.ADMIN_NAME;
    delete process.env.ADMIN_EMAIL;
    delete process.env.ADMIN_PASSWORD;

    try {
      await closeDatabaseConnection();
    } catch {
      console.error('The database connection could not be closed cleanly.');
      process.exitCode = 1;
    }
  }
}

createAdmin();
