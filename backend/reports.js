import { z } from "zod";
import { requireRole, requireCondition } from "./http.js";

const reportDate = z.union([z.iso.date(), z.iso.datetime({ offset: true })]);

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
    const collected = job.status === "collected" || job.status === "completed";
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

export async function report(db, user, parameters) {
  requireRole(user, "admin", "collector");
  const range = dateFilter(parameters);
  if (user.role === "collector") return collectorReport(db, user._id, range);
  const filter = range ? { createdAt: range } : {};
  const summary = db.collection("pickups").aggregate([
    { $match: filter },
    { $facet: {
      counts: [{ $group: { _id: "$status", count: { $sum: 1 } } }],
      waste: [
        { $match: { status: { $in: ["collected", "completed"] } } },
        { $unwind: "$collection.entries" },
        { $group: {
          _id: "$collection.entries.categoryId", name: { $first: "$collection.entries.name" },
          kilograms: { $sum: "$collection.entries.quantity" },
        } },
        { $sort: { kilograms: -1 } },
      ],
      customers: [{ $group: { _id: "$customerId" } }, { $count: "count" }],
      collectors: [
        { $match: { collectorId: { $ne: null } } },
        { $group: {
          _id: "$collectorId", name: { $last: "$collectorName" }, jobs: { $sum: 1 },
          completed: { $sum: { $cond: [{ $eq: ["$status", "completed"] }, 1, 0] } },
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
  const rewards = db.collection("ledger").aggregate([
    { $match: filter },
    { $group: { _id: "$type", points: { $sum: "$points" }, count: { $sum: 1 } } },
  ]).toArray();
  const [{ counts, waste, customers, collectors, ratings }, points] = await Promise.all([summary, rewards]);
  return {
    counts: Object.fromEntries(counts.map(({ _id, count }) => [_id, count])),
    waste, customers: customers[0]?.count || 0,
    collectors, rating: ratings[0] || null, points,
  };
}
