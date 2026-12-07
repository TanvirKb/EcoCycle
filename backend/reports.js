import { requireRole, requireCondition } from "./http.js";

function dateFilter(parameters) {
  const range = {};
  for (const [field, operator] of [["from", "$gte"], ["to", "$lt"]]) {
    const value = parameters.get(field);
    if (!value) continue;
    const date = new Date(value);
    requireCondition(Number.isFinite(date.getTime()), 400, "Enter a valid date range.");
    range[operator] = date;
  }
  requireCondition(!range.$gte || !range.$lt || range.$gte < range.$lt, 400, "End must be after the start.");
  return range.$gte || range.$lt ? range : null;
}

export async function report(db, user, parameters) {
  requireRole(user, "admin", "collector");
  const range = dateFilter(parameters);
  const isCollector = user.role === "collector";
  const filter = isCollector ? { collectorId: user._id } : {};
  if (range) filter[isCollector ? "scheduledAt" : "createdAt"] = range;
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
  const rewards = user.role === "admin" ? db.collection("ledger").aggregate([
    { $match: range ? { createdAt: range } : {} },
    { $group: { _id: "$type", points: { $sum: "$points" }, count: { $sum: 1 } } },
  ]).toArray() : [];
  const [{ counts, waste, customers, collectors, ratings }, points] = await Promise.all([summary, rewards]);
  return {
    counts: Object.fromEntries(counts.map(({ _id, count }) => [_id, count])),
    waste, customers: customers[0]?.count || 0,
    collectors, rating: ratings[0] || null, points,
  };
}
