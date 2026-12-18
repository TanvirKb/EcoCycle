import { z } from "zod";
import { requireRole, requireCondition } from "../../shared/http.js";
import { timeZone } from "../../shared/scheduling.js";

const reportDate = z.union([z.iso.date(), z.iso.datetime({ offset: true })]);
const collectedStatuses = ["collected", "completed"];

// Shared by Members 2 and 4 - Report date filter
function dateFilter(parameters) {
  const range = {};
  for (const [field, operator] of [["from", "$gte"], ["to", "$lt"]]) {
    const value = parameters.get(field);
    if (!value) continue;
    const date = new Date(value);
    requireCondition(reportDate.safeParse(value).success && Number.isFinite(date.getTime()), 400, "Enter a valid date range.");
    range[operator] = date;
  }
  requireCondition(!range.$gte || !range.$lt || range.$gte < range.$lt, 400, "End must be after the start.");
  return range.$gte || range.$lt ? range : null;
}

// Member 4 (Module 3) - Admin recycling reports
// Group points earned and redeemed by month using the app time zone.
function rewardAnalytics(db, range) {
  return db.collection("ledger").aggregate([
    { $match: { ...(range && { createdAt: range }), type: { $in: ["earned", "redeemed"] } } },
    { $facet: {
      periods: [
        { $group: {
          _id: { month: { $dateToString: { format: "%Y-%m", date: "$createdAt", timezone: timeZone } }, type: "$type" },
          points: { $sum: "$points" }, count: { $sum: 1 },
        } },
        { $sort: { "_id.month": 1 } },
      ],
      earned: [
        { $match: { type: "earned" } },
        { $group: { _id: "$customerId", points: { $sum: "$points" } } },
        { $lookup: {
          from: "users", localField: "_id", foreignField: "_id", as: "customer",
          pipeline: [{ $project: { name: 1 } }],
        } },
        { $project: { points: 1, name: { $first: "$customer.name" } } },
      ],
    } },
  ]).next();
}

// Member 4 (Module 3) - Admin recycling reports
function adminDetails({ customerActivity = [] }, { periods = [], earned = [] } = {}) {
  const byCustomer = new Map(customerActivity.map((customer) => [customer._id, { ...customer, points: 0 }]));
  for (const { _id, points, name } of earned) {
    const customer = byCustomer.get(_id) ?? { _id, name, requests: 0, kilograms: 0 };
    byCustomer.set(_id, { ...customer, points });
  }
  const totals = new Map();
  const months = new Map();
  for (const { _id: { month, type }, points, count } of periods) {
    const total = totals.get(type) ?? { _id: type, points: 0, count: 0 };
    total.points += points;
    total.count += count;
    totals.set(type, total);
    const period = months.get(month) ?? { month };
    period[type] = { points, count };
    months.set(month, period);
  }
  return {
    customerActivity: [...byCustomer.values()].sort((left, right) => right.requests - left.requests || (left.name ?? "").localeCompare(right.name ?? "")),
    points: [...totals.values()],
    rewardTrend: [...months.values()],
  };
}

