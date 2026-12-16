# RideShare

RideShare is an academic ride-sharing web application built with Node.js,
Express, MySQL, and a vanilla JavaScript frontend. Passengers can request rides
using map-selected locations, while drivers can review requests and manage
accepted rides through completion.

## Key features

### Passengers

- Register and log in with an email and password.
- Choose pickup and destination locations on a map or from address suggestions.
- Request rides with server-verified road distance and fare.
- View ride history and cancel rides that are still requested.

### Drivers

- Register and log in through the driver registration and authentication APIs.
- View available ride requests and accept one while available.
- Start accepted rides and mark in-progress rides as completed.
- View accepted, in-progress, and completed rides.

Driver registration is available through the API; the current web page only
provides a passenger registration form.

## Technology stack

- **Runtime and API:** Node.js 20+, Express 4
- **Database:** MySQL 8+, `mysql2`
- **Authentication and security:** JWT, bcrypt, Helmet
- **Frontend:** HTML, CSS, vanilla JavaScript, Bootstrap 5
- **Maps and routing:** Leaflet, OpenStreetMap tiles, Photon geocoding, OSRM
- **Testing and code quality:** Jest, Supertest, ESLint

## How it works

1. Express serves the frontend and JSON API from the same application.
2. Passengers and drivers authenticate through the API. Protected endpoints
   check the JWT and the user's role.
3. A passenger selects a pickup and destination and submits a ride request.
4. The server verifies the route distance, calculates the fare, and saves the
   ride in MySQL with status `requested`.
5. A driver accepts the request, starts the ride, and completes it. Passengers
   can review their rides and cancel a request before a driver accepts it.

The API also exposes `GET /api/health`. Ride endpoints are under
`/api/rides`; authentication endpoints are under `/api/auth`.

## Map, locations, and fare

- **Leaflet** renders the interactive map. Map clicks can set pickup and
  destination coordinates; the page also uses OpenStreetMap tiles.
- **Photon** provides address autocomplete and reverse geocoding for map
  selections.
- **OSRM** previews a driving route in the browser. When a ride is submitted,
  the server independently requests the road distance from OSRM; the browser's
  estimated distance is not used as the authoritative value.
- The server validates coordinate ranges and stores the selected coordinates,
  route distance, and fare with the ride.

The current demo fare is **₹50 base fare + ₹12.50 per verified road-distance
kilometre**. The server rounds the verified distance to two decimal places and
calculates the fare from that distance. This is a fixed academic-project
formula, not a configurable or production pricing system.

Photon, OSRM, and OpenStreetMap tiles are external public services. Their
availability and applicable usage policies should be considered before using
the application beyond local evaluation.

## Project architecture

```text
src/
  app.js                 Express middleware, static files, and API mounting
  server.js              Environment loading and database startup check
  config/database.js     MySQL connection pool
  middleware/            JWT authentication and role authorization
  routes/                Authentication, rides, and admin user APIs
public/
  index.html             Passenger and driver dashboard markup
  app.js                 Frontend interactions and map integration
  styles.css             Application styles
  leaflet/               Locally served Leaflet assets
database/
  schema.sql             Complete schema for a fresh rideshare database
  migrations/            SQL migrations for existing databases
tests/
  *.test.js              API, middleware, and MySQL concurrency tests
```

## Database setup

Install and start MySQL 8 or later, then initialize a fresh database from the
repository root:

```bash
mysql -u your_mysql_user -p < database/schema.sql
```

The client prompts for the MySQL password. The script creates and selects the
`rideshare` database and creates the `users`, `drivers`, and `rides` tables.
It uses `CREATE TABLE IF NOT EXISTS`; it does not drop existing tables or
update the structure of tables that already exist.

The schema includes foreign keys, uniqueness constraints, ride status and
fare/distance checks, and indexes for passenger history, driver rides, and
requested rides. The separate `database/users.sql`, `database/drivers.sql`,
and `database/rides.sql` files are reference table definitions; use
`database/schema.sql` for a fresh setup.

For a database created from an older schema that does not yet have ride
coordinates, apply the migration once:

```bash
mysql -u your_mysql_user -p rideshare < database/migrations/001_add_ride_coordinates.sql
```

The migration adds four nullable coordinate columns. Do not run it after
initializing a fresh database from `database/schema.sql`, which already
contains those columns. The migration is not idempotent and there is no
automated migration runner.

## Installation and local setup

Requirements: Node.js 20 or later, npm, and a running MySQL 8 or later server.

Install dependencies:

```bash
npm install
```

Create a local environment file from the supplied example. In PowerShell:

```powershell
Copy-Item .env.example .env
```

On macOS, Linux, or Git Bash:

```bash
cp .env.example .env
```

Edit `.env` with the connection details for the `rideshare` database and a
private JWT secret. Do not commit `.env` or share its contents.

## Environment variables

`.env.example` documents the variables used by the application:

| Variable | Purpose |
| --- | --- |
| `PORT` | HTTP port; defaults to `3000` |
| `NODE_ENV` | Runtime environment |
| `DB_HOST`, `DB_PORT` | MySQL host and port |
| `DB_NAME` | Application database name |
| `DB_USER`, `DB_PASSWORD` | MySQL credentials |
| `DB_CONNECTION_LIMIT` | Maximum pooled connections |
| `JWT_SECRET` | Secret used to sign and verify JWTs |
| `JWT_EXPIRES_IN` | Token lifetime; defaults to `1d` in the login route |

The server checks the database connection before listening. It exits with an
error if the database configuration is missing or the database cannot be
reached.

## Run the application

Start with automatic restart for development:

```bash
npm run dev
```

Or start the server without the development watcher:

```bash
npm start
```

Open `http://localhost:3000` for the web application. Check the API health
endpoint at `http://localhost:3000/api/health`.

## Testing and code checks

Run the unit and API test suite:

```bash
npm test
```

This command excludes the database-backed concurrency test. That test uses
Jest, Supertest, and a real MySQL database configured through `.env.test`:

```powershell
Copy-Item .env.test.example .env.test
npm run test:integration
```

Configure `.env.test` with test-only credentials. The integration test requires
`TEST_DB_NAME` to be exactly `rideshare_test` and creates temporary test
records in that database. Initialize `rideshare_test` with table definitions
matching `database/schema.sql` before running it. Note that `schema.sql`
explicitly selects the `rideshare` database, so do not import it unchanged
when preparing the separate test database. Never point the integration test at
a development or production database.

Run ESLint with:

```bash
npm run lint
```

## Current limitations

- Driver registration is implemented as an API endpoint, but there is no
  driver registration form in the frontend.
- The application depends on public Photon, OSRM, and OpenStreetMap tile
  services; no service fallback or dedicated provider configuration is
  included.
- The coordinate values are range-validated, but the server does not verify
  that the submitted address text matches those coordinates.
- Database migrations are manual; the coordinate migration must only be run
  once against an older schema.
- The current project does not include payment processing, real-time ride
  updates, password reset, or an admin dashboard.
- The included test suite focuses on APIs and backend behavior; no automated
  browser end-to-end tests are included.
- `npm run lint` is configured, but currently reports 11 undefined-global
  errors across the frontend, rides route, and rides tests.

## Future enhancements

- Add a driver registration and onboarding flow to the frontend.
- Add browser-level end-to-end tests and accessibility checks.
- Add managed/versioned database migrations and a dedicated test-schema setup
  script.
- Add configurable routing/geocoding providers and production-grade service
  availability handling.
- Consider real-time ride updates, password recovery, payment integration,
  and an admin interface if they are within the project's scope.
