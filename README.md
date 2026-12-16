# API Sentinel

**Live Demo:** https://api-sentinel-4xys.onrender.com

**A MERN-stack API health monitoring and incident tracking application.**

API Sentinel helps developers track the health and performance of HTTP APIs from a single dashboard. Users register, configure endpoints, run on-demand checks, schedule recurring checks and inspect failures and recovery events. The dashboard uses stored monitoring results rather than simulated statistics.

Built for the Frigga Cloud Labs Software Developer Intern assessment.

## Features

- Registration, login, protected routes and logout using password hashing and HttpOnly JWT session cookies.
- User-scoped endpoint creation, editing, deletion and enable/disable controls (up to 25 monitors per account).
- GET and HEAD checks, configurable intervals (1, 5, 10 or 15 minutes) and timeouts (5, 10, 15 or 30 seconds).
- Manual checks and automatic monitoring via a background scheduler; persisted HTTP status, response latency, outcome, timestamp and check source.
- Incident creation on failure, retention of an open incident across repeated failures and resolution after a successful check.
- Dashboard with current endpoint health, 24-hour check success rate, average measured latency, response-time trend, recent checks and incident filtering.
- Automatic dashboard refresh while visible, loading and error states, responsive dark interface.
- URL validation, DNS revalidation, public IPv4 connection pinning, TLS certificate verification, no redirects, request timeouts, response size cap and rate/concurrency limits.

## Screenshots

Real local demonstration results captured on 16 December 2026. Account information has been excluded from the screenshots. The intentionally failing test target and subsequent successful check demonstrate the incident lifecycle.

### Overview and analytics

![Dashboard showing monitor health, response times and recent checks](docs/screenshots/dashboard.png)

### Endpoint management

![Endpoint cards with successful and failed HTTP responses](docs/screenshots/endpoints.png)

### Incident history

![Recent manual and scheduled checks and open and resolved incidents](docs/screenshots/incidents.png)

## Technology stack

| Layer | Technology |
| --- | --- |
| Frontend | React 18, Vite, React Router, CSS and SVG charts |
| Backend | Node.js, Express.js, native HTTP/HTTPS modules |
| Database | MongoDB, Mongoose |
| Authentication and validation | JWT, bcryptjs, HttpOnly cookies, express-validator |
| Security middleware | Helmet, CORS, express-rate-limit |
| Testing | Jest, Supertest |
| Development | npm workspaces, VS Code, Git, GitHub, CodeZero and ChatGPT |

## Architecture

```mermaid
flowchart TD
    U[User browser] --> R[React and Vite frontend]
    R -->|REST API and session cookie| E[Express API]
    E --> A[Authentication and validation]
    A --> C[Endpoint controllers]
    A --> D[Dashboard analytics]
    C --> Q[Shared check coordinator]
    S[Background scheduler] --> Q
    Q --> M[Monitoring service]
    M --> V[URL and DNS safety validation]
    V -->|Pinned public IPv4 - HTTP or HTTPS| T[Authorized public API]
    T --> M
    M --> Q
    Q --> B[(MongoDB)]
    C --> B
    D --> B
    B --> D
    D --> E
```

The frontend communicates with Express using relative API paths; Vite proxies requests to the backend in development. Express authenticates users and enforces endpoint ownership. Manual and scheduled checks share the same coordinator, which prevents overlapping operations in a single process. The scheduler polls every 15 seconds for enabled, due endpoints. After checking, the coordinator records the outcome, updates the endpoint's status and next check time, and opens or resolves incidents. The dashboard aggregates records belonging to the authenticated user.

### Data model

| Collection | Main fields |
| --- | --- |
| User | Email, password hash, session token version |
| Endpoint | Owner, name, URL, method, interval, timeout, active state, current status, next check time |
| CheckResult | Endpoint reference, outcome, HTTP status, latency, error, timestamp, manual/scheduled source |
| Incident | Endpoint and owner references, reason, open/resolved status, start and resolution timestamps |

### Repository structure

```text
api-sentinel/
├── client/
│   ├── src/
│   │   ├── components/
│   │   ├── context/
│   │   ├── pages/
│   │   ├── services/
│   │   └── styles/
│   └── package.json
├── server/
│   ├── src/
│   │   ├── config/
│   │   ├── controllers/
│   │   ├── middleware/
│   │   ├── models/
│   │   ├── routes/
│   │   ├── services/
│   │   ├── utils/
│   │   ├── app.js
│   │   └── index.js
│   ├── tests/
│   ├── .env.example
│   └── package.json
├── docs/screenshots/
├── package.json
└── README.md
```

## Local setup

### Prerequisites

- Node.js and npm (development and the final local run used Node.js v26.15.0; other versions have not been verified).
- A running local MongoDB instance or a compatible MongoDB connection URI.
- Git.