// Member 2 (Module 3) - Collector performance report
// Use the collector's assigned pickups for the totals and table.
async function collectorReport(db, collectorId, range) {
  const jobs = await db.collection("pickups").aggregate([
    { $match: { collectorId, ...(range && { scheduledAt: range }) } },
    { $sort: { scheduledAt: -1, _id: -1 } },
    { $lookup: {
      from: "reviews", localField: "_id", foreignField: "_id", as: "review",
      pipeline: [{ $match: { collectorId } }, { $project: { _id: 0, rating: 1 } }],
    } },
    { $project: {
      scheduledAt: 1, collectorName: 1, customerId: 1, customerName: 1, categoryName: 1, status: 1,
      entries: "$collection.entries", rating: { $first: "$review.rating" },
    } },
  ]).toArray();

  const counts = {};
  const wasteByCategory = new Map();
  const customers = new Set();
  let ratingSum = 0;
  let ratingCount = 0;
  const records = jobs.map((job) => {
    counts[job.status] = (counts[job.status] ?? 0) + 1;
    customers.add(job.customerId);
    const collected = collectedStatuses.includes(job.status);
    const entries = job.entries ?? [];
    let kilograms = null;
    for (const entry of entries) {
      kilograms = (kilograms ?? 0) + entry.quantity;
      if (!collected) continue;
      const category = wasteByCategory.get(entry.categoryId) ?? { _id: entry.categoryId, name: entry.name, kilograms: 0 };
      category.kilograms += entry.quantity;
      wasteByCategory.set(entry.categoryId, category);
    }
    const rating = job.status === "completed" ? (job.rating ?? null) : null;
    if (rating !== null) {
      ratingSum += rating;
      ratingCount++;
    }
    return {
      _id: job._id, scheduledAt: job.scheduledAt, customerName: job.customerName, status: job.status, rating, kilograms,
      categories: entries.length ? entries.map(({ name }) => name) : [job.categoryName],
    };
  });

  return {
    counts, records,
    waste: [...wasteByCategory.values()].sort((left, right) => right.kilograms - left.kilograms),
    rating: ratingCount ? { _id: null, average: ratingSum / ratingCount, count: ratingCount } : null,
    customers: customers.size, points: [],
    collectors: jobs.length ? [{ _id: collectorId, name: jobs[0].collectorName, jobs: jobs.length, completed: counts.completed ?? 0 }] : [],
  };
}

// Shared - Choose the report by user role
export async function report(db, user, parameters) {
  requireRole(user, "admin", "collector");
  const range = dateFilter(parameters);
  if (user.role === "collector") return collectorReport(db, user._id, range);
  // Admin reports use the request date. Collector reports use the pickup date.
  const filter = range ? { createdAt: range } : {};
  const summary = db.collection("pickups").aggregate([
    { $match: filter },
    { $facet: {
      counts: [{ $group: { _id: "$status", count: { $sum: 1 } } }],
      waste: [
        { $match: { status: { $in: collectedStatuses } } },
        { $unwind: "$collection.entries" },
        { $group: {
          _id: "$collection.entries.categoryId", name: { $first: "$collection.entries.name" },
          kilograms: { $sum: "$collection.entries.quantity" },
        } },
        { $sort: { kilograms: -1 } },
      ],
      customers: [{ $group: { _id: "$customerId" } }, { $count: "count" }],
      customerActivity: [
        { $group: {
          _id: "$customerId", name: { $last: "$customerName" }, requests: { $sum: 1 },
          kilograms: { $sum: { $cond: [{ $in: ["$status", collectedStatuses] }, { $sum: "$collection.entries.quantity" }, 0] } },
        } },
      ],
      collectors: [
        { $match: { collectorId: { $ne: null } } },
        { $lookup: {
          from: "reviews", localField: "_id", foreignField: "_id", as: "review",
          pipeline: [{ $project: { _id: 0, rating: 1 } }],
        } },
        { $group: {
          _id: "$collectorId", name: { $last: "$collectorName" }, jobs: { $sum: 1 },
          completed: { $sum: { $cond: [{ $eq: ["$status", "completed"] }, 1, 0] } },
          cancelled: { $sum: { $cond: [{ $eq: ["$status", "cancelled"] }, 1, 0] } },
          averageRating: { $avg: { $cond: [{ $eq: ["$status", "completed"] }, { $first: "$review.rating" }, null] } },
        } },
        { $sort: { completed: -1, name: 1 } },
      ],
      ratings: [
        { $match: { status: "completed" } },
        { $lookup: { from: "reviews", localField: "_id", foreignField: "_id", as: "review" } },
        { $unwind: "$review" },
        { $group: { _id: null, average: { $avg: "$review.rating" }, count: { $sum: 1 } } },
      ],
    } },
  ]).next();
  const [pickupSummary, rewards] = await Promise.all([summary, rewardAnalytics(db, range)]);
  const { counts, waste, customers, collectors, ratings } = pickupSummary;
  return {
    counts: Object.fromEntries(counts.map(({ _id, count }) => [_id, count])),
    waste, customers: customers[0]?.count || 0,
    collectors, rating: ratings[0] || null,
    ...adminDetails(pickupSummary, rewards ?? undefined),
  };
}
