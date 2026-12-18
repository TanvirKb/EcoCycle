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

For optional Gemini identification, upload a JPEG or PNG up to 2 MB and 24 megapixels and select **Suggest waste category**. The authenticated customer endpoint `POST /api/waste-suggestion` accepts `{ image: { type, data } }` with Base64 image data. The server validates the image and sends a resized JPEG without photo metadata to Gemini. It estimates the visible share of Plastic, Paper, Glass, Metal, Electronic Waste, and other or unclear material. The response includes `suggestion`, `explanation`, and `percentages` when available. The largest share is suggested if it belongs to an active supported category and is higher than every other share. Customers can choose manually at any time.

Administrators can upload one or more campaign JPEG or PNG images (up to 2 MB each) in the campaign editor. The reusable image library stores resized photos individually in MongoDB's `campaignImages` collection, so it can support 100 or more images, subject to available database storage. Campaigns keep an optional `imageId` reference. Select a saved photo to reuse it across campaigns. Customers see the selected image on active campaign cards. The admin library uses `GET /api/campaign-images` and `POST /api/campaign-images`; individual photos use `GET /api/campaign-images/:id`.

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

In **Reports**, admins can select a month, a custom date range, or all time. Pickup statistics use the request date. Reward totals and monthly activity use the transaction date. The existing `GET /api/report` accepts an inclusive `from` and exclusive `to` ISO date or timestamp. The dashboard converts calendar selections from `APP_TIME_ZONE` before requesting the report.

Customers can filter **Pickups** by **Completed**, then choose **Review collector** to submit one rating and short comment per pickup. **Collectors** shows service information, the average and count across all reviews, and the ten most recent comments. Collectors can see their own feedback in **Profile**. Signed-in customers submit through `POST /api/reviews`, and both views read feedback through `GET /api/dashboard`.

Admins manage categories in **Waste categories**. The existing dashboard lists every category for admins and only active categories for customers. Admins create categories with `POST /api/categories` and edit them with `PATCH /api/categories/:id`. The edit endpoint also accepts `{ "active": false }` or `{ "active": true }` to change visibility alone. Category names are unique regardless of case, and points per kilogram must be a whole number from 0 to 100,000.

On an assigned pickup marked **On the Way**, the collector selects **Record collection** and enters the actual weight in kilograms for each material, plus optional notes. **Pickups → With collected waste records** lets customers and collectors find saved records, including pickups that earned zero points.

Deactivating a category hides it from new requests. The collector can still identify that material in the collection record. The requested category uses the recyclable flag and rate saved when the pickup was booked. Additional materials and older requests without a saved rule use the category settings at collection. Those materials earn points only when the category is active and recyclable. Non-recyclable materials earn zero points. Completion uses the recorded calculation, and a campaign bonus requires an eligible entry for the requested category. Older recorded collections and completed awards keep their original values and campaign eligibility.

## Project structure

The three parts run as one Next.js app. The browser calls `/api` on the same site, and the backend connects to Atlas.

| Path | Contents |
| --- | --- |
| `frontend/` | The workspace, feature screens and shared UI, map and styling. |
| `backend/` | API dispatch, dashboard data, feature logic, provider integrations and shared server utilities. |
| `database/mongo.js`, `seed.js` | Atlas connection and indexes, plus setup for the admin and starter categories. |
| `app/` | Next.js entry points for the layout, home page, and API. |
| Root configuration | `.env.example` lists settings, `.gitignore` excludes local files, and the package and build configs define dependencies and commands. |

## Member ownership

Search for `Member 1`, `Member 2`, `Member 3`, `Member 4`, or `Shared` in VS Code to find the labeled feature sections in the source code. The module numbers follow the assignment.

| Member | Module 1 | Module 2 | Module 3 |
| --- | --- | --- | --- |
| 1 - Md. Sabbir Hossain | Pickup request management | Pickup location mapping (Leaflet) | Pickup tracking, complaint management |
| 2 - Semanta Ghosh | Collector availability and job acceptance | Collector routing (OpenRouteService) | Collected waste records, collector performance reports |
| 3 - Md. Nahid Hassan Lemon | Recycling points earning | Email notifications (SendGrid) | Review and rating, reward redemption |
| 4 - Tanvir Ahmed Kabbo | Recycling campaigns | Waste image identification (Gemini) | Waste categories and reward rules, administrative analytics |

Registration, login, access control, profiles, dashboard composition, and the MongoDB connection are shared. `backend/api.js` connects the feature-specific functions to the existing API routes.

Photo upload rules are shared in `backend/shared/images.js`. The frontend uses `frontend/shared/ui.jsx` to check and read pickup and campaign photos.

Run the automated checks with `node --test`.

MongoDB stores users, sessions, pickups and their status history, private pickup images, categories, campaigns, campaign images, rewards, the points ledger, complaints, reviews, and queued emails. Pickup completion commits its status and point award together. Reward redemption commits its balance deduction and ledger entry together.

## Manual workflow check

1. Register a customer and a collector. Sign in as admin, approve the collector, and create a reward.
2. Sign in as collector and save weekly availability. Sign in as customer and book a pickup at a matching time.
3. Assign the pickup as admin. As collector, accept it, mark it On the Way, record collected quantities, and complete it.
4. As customer, check the tracking history and earned points, leave a review, redeem a reward, and submit a complaint. As admin, respond and check the analytics.
