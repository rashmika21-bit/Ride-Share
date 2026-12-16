const cors = require('cors');
const express = require('express');
const helmet = require('helmet');
const morgan = require('morgan');
const path = require('path');
const authenticate = require('./middleware/auth');
const authorize = require('./middleware/authorize');
const authRouter = require('./routes/auth');
const adminRouter = require('./routes/admin');
const ridesRouter = require('./routes/rides');
const usersRouter = require('./routes/users');

const app = express();

app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      'connect-src': ["'self'", 'https://photon.komoot.io', 'https://router.project-osrm.org'],
      'img-src': ["'self'", 'data:', 'https://*.tile.openstreetmap.org']
    }
  },
  referrerPolicy: {
    policy: 'strict-origin-when-cross-origin'
  }
}));
app.use(cors());
app.use(express.json({ limit: '10kb' }));
app.use(express.urlencoded({ extended: false }));
app.use(morgan('dev'));
app.use(express.static(path.join(__dirname, '../public')));

app.get('/api/health', (_request, response) => {
  response.status(200).json({
    success: true,
    message: 'RideShare API is running'
  });
});

app.use('/api/auth', authRouter);
app.use('/api/admin', authenticate, authorize('admin'), adminRouter);
app.use('/api/rides', authenticate, ridesRouter);
app.use('/api/users', authenticate, authorize('admin'), usersRouter);

app.use((_request, response) => {
  response.status(404).json({
    success: false,
    message: 'Route not found'
  });
});

app.use((error, _request, response, _next) => {
  console.error(error);
  response.status(500).json({
    success: false,
    message: 'Internal server error'
  });
});

module.exports = app;