### 1. Clone and install

```bash
git clone https://github.com/Prashant-1106/api-sentinel.git
cd api-sentinel
npm install
```

### 2. Configure environment

```bash
cp server/.env.example server/.env
openssl rand -hex 32
```

Open `server/.env` and replace `JWT_SECRET` with the generated random value. Set the following values, adjusting MongoDB URI as needed:

```dotenv
MONGODB_URI=mongodb://localhost:27017/api_sentinel
JWT_SECRET=replace_with_your_generated_secret
PORT=5001
CLIENT_URL=http://localhost:5173
NODE_ENV=development
```

Never commit `server/.env` or a real JWT secret. Ensure MongoDB is running. The Vite proxy must point to the same backend port (`5001`). Optionally set `MONITOR_SCHEDULER=false` to disable background monitoring.

### 3. Run the application

Terminal 1:

```bash
npm run dev:server
```

Terminal 2:

```bash
npm run dev:client
```

Open **http://localhost:5173** and register an account. The backend health endpoint is `http://localhost:5001/api/health`. Keep the backend running for automatic monitoring. If port 5001 is already in use, stop the old backend before restarting.

### 4. Run tests and production frontend build

Use a local or dedicated test database, never a production database.

```bash
npm --workspace server test
npm --workspace client run build
```

## API reference

All endpoint and dashboard operations require an authenticated session. State-changing requests use the configured allowed origin. The server manages check source and endpoint status rather than accepting these values from clients.

| Method | Route | Purpose |
| --- | --- | --- |
| GET | `/api/health` | Backend health |
| POST | `/api/auth/register` | Register |
| POST | `/api/auth/login` | Login |
| GET | `/api/auth/me` | Current user |
| POST | `/api/auth/logout` | Logout |
| GET | `/api/endpoints` | List own endpoints |
| POST | `/api/endpoints` | Create endpoint |
| GET | `/api/endpoints/:id` | Get endpoint |
| PUT | `/api/endpoints/:id` | Update endpoint |
| PATCH | `/api/endpoints/:id/active` | Enable or disable endpoint |
| DELETE | `/api/endpoints/:id` | Delete endpoint and related history |
| POST | `/api/endpoints/:id/check` | Run a manual check |
| GET | `/api/endpoints/:id/checks` | Recent check history |
| GET | `/api/endpoints/:id/incidents` | Recent endpoint incidents |
| GET | `/api/dashboard` | Owner-scoped analytics |

Example endpoint creation payload:

```json
{
  "name": "Demo API",
  "url": "https://example.com",
  "method": "GET",
  "intervalMinutes": 5,
  "timeoutMs": 10000
}
```

## Testing and verification

Last verified baseline before the public-registration change: **274 passing tests across 7 suites, 0 failures.** This branch adds 14 Turnstile-specific tests; the expected updated total is 288, but the new suite and full suite must be run locally before claiming that result. The Vite production build previously succeeded; build times vary by machine.

| Suite | Tests |
| --- | ---: |
| Authentication | 36 |
| Endpoint management | 61 |
| URL safety | 140 |
| Monitoring service | 9 |
| Check coordinator | 9 |
| Dashboard analytics | 8 |
| **Total** | **263** |

The tests cover authentication, ownership, endpoint validation and CRUD, URL safety, monitoring outcomes, check coordination, incident logic and analytics. Monitoring and analytics unit tests use controlled dependencies; this is not a claim of full end-to-end or production security coverage.

### Manual browser verification

| Scenario | Observed result |
| --- | --- |
| Login and protected dashboard | Authenticated dashboard displayed |
| Create monitor and run manual check | HTTP 200 and response latency displayed |
| Background monitoring | New `scheduled` records appeared without clicking Check Now |
| Failure test URL (`https://httpbin.org/status/503`) | HTTP 503, DOWN status, open incident |
| Simulated recovery (edited test URL to `/status/200`, then checked) | HTTP 200; incident resolved, start and end timestamps recorded |
| Dashboard analytics | Real health counts, success rate, latency trend and history displayed |
| GitHub API returned HTTP 403 | Recorded as failure; not evidence of a GitHub service outage |

The recovery test deliberately changed the test URL to simulate a successful response; it was not a spontaneous recovery of an unchanged production API. Verify disable/enable scheduling, session isolation and refresh behavior again before treating the application as production-ready.

## CodeZero usage and independent verification

CodeZero was used in VS Code with OpenRouter for planning and implementation. The activities below describe work performed during development, not features that were only proposed. Final monitoring, scheduler and dashboard work was completed with ChatGPT-assisted patches and local terminal verification after OpenRouter's free-model limit was reached.

