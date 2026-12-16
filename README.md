# EcoCycle

EcoCycle implements the **Smart Waste Pickup and Recycling Management System** in the revised assignment. It uses Next.js, JavaScript, Tailwind CSS, and MongoDB Atlas. Database queries and transactions use the official MongoDB Node.js driver directly.

## Run locally

1. Install Node.js 22 or newer and run `npm ci`.
2. Copy `.env.example` to `.env.local`. Set `MONGODB_URI` to your Atlas **Drivers** connection string, `MONGODB_DB` to your database name, and `ADMIN_EMAIL` and `ADMIN_PASSWORD` to your admin credentials. Give the Atlas database user `readWrite` access to that database, and add the application host to your Atlas IP access list. [MongoDB Atlas connection guide](https://www.mongodb.com/docs/drivers/node/current/get-started/)
3. Run `npm run seed` to create the admin and six starter waste categories. Rerunning the seed preserves existing categories and the existing admin password.
4. Run `npm run dev` and open [http://localhost:3000](http://localhost:3000). Register customer and collector accounts on the sign-in page. Use the seeded admin account to review collector applications.

If the seed reports that the network cannot look up Atlas, go back to **Connect → Drivers** in Atlas and turn off **SRV Connection String**. Copy the standard string that starts with `mongodb://`, replace its database password placeholder, and update `MONGODB_URI` in `.env.local`. Run `npm run seed` again and restart the app. [Atlas connection troubleshooting](https://www.mongodb.com/docs/atlas/troubleshoot-connection/)

`npm run build` creates a production build and `npm start` serves it. For Vercel, import the repository root as a Next.js project and add the environment variables in the project settings. Run the seed once against the Atlas database that the deployment will use.

### Assignment integrations

| Integration | Configuration |
| --- | --- |
| Leaflet | The map uses OpenStreetMap tiles and needs no key. Customers can pin a point, use device location, or enter coordinates. [Leaflet guide](https://leafletjs.com/examples-v1/quick-start/) · [OpenStreetMap tile policy](https://operations.osmfoundation.org/policies/tiles/) |
| OpenRouteService | Set `OPENROUTESERVICE_API_KEY`. Collectors can start from their device location or a typed address. The app displays the route, distance, duration, and turn-by-turn instructions. [OpenRouteService API](https://openrouteservice.org/dev/#/api-docs) |
| SendGrid | Set `SENDGRID_API_KEY` with Mail Send permission and set `SENDGRID_FROM_EMAIL` to your verified sender address. [SendGrid Mail Send API](https://www.twilio.com/docs/sendgrid/api-reference/mail-send/mail-send) |
| Gemini | Set `GEMINI_API_KEY`. The default `GEMINI_MODEL` is `gemini-3.5-flash-lite`. When the customer requests a suggestion, the app sends the photo and the active category names to Gemini. The customer can use the suggestion or choose a category manually. [Gemini image inputs](https://aistudio.google.com/docs/image-understanding) |

Pickup changes queue EcoCycle HTML emails with a plain-text alternative in Atlas. Customers receive confirmation, acceptance, rescheduling, cancellation, and completion emails. Collectors receive assignment emails and schedule updates. Both receive reminders about one hour before an accepted pickup. Rescheduling or cancelling invalidates old reminders.

For optional Gemini identification, upload a JPEG or PNG up to 2 MB and 24 megapixels and select **Suggest waste category**. The authenticated customer endpoint `POST /api/waste-suggestion` accepts `{ image: { type, data } }` with Base64 image data. The server validates the image and sends a resized JPEG without photo metadata to Gemini. It returns `{ suggestion, explanation }` where `suggestion` is an active category with `_id` and `name`, or `null` if Gemini is unsure. Plastic, Paper, Glass, Metal, and Electronic Waste are supported. The customer confirms their choice in the existing pickup form.

Set `SENDGRID_API_KEY` with Mail Send permission and `SENDGRID_FROM_EMAIL` to a verified sender. Set `CRON_SECRET` and schedule `GET /api/cron/emails` every five minutes with `Authorization: Bearer <CRON_SECRET>`. The pickup API attempts delivery in the background after a successful write. The scheduler handles future reminders and retries explicit rate-limit and server errors. A provider timeout or interrupted worker leaves the delivery marked `uncertain` for review, since resending automatically could duplicate a message SendGrid already accepted.

Customers can drop and drag a Leaflet pin, use device location, or enter coordinates manually. They confirm the point and address before reviewing the pickup request. Browser geolocation requires HTTPS or localhost. With `OPENROUTESERVICE_API_KEY` set, the customer-only `POST /api/pickup-address` accepts JSON `{ "lat": 23.8103, "lng": 90.4125 }` and returns `{ "address": "…" }` or `{ "address": null }` when there is no usable result. Manual and saved addresses work without the lookup.

Approved collectors can open **Driving route** from an accepted pickup, including one that is on the way or already collected. They can start from browser geolocation, an address, entered coordinates, or a map pin. Choose **Select on map**, click the map to place the blue starting pin, and select **Get route**. The green marker remains at the pickup point. **Recalculate route** repeats the last request and refreshes geolocation if it was used. The existing `POST /api/pickups/:id/route` accepts JSON with `origin` as an address or a numeric `{ "lat": 23.8103, "lng": 90.4125 }` object. It reads the destination from the pickup and returns `distanceMeters`, `durationSeconds`, `path` in Leaflet latitude–longitude order, and `steps` when supplied by OpenRouteService. Configure the server-side `OPENROUTESERVICE_API_KEY` to enable this endpoint.

## Workflows

| Role | What the dashboard supports |
| --- | --- |
| Customer | Manage contact details and saved addresses, request a pickup with a map point and optional photo, track or change a request, view campaigns, check and redeem points, review a collector after completion, and follow complaint responses. |
| Collector | Set weekly availability, accept or decline assignments after approval, get driving directions, record actual waste quantities by category, update pickup status, and filter private performance reports. |
| Administrator | Approve or reject collector applications, assign pickups, manage categories and point rates, configure campaigns and rewards, respond to complaints, and filter recycling analytics by date range. |

Pickup slots are 30 minutes in `APP_TIME_ZONE` (default `Asia/Dhaka`). Admins assign an approved collector with matching availability. Declining or rescheduling returns the pickup to Pending for reassignment.

Collectors can open **Reports** to see their completed and cancelled jobs, actual collected weight, average customer rating, and pickup records. The From and Through dates include the selected calendar days in the app time zone and filter by scheduled pickup date. The existing `GET /api/report` endpoint accepts optional `from` (inclusive) and `to` (exclusive) ISO dates or timestamps. Collector reports are scoped to the signed-in collector.

Customers can filter **Pickups** by **Completed**, then choose **Review collector** to submit one rating and short comment per pickup. **Collectors** shows service information, the average and count across all reviews, and the ten most recent comments. Collectors can see their own feedback in **Profile**. Signed-in customers submit through `POST /api/reviews`, and both views read feedback through `GET /api/dashboard`.

Admins manage categories in **Waste categories**. The existing dashboard lists every category for admins and only active categories for customers. Admins create categories with `POST /api/categories` and edit them with `PATCH /api/categories/:id`. The edit endpoint also accepts `{ "active": false }` or `{ "active": true }` to change visibility alone. Category names are unique regardless of case, and points per kilogram must be a whole number from 0 to 100,000.

On an assigned pickup marked **On the Way**, the collector selects **Record collection** and enters the actual weight in kilograms for each material, plus optional notes. **Pickups → With collected waste records** lets customers and collectors find saved records, including pickups that earned zero points.

Deactivating a category hides it from new requests. The collector can still identify that material in the collection record. The requested category uses the recyclable flag and rate saved when the pickup was booked. Additional materials and older requests without a saved rule use the category settings at collection. Those materials earn points only when the category is active and recyclable. Non-recyclable materials earn zero points. Completion uses the recorded calculation, and a campaign bonus requires an eligible entry for the requested category. Older recorded collections and completed awards keep their original values and campaign eligibility.

## Project structure

The three parts run as one Next.js app. The browser calls `/api` on the same site, and the backend connects to Atlas.

| Path | Contents |
| --- | --- |
| `frontend/` | Browser screens and styles. `workspace.jsx` switches between dashboards, `auth-screen.jsx` handles sign-in, and `ui.jsx` contains shared controls. |
| `frontend/pickup-request.jsx`, `pickup-photo.jsx` | Customer pickup form and confirmation, photo upload, and AI suggestions. |
| `frontend/pickups.jsx`, `route-planner.jsx`, `map.jsx` | Pickup lists and status actions, collector driving directions, and shared Leaflet maps. |
| `frontend/profile.jsx` | User profiles and collector availability. |
| `frontend/overview.jsx`, `programs.jsx`, `administration.jsx`, `styles.css` | Dashboard and reports, recycling programs, applications and complaints, and shared styles. |
| `backend/` | Server logic. `api.js` routes requests, `auth.js` manages passwords and sessions, `http.js` validates requests, and `scheduling.js` handles time slots. |
| `backend/pickups.js`, `programs.js`, `dashboard.js`, `reports.js` | Pickup status and points, campaigns and rewards, dashboard data, and analytics. |
| `backend/openrouteservice.js`, `gemini.js`, `sendgrid.js` | Routing and reverse geocoding, image validation and waste suggestions, and email delivery. |
| `backend/notifications.js`, `email-templates.js` | Email queue, reminders, and message templates. |
| `database/mongo.js`, `seed.js` | Atlas connection and indexes, plus setup for the admin and starter categories. |
| `app/` | Next.js entry points for the layout, home page, and API. |
| Root configuration | `.env.example` lists settings, `.gitignore` excludes local files, and the package and build configs define dependencies and commands. |

To trace a pickup request, start with `frontend/pickup-request.jsx`, follow the request through `backend/api.js`, and open `backend/pickups.js` to see what gets stored and how its status changes. Run the automated checks with `node --test`.

MongoDB stores users, sessions, pickups and their status history, private pickup images, categories, campaigns, rewards, the points ledger, complaints, reviews, and queued emails. Pickup completion commits its status and point award together. Reward redemption commits its balance deduction and ledger entry together.

## Manual workflow check

1. Register a customer and a collector. Sign in as admin, approve the collector, and create a reward.
2. Sign in as collector and save weekly availability. Sign in as customer and book a pickup at a matching time.
3. Assign the pickup as admin. As collector, accept it, mark it On the Way, record collected quantities, and complete it.
4. As customer, check the tracking history and earned points, leave a review, redeem a reward, and submit a complaint. As admin, respond and check the analytics.
