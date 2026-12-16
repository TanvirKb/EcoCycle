import { z } from "zod";
import { requireRole, requireCondition } from "./http.js";
import { timeZone } from "./scheduling.js";

const reportDate = z.union([z.iso.date(), z.iso.datetime({ offset: true })]);
const collectedStatuses = ["collected", "completed"];

function dateFilter(parameters, admin) {
  const range = {};
  for (const [field, operator] of [["from", "$gte"], ["to", "$lt"]]) {
    const value = parameters.get(field);
    if (!value) continue;
    const date = new Date(value);
    requireCondition(Number.isFinite(date.getTime()) && (!admin || reportDate.safeParse(value).success), 400, "Enter a valid date range.");
    range[operator] = date;
  }
  requireCondition(!range.$gte || !range.$lt || range.$gte < range.$lt, 400, "End must be after the start.");
  return range.$gte || range.$lt ? range : null;
}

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

export async function report(db, user, parameters) {
  requireRole(user, "admin", "collector");
  const isCollector = user.role === "collector";
  const range = dateFilter(parameters, !isCollector);
  const filter = isCollector ? { collectorId: user._id } : {};
  if (range) filter[isCollector ? "scheduledAt" : "createdAt"] = range;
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
      ...(!isCollector && { customerActivity: [
        { $group: {
          _id: "$customerId", name: { $last: "$customerName" }, requests: { $sum: 1 },
          kilograms: { $sum: { $cond: [{ $in: ["$status", collectedStatuses] }, { $sum: "$collection.entries.quantity" }, 0] } },
        } },
      ] }),
      collectors: [
        { $match: { collectorId: { $ne: null } } },
        ...(!isCollector ? [
          { $lookup: {
            from: "reviews", localField: "_id", foreignField: "_id", as: "review",
            pipeline: [{ $project: { _id: 0, rating: 1 } }],
          } },
        ] : []),
        { $group: {
          _id: "$collectorId", name: { $last: "$collectorName" }, jobs: { $sum: 1 },
          completed: { $sum: { $cond: [{ $eq: ["$status", "completed"] }, 1, 0] } },
          ...(!isCollector && {
            cancelled: { $sum: { $cond: [{ $eq: ["$status", "cancelled"] }, 1, 0] } },
            averageRating: { $avg: { $cond: [{ $eq: ["$status", "completed"] }, { $first: "$review.rating" }, null] } },
          }),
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
  const [pickupSummary, rewards] = await Promise.all([summary, isCollector ? null : rewardAnalytics(db, range)]);
  const { counts, waste, customers, collectors, ratings } = pickupSummary;
  return {
    counts: Object.fromEntries(counts.map(({ _id, count }) => [_id, count])),
    waste, customers: customers[0]?.count || 0,
    collectors, rating: ratings[0] || null, points: [],
    ...(!isCollector && adminDetails(pickupSummary, rewards ?? undefined)),
  };
}