| Activity | CodeZero contribution | Independent verification |
| --- | --- | --- |
| 1. Project planning and initialization | Generated and revised the MERN architecture and phased implementation plan; scaffolded the npm workspaces and application structure. | Started the backend and frontend locally, checked MongoDB connectivity and corrected the port conflict by using port 5001. |
| 2. Authentication | Implemented registration, login, JWT cookies, protected routes and auth tests. | Ran the backend tests and opened the authenticated dashboard in the browser. |
| 3. URL safety and endpoint management | Implemented the endpoint model, URL validation, ownership-scoped CRUD routes and tests. | Ran the 237-test backend suite, reviewed URL-rejection output and built the React frontend. |
| 4. Endpoint management interface | Added the endpoint API client, form, cards, protected page and navigation. | Ran the Vite build and exercised the interface in the browser; later captured actual monitor states. |
| 5. Initial manual monitoring | Began the monitoring service and check/history routes before the request limit interrupted the task. | Inspected the generated files, identified undefined references and timeout issues, applied ChatGPT-assisted corrections, ran the expanded 246-test suite and verified Check Now in the browser. |

AI-generated changes were not accepted solely on the basis of a completion report. Local tests, builds, source inspection and browser demonstrations were used to verify behavior. The final scheduler and dashboard were verified separately through the 255-test and 263-test runs.

## Design decisions and limitations

- A 2xx HTTP response is classified as UP; other responses, timeouts and transport errors are DOWN. This measures the monitor's perspective, not necessarily a provider-wide outage.
- The dashboard's success rate is successful recorded checks divided by all recorded checks in the last 24 hours. It is not a time-weighted uptime SLA. Latency excludes results without a measured response time.
- The scheduler and shared locks are in-process and designed for one backend instance. They are not distributed or durable job locks. Monitoring pauses when the backend is stopped; check timing can drift with polling and load.
- Only public IPv4 outbound connections are currently supported. No redirects, authenticated API targets or custom request bodies are supported. Response bodies are limited to 1 MiB. Monitor only endpoints you are authorized to check.
- The existing port blocklist, DNS checks and rate/concurrency limits reduce SSRF and abuse risk but are not a complete production security boundary. A publicly hosted service needs a stricter outbound allowlist, network-level egress controls, abuse controls, secret management and security testing.
- Database writes for checks, endpoint state and incidents are not a single transaction. Multi-instance scheduling, automatic retention policies, notifications and CI/browser automation are future improvements.
- Endpoint deletion removes its check and incident history. Dashboard views use bounded recent-result lists; data are stored in MongoDB.
- Local development has been demonstrated. A public deployment and comprehensive browser/end-to-end security audit have not been verified.

## Author

Prashant Hiremath — [GitHub profile](https://github.com/Prashant-1106)


## Hosted assessment demo

The hosted deployment serves the React build and Express API from one HTTPS origin. Public registration is protected by Cloudflare Turnstile: the browser uses the public site key, while the backend validates each one-time token with Cloudflare Siteverify and checks the expected hostname and the \`register\` action. Production registration fails closed if the Turnstile secret or expected hostname is missing.

The production monitor limit is five endpoints per account. Only these exact HTTPS targets are permitted (including at outbound check time):

- \`https://example.com/\`
- \`https://jsonplaceholder.typicode.com/posts/1\`
- \`https://httpbin.org/status/200\`
- \`https://httpbin.org/status/503\`

Registration is rate-limited to 10 attempts per IP per 15 minutes. There is currently no email-verification flow; Turnstile reduces automated signups but is not a substitute for email ownership verification. This remains an assessment demo, not a production availability service. Render Free may sleep after inactivity; scheduled checks run only while the backend is active.

Render Web Service configuration (repository root):

- Build: \`npm ci --include=dev && npm run build --workspace client\`
- Start: \`npm run start --workspace server\`
- Health check path: \`/api/health\`
- Environment: \`NODE_ENV=production\`, \`MONGODB_URI\`, a fresh \`JWT_SECRET\`, \`CLIENT_URL\`, \`TURNSTILE_SECRET_KEY\`, \`TURNSTILE_EXPECTED_HOSTNAME=api-sentinel-4xys.onrender.com\`, and \`VITE_TURNSTILE_SITE_KEY\` (the Vite key must be available at build time). Set all secrets privately in Render; never commit them. Render supplies \`PORT\`.

Create a Turnstile widget restricted to the hostname \`api-sentinel-4xys.onrender.com\), use Managed mode, and set the widget action to \`register\`. Store the site key as \`VITE_TURNSTILE_SITE_KEY\` and the secret key as \`TURNSTILE_SECRET_KEY\`. Add only the hosting service's outbound IP ranges to the Atlas network access list.
