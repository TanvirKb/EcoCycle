import { publicUser } from "./features/accounts/auth.js";
import { listPickups } from "./features/pickups/pickups.js";
import { collectorDirectory } from "./features/reviews/reviews.js";
import { listComplaints } from "./features/complaints/complaints.js";
import { report } from "./features/reports/reports.js";
import { timeZone } from "./shared/scheduling.js";

const userProjection = { passwordHash: 0 };

// Shared - Member 3 points history
// Calculate old balances in order and show the newest transaction first.
async function pointHistory(db, filter) {
  const entries = await db.collection("ledger").find(filter).sort({ createdAt: 1, _id: 1 }).toArray();
  const history = [];
  let balance = 0;
  for (const entry of entries) {
    balance += entry.points;
    history.push({ ...entry, balanceAfter: entry.balanceAfter ?? balance });
  }
  return history.reverse();
}

// Shared - Load dashboard data
// Get the data needed for each user role.
export async function dashboard(db, user) {
  const admin = user.role === "admin";
  const customer = user.role === "customer";
  const collector = user.role === "collector";
  const now = new Date();
  const categoryFilter = {};
  if (customer) categoryFilter.active = true;
  let campaignFilter = {};
  if (!admin) campaignFilter = { startsAt: { $lte: now }, endsAt: { $gt: now } };
  const customerFilter = { customerId: user._id };
  const rewardFilter = {};
  if (!admin) rewardFilter.active = true;

  // Choose the private queries allowed for the current role.
  let complaintsQuery = [];
  let usersQuery = [];
  let ledgerQuery = [];
  let collectorsQuery = [];
  let summaryQuery = null;
  let reviewsQuery = [];

  if (admin || customer) complaintsQuery = listComplaints(db, user);
  if (admin) {
    usersQuery = db.collection("users").find({ role: { $ne: "admin" } }, { projection: userProjection }).sort({ createdAt: -1 }).toArray();
  }
  if (customer) {
    ledgerQuery = pointHistory(db, customerFilter);
    collectorsQuery = collectorDirectory(db);
    reviewsQuery = db.collection("reviews").find(customerFilter, { projection: { _id: 1 } }).toArray();
  }
  if (collector) collectorsQuery = collectorDirectory(db, user._id);
  if (!customer) summaryQuery = report(db, user, new URLSearchParams());
  // Get independent lists together so the dashboard does not wait for each query separately.
  const [pickups, categories, campaigns, rewards, complaints, users, ledger, collectors, summary, reviewed] = await Promise.all([
    listPickups(db, user),
    db.collection("categories").find(categoryFilter).sort({ name: 1 }).toArray(),
    db.collection("campaigns").find(campaignFilter).sort({ startsAt: -1 }).toArray(),
    db.collection("rewards").find(rewardFilter).sort({ points: 1 }).toArray(),
    complaintsQuery, usersQuery, ledgerQuery, collectorsQuery, summaryQuery, reviewsQuery,
  ]);
  let visibleCampaigns = campaigns;
  if (customer) {
    const activeCategoryIds = new Set();
    for (const category of categories) {
      activeCategoryIds.add(category._id);
    }
    visibleCampaigns = [];
    for (const campaign of campaigns) {
      if (activeCategoryIds.has(campaign.categoryId)) visibleCampaigns.push(campaign);
    }
  }
  const reviewedPickupIds = [];
  for (const review of reviewed) {
    reviewedPickupIds.push(review._id);
  }
  const result = {
    user: publicUser(user), timeZone, pickups, categories,
    campaigns: visibleCampaigns,
    rewards, complaints, users, ledger,
    collectors: [], summary, reviewed: reviewedPickupIds,
  };
  if (customer) result.collectors = collectors;
  if (collector) result.collectorProfile = collectors[0] ?? null;
  return result;
}
