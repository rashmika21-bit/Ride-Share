# RideShare

RideShare is an academic ride-sharing web application built with Node.js, Express, MySQL, and a vanilla JavaScript frontend. It allows passengers to book rides using map-based location selection, drivers to manage assigned rides, and administrators to monitor platform activity through an analytics dashboard.

## Key Features

### Passenger

- Register and log in securely.
- Book rides by selecting pickup and destination locations on an interactive map or through address suggestions.
- View estimated routes, verified road distance, and calculated fares.
- View active rides and ride history.
- Track ride status as the driver accepts, starts, and completes a ride.
- Receive in-app notifications when an observed ride status changes.
- Cancel rides that are still in the requested state.
- Rate completed rides and optionally submit feedback about drivers.
- View driver ratings and feedback submitted for their completed rides.
- View and print downloadable ride receipts, including the option to save them as PDF.

### Driver

- Register through the driver registration form with vehicle and license details.
- Log in and access the driver dashboard.
- View available ride requests and accept rides.
- Start accepted rides and mark in-progress rides as completed.
- View accepted, in-progress, and completed rides.
- Receive in-app notifications when new ride requests become available.

### Administrator

- Log in using an administrator account.
- View total passenger, driver, and ride counts.
- Monitor ride counts by status, including active, completed, and cancelled rides.
- View recently requested rides and their details.
- Refresh dashboard analytics.

### Additional Interface Features

- Responsive interface built with Bootstrap.
- Light and dark theme toggle with saved preference across refreshes.
- Persistent login session using browser session storage.
- Interactive map with pickup and destination markers.

## Technology Stack

| Layer | Technologies |
| --- | --- |
| Runtime and API | Node.js, Express |
| Database | MySQL 8+, mysql2 |
| Authentication and security | JWT, bcrypt, Helmet |
| Frontend | HTML, CSS, JavaScript, Bootstrap 5 |
| Maps and routing | Leaflet, OpenStreetMap, Photon, OSRM |
| Testing | Jest, Supertest |
| Code quality | ESLint |
| Version control | Git and GitHub |

## How It Works

1. Express serves the frontend and REST API from the same application.
2. Passengers, drivers, and administrators authenticate through the API.
3. JWT authentication and role-based authorization protect restricted endpoints.
4. A passenger selects pickup and destination locations and submits a ride request.
5. The server independently verifies the road distance using OSRM and calculates the fare.
6. The ride is stored in MySQL with an initial status of `requested`.
7. An available driver accepts the ride, starts it, and marks it as completed.
8. Passengers can track ride progress, review completed rides, and submit ratings and feedback.
9. The administrator can monitor platform activity through the analytics dashboard.

### Ride Lifecycle

`requested → accepted → in_progress → completed`

A passenger can cancel a ride while it is still in the `requested` state.

## Map, Locations, and Fare Calculation

- **Leaflet** renders the interactive map.
- **OpenStreetMap** provides the map tiles.
- **Photon** provides address autocomplete and reverse geocoding.
- **OSRM** calculates driving routes and road distances.
- The browser displays route previews, but the server independently verifies the distance when a ride is booked.
- The server validates submitted coordinates and calculates the fare using the verified road distance.

The current academic demo fare is:

**₹50 base fare + ₹12.50 per verified road-distance kilometre**

The verified distance is rounded to two decimal places before the fare is calculated. This is a fixed demonstration formula, not a configurable production pricing system.

Photon, OSRM, and OpenStreetMap are external public services. Their availability and usage policies should be considered before deploying the application beyond local evaluation.

## Notifications

The application uses polling-based in-app notifications:

- Passenger dashboards periodically check for ride status changes.
- Driver dashboards periodically check for newly available ride requests.
- Notifications appear when the application observes a relevant change.
- Polling is performed approximately every five seconds.

These are application-level notifications, not WebSocket-based real-time push notifications. A short-lived status change may not be observed if it occurs between polling requests.

## Project Architecture

```text
src/
  app.js                 Express middleware, static files, and API mounting
  server.js              Environment loading and database startup check
  config/
    database.js          MySQL connection pool
  middleware/
    ...                  Authentication and role authorization
  routes/
    ...                  Authentication and ride routes
    admin.js             Admin analytics API

public/
  index.html             Application interface and dashboards
  app.js                 Frontend interactions and application logic
  styles.css             Application styling and themes
  leaflet/               Locally served Leaflet assets

database/
  schema.sql             Complete schema for a fresh database
  migrations/
    001_add_ride_coordinates.sql
    002_add_ride_ratings.sql

scripts/
  create-admin.js        Administrator account creation utility

tests/
  *.test.js              API, middleware, analytics, and database tests
```

