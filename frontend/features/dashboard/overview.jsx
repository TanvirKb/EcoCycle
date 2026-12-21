"use client";

import { CalendarDays, CheckCircle2, Coins, Plus, Recycle, Star, Truck, UsersRound } from "lucide-react";
import { displayDate } from "../../shared/ui.jsx";
import { Metric, number } from "../../shared/metric.jsx";
import { PickupList, UpcomingJobs } from "../pickups/pickups.jsx";

function pickupCounts(pickups) {
  const openStatuses = ["pending", "assigned", "accepted", "on the way", "collected"];
  let open = 0;
  let completed = 0;
  for (const pickup of pickups) {
    if (openStatuses.includes(pickup.status)) open++;
    if (pickup.status === "completed") completed++;
  }
  return { open, completed };
}

// Shared - Dashboard overview
// Show the totals and recent pickups for the logged-in user.
export function Overview({ data, mutate, go, onNew }) {
  const { user, pickups, timeZone, summary } = data;
  const { open, completed } = pickupCounts(pickups);
  const customer = user.role === "customer";
  const collector = user.role === "collector";
  const upcoming = !collector && pickups.find((pickup) => new Date(pickup.scheduledAt) > new Date() && ["pending", "assigned", "accepted"].includes(pickup.status));
  // The overview uses different text and statistics for each account type.
  let welcomeMessage;
  let roleMetric;
  let pickupLabel = "Open pickups";
  let applicationMessage = "Your collector application was rejected.";
  if (user.status === "pending") applicationMessage = "Your collector application is under review. You can set your availability while you wait.";
  if (customer) {
    welcomeMessage = "Book a pickup and track your recycling activity.";
    pickupLabel = "Open requests";
    roleMetric = <Metric label="Reward points" value={number.format(user.points)} icon={Coins} />;
  } else if (collector) {
    welcomeMessage = "Review assigned pickups and manage your collection schedule.";
    let rating = "—";
    if (summary?.rating) rating = `${summary.rating.average.toFixed(1)}/5`;
    roleMetric = <Metric label="Average rating" value={rating} icon={Star} />;
  } else {
    welcomeMessage = "Review collector applications and coordinate waste pickups.";
    let applicationCount = 0;
    for (const account of data.users) {
      if (account.role === "collector" && account.status === "pending") applicationCount++;
    }
    roleMetric = <Metric label="Collector applications" value={applicationCount} icon={UsersRound} />;
  }
  return <div className="stack">
    {collector && user.status !== "active" && <p className="message">
      {applicationMessage}
    </p>}
    <section className="welcome">
      <div>
        <h2>Welcome, {user.name.split(" ")[0]}</h2>
        <p>{welcomeMessage}</p>
        <div className="row">
          {customer && <button className="button hero-button" onClick={() => onNew()}><Plus size={18} /> Request pickup</button>}
          {!customer && <button className="button hero-button" onClick={() => go("pickups")}><Truck size={18} /> View pickups</button>}
          {collector && <button className="button hero-button" onClick={() => go("availability")}><CalendarDays size={18} /> Set availability</button>}
        </div>
      </div>
      <Recycle className="welcome-art" strokeWidth={0.7} aria-hidden="true" />
    </section>
    <div className="metrics">
      <Metric label={pickupLabel} value={open} icon={Truck} />
      <Metric label="Completed pickups" value={completed} icon={CheckCircle2} />
      {roleMetric}
    </div>
    {upcoming && <div className="next-pickup row between">
      <div className="row"><span className="icon-tile"><CalendarDays size={21} /></span><div>
        <strong>Next scheduled pickup</strong>
        <p className="muted">{upcoming.categoryName} · {displayDate(upcoming.scheduledAt, timeZone)}</p>
      </div></div>
      <button className="button small" onClick={() => go("pickups")}>View schedule</button>
    </div>}
    {collector && <UpcomingJobs data={data} mutate={mutate} />}
    <PickupList data={data} mutate={mutate} onlyRecent onNew={onNew} />
  </div>;
}
