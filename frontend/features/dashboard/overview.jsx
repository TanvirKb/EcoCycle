"use client";

import { CalendarDays, CheckCircle2, Coins, Plus, Recycle, Star, Truck, UsersRound } from "lucide-react";
import { displayDate } from "../../shared/ui.jsx";
import { Metric, number } from "../../shared/metric.jsx";
import { PickupList, UpcomingJobs } from "../pickups/pickups.jsx";

function pickupCounts(pickups) {
  const openStatuses = ["pending", "assigned", "accepted", "on the way", "collected"];
  return {
    open: pickups.filter(({ status }) => openStatuses.includes(status)).length,
    completed: pickups.filter(({ status }) => status === "completed").length,
  };
}

// Shared - Dashboard overview
// Show the totals and recent pickups for the logged-in user.
export function Overview({ data, mutate, go, onNew }) {
  const { user, pickups, timeZone, summary } = data;
  const { open, completed } = pickupCounts(pickups);
  const customer = user.role === "customer";
  const collector = user.role === "collector";
  const upcoming = !collector && pickups.find((pickup) => new Date(pickup.scheduledAt) > new Date() && ["pending", "assigned", "accepted"].includes(pickup.status));
  return <div className="stack">
    {collector && user.status !== "active" && <p className="message">
      {user.status === "pending" ? "Your collector application is under review. You can set your availability while you wait." : "Your collector application was rejected."}
    </p>}
    <section className="welcome">
      <div>
        <h2>Welcome, {user.name.split(" ")[0]}</h2>
        <p>{customer ? "Book a pickup and track your recycling activity."
          : collector ? "Review assigned pickups and manage your collection schedule."
          : "Review collector applications and coordinate waste pickups."}</p>
        <div className="row">
          {customer ? <button className="button hero-button" onClick={() => onNew()}><Plus size={18} /> Request pickup</button>
            : <button className="button hero-button" onClick={() => go("pickups")}><Truck size={18} /> View pickups</button>}
          {collector && <button className="button hero-button" onClick={() => go("availability")}><CalendarDays size={18} /> Set availability</button>}
        </div>
      </div>
      <Recycle className="welcome-art" strokeWidth={0.7} aria-hidden="true" />
    </section>
    <div className="metrics">
      <Metric label={customer ? "Open requests" : "Open pickups"} value={open} icon={Truck} />
      <Metric label="Completed pickups" value={completed} icon={CheckCircle2} />
      {customer ? <Metric label="Reward points" value={number.format(user.points)} icon={Coins} />
        : collector ? <Metric label="Average rating" value={summary?.rating ? `${summary.rating.average.toFixed(1)}/5` : "—"} icon={Star} />
        : <Metric label="Collector applications" value={data.users.filter(({ role, status }) => role === "collector" && status === "pending").length} icon={UsersRound} />}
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