## Database Setup

Install and start MySQL 8 or later.

Initialize a fresh database from the repository root:

```bash
mysql -u your_mysql_user -p < database/schema.sql
```

The script creates and selects the `rideshare` database and creates the required tables.

The schema includes:
- Users and driver profiles.
- Ride records and ride statuses.
- Pickup and destination coordinates.
- Fare and estimated distance.
- Ride ratings and optional feedback.
- Foreign keys, uniqueness constraints, checks, and indexes.

### Database Migrations

For an existing database created from an older schema, apply the relevant migrations in order.

**Migration 001: Ride Coordinates**

```bash
mysql -u your_mysql_user -p rideshare < database/migrations/001_add_ride_coordinates.sql
```

Adds the coordinate columns required for map-based ride booking.

**Migration 002: Ride Ratings**

```bash
mysql -u your_mysql_user -p rideshare < database/migrations/002_add_ride_ratings.sql
```

Creates the `ride_ratings` table for passenger ratings and feedback.

Do not run migrations against a fresh database that has already been initialized using the current `database/schema.sql`, since the current schema already contains these structures.

Migrations are currently applied manually. There is no automated migration runner.

## Installation and Local Setup

### Requirements

- Node.js 20 or later
- npm
- MySQL 8 or later

### 1. Clone the repository

```bash
git clone <repository-url>
cd "Ride Share"
```

### 2. Install dependencies

```bash
npm install
```

### 3. Configure environment variables

Create a local environment file.

PowerShell:

```powershell
Copy-Item .env.example .env
```

macOS, Linux, or Git Bash:

```bash
cp .env.example .env
```

Update `.env` with your MySQL connection details and a private JWT secret.

Do not commit `.env` or share its contents.

## Environment Variables

The `.env.example` file documents the application's configuration.

| Variable | Purpose |
| --- | --- |
| `PORT` | HTTP port; defaults to `3000` |
| `NODE_ENV` | Runtime environment |
| `DB_HOST` | MySQL host |
| `DB_PORT` | MySQL port |
| `DB_NAME` | Application database |
| `DB_USER` | MySQL username |
| `DB_PASSWORD` | MySQL password |
| `DB_CONNECTION_LIMIT` | Maximum pooled connections |
| `JWT_SECRET` | Secret used to sign and verify JWTs |
| `JWT_EXPIRES_IN` | Token lifetime; defaults to `1d` |

The server checks the database connection before listening and exits with an error if the database configuration is missing or the database cannot be reached.

## Running the Application

Start the development server:

```bash
npm run dev
```

Or start the application normally:

```bash
npm start
```

Open:

`http://localhost:3000`

API health endpoint:

`http://localhost:3000/api/health`

## Administrator Account Setup

The application includes a utility for creating an administrator account.

After configuring the database and environment variables, run:

```bash
npm run create-admin
```

Follow the script's prompts to create the administrator account.

Use the resulting credentials to log in and access the admin analytics dashboard.

## Testing and Code Checks

Run the automated test suite:

```bash
npm test
```

The database-backed integration test uses a separate test database.

Create the test environment file:

```powershell
Copy-Item .env.test.example .env.test
```

Configure `.env.test` with test-only database credentials.

Run the integration tests:

```bash
npm run test:integration
```

The integration test requires `TEST_DB_NAME` to be exactly `rideshare_test`. Initialize that database with table definitions matching `database/schema.sql` before running the test. Since the schema explicitly selects the `rideshare` database, do not import it unchanged when preparing the separate test database.

Never point integration tests at a development or production database.

Run ESLint:

```bash
npm run lint
```

## Current Limitations

- Notifications use periodic polling rather than WebSockets or push notifications.
- The application depends on public Photon, OSRM, and OpenStreetMap services.
- The server validates coordinate ranges but does not independently verify that submitted address text matches the coordinates.
- Database migrations are manual; there is no automated migration runner.
- The fare formula is fixed for the academic demonstration.
- Payment processing, password recovery, and production-grade deployment infrastructure are not implemented.
- Automated browser-based end-to-end tests are not included.
- The configured ESLint command may report existing undefined-global issues in parts of the frontend and backend code.

## Future Enhancements

- WebSocket-based ride updates and notifications.
- Payment gateway integration.
- Password recovery and account management.
- Automated database migration management.
- Browser-based end-to-end testing.
- Accessibility improvements and expanded responsive testing.
- Configurable routing and geocoding providers.
- Production deployment, monitoring, and improved error handling.

## Project Purpose

RideShare demonstrates the development of a full-stack web application with REST APIs, relational database design, authentication, role-based access control, map integration, route verification, ride lifecycle management, and automated backend testing.