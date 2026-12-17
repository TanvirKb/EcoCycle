# EcoCycle project structure

EcoCycle uses the Next.js App Router, JavaScript, React, Tailwind CSS and the MongoDB Node.js driver. See the [member code map](MEMBER_CODE_MAP.md) for feature ownership and file-level navigation.

```text
app/                       Next.js layout, page and catch-all API route
frontend/
  workspace.jsx            Session, navigation and dashboard refresh
  features/                Accounts, catalog, collectors, complaints, dashboard,
                           pickups, reports, reviews and rewards
  shared/                  UI, map, metrics and global stylesheet
backend/
  api.js                   HTTP dispatch and shared request handling
  dashboard.js             Role-specific dashboard data
  features/                Accounts, catalog, collectors, complaints,
                           notifications, pickups, reports, reviews and rewards
  integrations/            OpenRouteService, Gemini and SendGrid adapters
  shared/                  Scheduling and HTTP validation
database/                  MongoDB connection, indexes and seed command
docs/                      Architecture and member code map
test/                      Node.js test fixtures
```

## Entry points and shared files

To follow a browser request, start at `app/page.jsx` and open `frontend/workspace.jsx` for the dashboard. API requests enter through `app/api/[...path]/route.js` and are dispatched by `backend/api.js`. The feature functions live under `backend/features/`, and `database/mongo.js` opens the database connection.

Use the comments in `frontend/workspace.jsx`, `backend/api.js`, and `backend/dashboard.js` to trace the code shared by several features. The [member code map](MEMBER_CODE_MAP.md) gives the feature-specific paths and search terms.

| Path | Responsibility |
| --- | --- |
| `app/page.jsx` and `app/layout.jsx` | Load the workspace and common styles. |
| `app/api/[...path]/route.js` | Next.js entry point for GET, POST and PATCH. |
| `frontend/workspace.jsx` | Role screens, API mutation refresh and polling. |
| `frontend/shared/ui.jsx` | Common controls, API requests and date formatting. |
| `frontend/shared/map.jsx` | Shared Leaflet maps for booking and route planning. |
| `frontend/shared/metric.jsx` and `styles.css` | Common metric component, number formatting and styling. |
| `backend/api.js` and `backend/dashboard.js` | Route dispatch and dashboard composition. |
| `backend/features/collectors/collectors.js` | Collector approval and availability rules used when assigning pickups. |
| `backend/features/pickups/pickups.js` | Transactional pickup workflow shared by request, tracking, collection and reward earning. |
| `backend/features/reports/reports.js` | Role-scoped collector and admin aggregations. |
| `backend/features/catalog/programs.js` | Shared catalog persistence and category, campaign and reward validation. |
| `backend/integrations/index.js` | Provider exports for Gemini, SendGrid and OpenRouteService. |
| `database/mongo.js` and `database/seed.js` | Connection, index setup, starter categories and admin seed. |

## Feature names and shared code

The frontend and backend use the same folder names for `accounts`, `catalog`, `collectors`, `complaints`, `pickups`, `reports`, `reviews`, and `rewards`. The dashboard screen reads data composed by `backend/dashboard.js`. Email notifications run on the backend and are triggered by pickup actions.

Use the shared folders for helpers that multiple features call. For example, shared scheduling provides the time zone and pickup slot validation. The collector feature owns weekly availability rules, which the pickup feature calls at assignment time. The API and database seed both use the MongoDB connection in `database/mongo.js`.

## API inventory

All paths are under `/api`.

| Method | Paths |
| --- | --- |
| GET | `/session`, `/dashboard`, `/complaints`, `/report`, `/pickups/:id/image` |
| POST | `/register`, `/login`, `/logout`, `/pickup-address`, `/pickups`, `/pickups/:id/route`, `/complaints`, `/reviews`, `/waste-suggestion`, `/vision`, `/categories`, `/campaigns`, `/rewards`, `/rewards/:id/redeem` |
| PATCH | `/profile`, `/availability`, `/pickups/:id`, `/collectors/:id`, `/complaints/:id`, `/categories/:id`, `/campaigns/:id`, `/rewards/:id` |
| GET and POST | `/cron/emails` |

## MongoDB and configuration

MongoDB stores accounts and sessions in `users` and `sessions`, pickup requests and collection history in `pickups`, optional photos in `pickupImages`, catalog entries in `categories`, `campaigns` and `rewards`, and point transactions in `ledger`. `reviews`, `complaints` and `outbox` hold feedback, complaint history and email jobs.

Provider and database credentials are kept in server environment variables. See `.env.example` for setting names and the [project README](../README.md) for setup. Use `npm run build` to verify production compilation and `node --test --test-isolation=none` for the automated suite.
