# EcoCycle member code map

Paths are relative to the repository root. Use Ctrl+P for files and Ctrl+F for the named components and functions. All endpoints enter through `app/api/[...path]/route.js` and dispatch in `backend/api.js`. `database/mongo.js` provides the shared database connection.

The headings below assign workflows to members. A folder can support several members. For example, Member 1 owns pickup requests and tracking, Member 2 owns recording collected waste, and Member 3 owns awarding points. Those operations share the pickup transaction in `backend/features/pickups/pickups.js`.

## Member 1 — Md. Sabbir Hossain

### Waste Pickup Request Management

- **Frontend.** [`frontend/features/pickups/pickup-request.jsx`](../frontend/features/pickups/pickup-request.jsx) exposes PickupRequest, review, confirm.
- **Backend and search keywords.** [`backend/features/pickups/pickups.js`](../backend/features/pickups/pickups.js) contains pickupSchema, createPickup, listPickups, getPickupImage.
- **API.** `POST /api/pickups`, `GET /api/dashboard`, `GET /api/pickups/:id/image`.
- **Database and workflow.** Reads categories and campaigns, inserts pickups and optional pickupImages, and queues the notification. The form reviews a draft before submitting it. The dashboard refreshes after the write.

### Pickup Location Mapping (Leaflet)

- **Frontend.** [`frontend/shared/map.jsx`](../frontend/shared/map.jsx) exposes LocationPicker, PickupMap, locate.
- **Backend and search keywords.** [`backend/integrations/openrouteservice.js`](../backend/integrations/openrouteservice.js) contains reversePickupAddress.
- **API.** `POST /api/pickup-address`, `POST /api/pickups`.
- **Database and workflow.** The browser confirms coordinates and address. Reverse geocoding calls OpenRouteService. createPickup in backend/features/pickups/pickups.js persists point and address in pickups.

### Pickup Tracking & Status Management

- **Frontend.** [`frontend/features/pickups/pickups.jsx`](../frontend/features/pickups/pickups.jsx) exposes PickupCard, PickupList, Tracking history.
- **Backend and search keywords.** [`backend/features/pickups/pickups.js`](../backend/features/pickups/pickups.js) contains listPickups, visibleTo, actionSchema, planChange, updatePickup.
- **API.** `GET /api/dashboard`, `PATCH /api/pickups/:id`.
- **Database and workflow.** Role-scoped reads supply each user's pickups. Authorized transitions update status and append history within a transaction. refreshTrackedRecords in frontend/workspace.jsx refreshes the tracking view.

### Complaint & Issue Tracking

- **Frontend.** [`frontend/features/complaints/complaints.jsx`](../frontend/features/complaints/complaints.jsx) exposes Complaints, submitComplaint, saveResponse.
- **Backend and search keywords.** [`backend/features/complaints/complaints.js`](../backend/features/complaints/complaints.js) contains complaintSchema, listComplaints, createComplaint, respondToComplaint.
- **API.** `GET /api/dashboard`, `GET /api/complaints`, `POST /api/complaints`, `PATCH /api/complaints/:id`.
- **Database and workflow.** Checks the selected pickup, inserts a complaints document and appends admin replies and status history. Dashboard reads and complaint refresh both use listComplaints.

## Member 2 — Semanta Ghosh

### Collector Availability & Job Acceptance

- **Frontend.** [`frontend/features/collectors/availability.jsx`](../frontend/features/collectors/availability.jsx) exposes Availability, UpcomingJobs (in frontend/features/pickups/pickups.jsx).
- **Backend and search keywords.** [`backend/features/collectors/collectors.js`](../backend/features/collectors/collectors.js) contains availabilitySchema, isAvailable, and verifyCollector.
- **API.** `PATCH /api/availability`, `PATCH /api/collectors/:id`, `PATCH /api/pickups/:id`, `GET /api/dashboard`.
- **Database and workflow.** backend/api.js sets users.availability. verifyCollector manages approval. planChange in backend/features/pickups/pickups.js calls isAvailable before saving the pickup assignment, reservation, and status. Accepted jobs appear in UpcomingJobs.

### Collector Route & Direction System (OpenRouteService)

- **Frontend.** [`frontend/features/collectors/route-planner.jsx`](../frontend/features/collectors/route-planner.jsx) exposes RoutePlanner, Driving route.
- **Backend and search keywords.** [`backend/features/pickups/pickups.js`](../backend/features/pickups/pickups.js) contains routeSchema, getPickupRoute.
- **API.** `POST /api/pickups/:id/route`.
- **Database and workflow.** Reads the assigned pickup's destination and checks status and ownership. computeRoute in backend/integrations/openrouteservice.js calls the provider. The frontend shows path, distance, duration and directions.

### Collected Waste Record Management

- **Frontend.** [`frontend/features/pickups/pickups.jsx`](../frontend/features/pickups/pickups.jsx) exposes CollectionForm, PickupCard, collection.entries.
- **Backend and search keywords.** [`backend/features/pickups/pickups.js`](../backend/features/pickups/pickups.js) contains collectionDetails, actionSchema, updatePickup.
- **API.** `PATCH /api/pickups/:id`, `GET /api/dashboard`.
- **Database and workflow.** Reads categories and records actual weights, rules, points, notes and timestamp inside the original pickup. Completion and reporting read the saved entries.

### Collector Performance Reports

- **Frontend.** [`frontend/features/reports/reports.jsx`](../frontend/features/reports/reports.jsx) exposes Reports, PerformanceRecords.
- **Backend and search keywords.** [`backend/features/reports/reports.js`](../backend/features/reports/reports.js) contains report, collectorId, scheduledAt.
- **API.** `GET /api/dashboard`, `GET /api/report`.
- **Database and workflow.** collectorReport reads the authenticated collector's pickups and joins reviews. The backend supplies both summary data and the records displayed in the table.

