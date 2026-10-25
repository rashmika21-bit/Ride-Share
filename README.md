# RideShare

RideShare is a simplified Uber-like ride-sharing web application built for a
Node.js backend evaluation. It uses Express, MySQL, JWT authentication, and a
vanilla JavaScript frontend.

## Current implementation status

Phase 1 provides the project setup, environment configuration, Express
bootstrap, MySQL connection pool, health endpoint, and database schema.
Authentication, ride routes, driver workflows, admin routes, frontend pages,
tests, and the Postman collection will be added in later phases.

## Prerequisites

- Node.js 20 or later
- npm
- MySQL 8 or later

## Setup

1. Install dependencies:

   ```bash
   npm install
   ```

2. Copy `.env.example` to `.env`.

3. Update the database and JWT values in `.env`. Do not commit `.env`.

4. Initialize the database using a MySQL client:

   ```bash
   mysql -u your_mysql_user -p < database/schema.sql
   ```

   This command creates the `rideshare` database if it does not already exist.
   It does not drop or reset existing tables.

5. Start the development server:

   ```bash
   npm run dev
   ```

6. Check the health endpoint:

   ```text
   GET http://localhost:3000/api/health
   ```

## Environment variables

| Variable | Purpose |
| --- | --- |
| `PORT` | HTTP port for the API |
| `NODE_ENV` | Runtime environment name |
| `DB_HOST` | MySQL server hostname |
| `DB_PORT` | MySQL server port |
| `DB_NAME` | Database name |
| `DB_USER` | MySQL username |
| `DB_PASSWORD` | MySQL password |
| `DB_CONNECTION_LIMIT` | Maximum pooled database connections |
| `JWT_SECRET` | Secret used for signed authentication tokens |
| `JWT_EXPIRES_IN` | JWT lifetime, for example `1d` |

## Database files

- `database/schema.sql` is the complete initialization script.
- `database/users.sql` contains the users table definition.
- `database/drivers.sql` contains the drivers table definition.
- `database/rides.sql` contains the rides table definition.

The separate table files are provided for study and reference. Use
`database/schema.sql` for a complete initialization.

## Development checks

```bash
npm run lint
npm test
```

The server intentionally checks the database connection during startup. If
MySQL is unavailable or the environment variables are incorrect, startup
fails with a clear configuration or connection error rather than pretending
that the application is ready.
