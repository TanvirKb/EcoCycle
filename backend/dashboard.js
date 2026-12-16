import { publicUser } from "./auth.js";
import { listPickups } from "./pickups.js";
import { collectorDirectory } from "./programs.js";
import { report } from "./reports.js";
import { timeZone } from "./scheduling.js";

const userProjection = { passwordHash: 0 };

async function pointHistory(db, filter) {
  const entries = await db.collection("ledger").find(filter).sort({ createdAt: 1, _id: 1 }).toArray();
  let balance = 0;
  return entries.map((entry) => {
    balance += entry.points;
    return { ...entry, balanceAfter: entry.balanceAfter ?? balance };
  }).reverse();
}

export async function dashboard(db, user) {
  const admin = user.role === "admin";
  const customer = user.role === "customer";
  const collector = user.role === "collector";
  const now = new Date();
  const categoryFilter = customer ? { active: true } : {};
  const campaignFilter = admin ? {} : { startsAt: { $lte: now }, endsAt: { $gt: now } };
  const customerFilter = { customerId: user._id };
  const complaintsFilter = customer ? customerFilter : {};
  const [pickups, categories, campaigns, rewards, complaints, users, ledger, collectors, summary, reviewed] = await Promise.all([
    listPickups(db, user),
    db.collection("categories").find(categoryFilter).sort({ name: 1 }).toArray(),
    db.collection("campaigns").find(campaignFilter).sort({ startsAt: -1 }).toArray(),
    db.collection("rewards").find(admin ? {} : { active: true }).sort({ points: 1 }).toArray(),
    admin || customer ? db.collection("complaints").find(complaintsFilter).sort({ createdAt: -1 }).toArray() : [],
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
