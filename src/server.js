require('dotenv').config();

const app = require('./app');
const { testDatabaseConnection } = require('./config/database');

const port = Number(process.env.PORT || 3000);

async function startServer() {
  try {
    await testDatabaseConnection();
    app.listen(port, () => {
      console.log(`RideShare API listening on port ${port}`);
    });
  } catch (error) {
    console.error('Unable to start RideShare API:', error.message);
    process.exitCode = 1;
  }
}

startServer();