## Member 3 — Md. Nahid Hassan Lemon

### Recycling Reward Points Earning

- **Frontend.** [`frontend/features/rewards/rewards.jsx`](../frontend/features/rewards/rewards.jsx) exposes Rewards, Points history, earnedPoints.
- **Backend and search keywords.** [`backend/features/pickups/pickups.js`](../backend/features/pickups/pickups.js) contains pointsForWeight, awardPoints.
- **API.** `PATCH /api/pickups/:id`, `GET /api/dashboard`.
- **Database and workflow.** Calculates points using collection entries and any eligible campaign. Completion inserts an earned ledger entry and increments users.points in the same transaction. backend/dashboard.js supplies pointHistory.

### Email Notifications & Pickup Reminders (SendGrid)

- **Frontend.** [`frontend/features/pickups/pickups.jsx`](../frontend/features/pickups/pickups.jsx) exposes PickupCard, pickup actions.
- **Backend and search keywords.** [`backend/features/notifications/notifications.js`](../backend/features/notifications/notifications.js) contains queuePickupEmails, dispatchEmails, validCronAuthorization.
- **API.** `POST /api/pickups`, `PATCH /api/pickups/:id`, `GET and POST /api/cron/emails`.
- **Database and workflow.** Writes and claims jobs in outbox. backend/features/notifications/email-templates.js renders messages. backend/integrations/sendgrid.js sends them. The pickup calls enqueue messages and the scheduler handles due reminders.

### Review and Rating System

- **Frontend.** [`frontend/features/reviews/directory.jsx`](../frontend/features/reviews/directory.jsx) exposes CollectorFeedback, Directory, Review collector.
- **Backend and search keywords.** [`backend/features/reviews/reviews.js`](../backend/features/reviews/reviews.js) contains reviewSchema, createReview, collectorDirectory.
- **API.** `POST /api/reviews`, `GET /api/dashboard`.
- **Database and workflow.** The completed pickup's form is in frontend/features/pickups/pickups.jsx. The server checks ownership, inserts reviews by pickup ID, and aggregates ratings by collector for the directory and profile.

### Reward Redemption System

- **Frontend.** [`frontend/features/rewards/rewards.jsx`](../frontend/features/rewards/rewards.jsx) exposes Rewards, Confirm redemption, balanceAfter.
- **Backend and search keywords.** [`backend/features/rewards/redemption.js`](../backend/features/rewards/redemption.js) contains redemptionSchema, redeemReward.
- **API.** `POST /api/rewards/:id/redeem`, `GET /api/dashboard`.
- **Database and workflow.** The customer confirms cost and remaining balance. The server reads rewards, checks the confirmation, deducts users.points and inserts a redeemed ledger entry inside one transaction.

## Member 4 — Tanvir Ahmed Kabbo

### Recycling Campaign Management

- **Frontend.** [`frontend/features/catalog/campaigns.jsx`](../frontend/features/catalog/campaigns.jsx) exposes Campaigns, ProgramManager, eligibleCampaigns.
- **Backend and search keywords.** [`backend/features/catalog/programs.js`](../backend/features/catalog/programs.js) contains campaignSchema, saveProgram.
- **API.** `GET /api/dashboard`, `POST /api/campaigns`, `PATCH /api/campaigns/:id`, `POST /api/pickups`.
- **Database and workflow.** The editor in frontend/features/catalog/programs.jsx manages time-limited offers. The server writes campaigns and validates the linked category. createPickup snapshots qualifying campaigns for use at completion.

### Waste Image Identification (Gemini API)

- **Frontend.** [`frontend/features/pickups/pickup-photo.jsx`](../frontend/features/pickups/pickup-photo.jsx) exposes PickupPhoto, usePickupPhoto.
- **Backend and search keywords.** [`backend/integrations/gemini.js`](../backend/integrations/gemini.js) contains validateImage, identifyWaste, readSuggestion.
- **API.** `POST /api/waste-suggestion`, `POST /api/vision`, `POST /api/pickups`.
- **Database and workflow.** The suggestion handler in backend/api.js loads active categories. Gemini suggests an eligible category. The customer chooses the final category and the normal booking flow optionally stores an image in pickupImages.

### Waste Category & Reward Rule Management

- **Frontend.** [`frontend/features/catalog/programs.jsx`](../frontend/features/catalog/programs.jsx) exposes ProgramEditor, ProgramManager, changeCategoryStatus.
- **Backend and search keywords.** [`backend/features/catalog/programs.js`](../backend/features/catalog/programs.js) contains categorySchema, categoryUpdateSchema, saveProgram.
- **API.** `GET /api/dashboard`, `POST /api/categories`, `PATCH /api/categories/:id`.
- **Database and workflow.** Writes categories with normalized names, active flag, recyclability and rate. database/seed.js initializes starter categories. Booking captures the selected rule for the existing pickup.

### Administrative Recycling Analytics

- **Frontend.** [`frontend/features/reports/reports.jsx`](../frontend/features/reports/reports.jsx) exposes Reports, AnalyticsTable, Recycling analytics.
- **Backend and search keywords.** [`backend/features/reports/reports.js`](../backend/features/reports/reports.js) contains report, dateFilter, rewardAnalytics, adminDetails.
- **API.** `GET /api/dashboard`, `GET /api/report`.
- **Database and workflow.** Month and range filters drive pickup, review and ledger aggregations. The backend joins user names where needed and sends totals, participation, ratings and reward trends to the report screens.
