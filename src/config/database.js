const mysql = require('mysql2/promise');

const requiredEnvironmentVariables = [
  'DB_HOST',
  'DB_PORT',
  'DB_NAME',
  'DB_USER',
  'DB_PASSWORD'
];

let pool;

function validateDatabaseConfiguration() {
  const missingVariables = requiredEnvironmentVariables.filter(
    (variableName) => process.env[variableName] === undefined
  );

  if (missingVariables.length > 0) {
    throw new Error(
      `Missing database environment variables: ${missingVariables.join(', ')}`
    );
  }
}

function getPool() {
  if (!pool) {
    validateDatabaseConfiguration();

    pool = mysql.createPool({
      host: process.env.DB_HOST,
      port: Number(process.env.DB_PORT),
      database: process.env.DB_NAME,
      user: process.env.DB_USER,
      password: process.env.DB_PASSWORD,
      connectionLimit: Number(process.env.DB_CONNECTION_LIMIT || 10),
      waitForConnections: true,
      queueLimit: 0,
      dateStrings: true
    });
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
  }
}

module.exports = {
  closeDatabaseConnection,
  getPool,
  testDatabaseConnection
};
