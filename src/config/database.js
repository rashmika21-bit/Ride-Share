const mysql = require('mysql2/promise');

const requiredNormalEnvironmentVariables = [
  'DB_HOST',
  'DB_PORT',
  'DB_NAME',
  'DB_USER',
  'DB_PASSWORD'
];
const requiredTestEnvironmentVariables = [
  'TEST_DB_HOST',
  'TEST_DB_PORT',
  'TEST_DB_NAME',
  'TEST_DB_USER',
  'TEST_DB_PASSWORD'
];

let pool;
let poolMode;

function validateDatabaseConfiguration() {
  const isTestMode = process.env.NODE_ENV === 'test';
  const requiredEnvironmentVariables = isTestMode
    ? requiredTestEnvironmentVariables
    : requiredNormalEnvironmentVariables;

  const missingVariables = requiredEnvironmentVariables.filter(
    (variableName) =>
      process.env[variableName] === undefined ||
      process.env[variableName].trim() === ''
  );

  if (missingVariables.length > 0) {
    throw new Error(
      `Missing ${isTestMode ? 'test' : 'database'} environment variables: ${missingVariables.join(', ')}`
    );
  }

  if (
    isTestMode &&
    process.env.TEST_DB_NAME !== 'rideshare_test'
  ) {
    throw new Error(
      'TEST_DB_NAME must be exactly "rideshare_test"'
    );
  }
}

function getPool() {
  const isTestMode = process.env.NODE_ENV === 'test';

  if (pool && poolMode !== (isTestMode ? 'test' : 'normal')) {
    throw new Error(
      'Database pool mode changed. Close the existing pool before creating a pool for a different mode'
    );
  }

  if (!pool) {
    validateDatabaseConfiguration();
    const host = process.env[isTestMode ? 'TEST_DB_HOST' : 'DB_HOST'];
    const port = process.env[isTestMode ? 'TEST_DB_PORT' : 'DB_PORT'];
    const database = process.env[isTestMode ? 'TEST_DB_NAME' : 'DB_NAME'];
    const user = process.env[isTestMode ? 'TEST_DB_USER' : 'DB_USER'];
    const password = process.env[isTestMode ? 'TEST_DB_PASSWORD' : 'DB_PASSWORD'];
    const connectionLimit = process.env[
      isTestMode ? 'TEST_DB_CONNECTION_LIMIT' : 'DB_CONNECTION_LIMIT'
    ];

    pool = mysql.createPool({
      host,
      port: Number(port),
      database,
      user,
      password,
      connectionLimit: Number(connectionLimit || 10),
      waitForConnections: true,
      queueLimit: 0,
      dateStrings: true,
      ...(process.env.DB_SSL === 'true'
        ? { ssl: { minVersion: 'TLSv1.2' } }
        : {})
    });
    poolMode = isTestMode ? 'test' : 'normal';
  }

  return pool;
}

async function testDatabaseConnection() {
  const connectionPool = getPool();
  const connection = await connectionPool.getConnection();

  try {
    await connection.ping();
  } finally {
    connection.release();
  }
}

async function closeDatabaseConnection() {
  if (pool) {
    await pool.end();
    pool = undefined;
    poolMode = undefined;
  }
}

module.exports = {
  closeDatabaseConnection,
  getPool,
  testDatabaseConnection
};
