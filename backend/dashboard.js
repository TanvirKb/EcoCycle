import { publicUser } from "./features/accounts/auth.js";
import { listPickups } from "./features/pickups/pickups.js";
import { collectorDirectory } from "./features/reviews/reviews.js";
import { listComplaints } from "./features/complaints/complaints.js";
import { report } from "./features/reports/reports.js";
import { timeZone } from "./shared/scheduling.js";

const userProjection = { passwordHash: 0 };

// Calculate missing historical balances in transaction order, then show the newest entry first.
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

// Combine the data each role needs across pickups, complaints, rewards, reviews, and reports.
export async function dashboard(db, user) {
  const admin = user.role === "admin";
  const customer = user.role === "customer";
  const collector = user.role === "collector";
  const now = new Date();
  const categoryFilter = customer ? { active: true } : {};
  const campaignFilter = admin ? {} : { startsAt: { $lte: now }, endsAt: { $gt: now } };
  const customerFilter = { customerId: user._id };
  const [pickups, categories, campaigns, rewards, complaints, users, ledger, collectors, summary, reviewed] = await Promise.all([
    listPickups(db, user),
    db.collection("categories").find(categoryFilter).sort({ name: 1 }).toArray(),
    db.collection("campaigns").find(campaignFilter).sort({ startsAt: -1 }).toArray(),
    db.collection("rewards").find(admin ? {} : { active: true }).sort({ points: 1 }).toArray(),
    admin || customer ? listComplaints(db, user) : [],
    admin ? db.collection("users").find({ role: { $ne: "admin" } }, { projection: userProjection }).sort({ createdAt: -1 }).toArray() : [],
    customer ? pointHistory(db, customerFilter) : [],
    customer ? collectorDirectory(db) : collector ? collectorDirectory(db, user._id) : [],
    customer ? null : report(db, user, new URLSearchParams()),
    customer ? db.collection("reviews").find(customerFilter, { projection: { _id: 1 } }).toArray() : [],
  ]);
  return {
    user: publicUser(user), timeZone, pickups, categories,
    campaigns: customer ? campaigns.filter((campaign) => categories.some(({ _id }) => _id === campaign.categoryId)) : campaigns,
    rewards, complaints, users, ledger,
    collectors: customer ? collectors : [], summary, reviewed: reviewed.map(({ _id }) => _id),
    ...(collector && { collectorProfile: collectors[0] ?? null }),
  };
}
