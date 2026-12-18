"use client";

import { useState } from "react";
import { CalendarDays, CheckCircle2, PackageCheck, Star, Truck, UsersRound } from "lucide-react";
import { ActionForm, api, Badge, displayDate, Empty, Field, localIso, Panel, Select } from "../../shared/ui.jsx";
import { Metric, number } from "../../shared/metric.jsx";

// Member 2 (Module 3) - Collector performance report
function PerformanceRecords({ records, timeZone }) {
  return <Panel title="Performance records">
    {records.length ? <div className="report-table-scroll" role="region" aria-label="Performance records table" tabIndex={0}>
      <table className="report-table">
        <thead><tr>{["Pickup date", "Request ID", "Customer", "Category", "Quantity", "Status", "Rating"].map((label) =>
          <th key={label} scope="col">{label}</th>)}</tr></thead>
        <tbody>{records.map((record) => <tr key={record._id}>
          <td>{displayDate(record.scheduledAt, timeZone)}</td>
          <th scope="row">{record._id}</th>
          <td>{record.customerName}</td>
          <td>{record.categories.join(", ")}</td>
          <td>{record.kilograms === null ? "—" : `${number.format(record.kilograms)} kg`}</td>
          <td><Badge value={record.status} /></td>
          <td>{record.rating === null ? "—" : `${record.rating}/5`}</td>
        </tr>)}</tbody>
      </table>
    </div> : <Empty>No pickup records for this period.</Empty>}
  </Panel>;
}

// Shared by Members 2 and 4 - Report screen
// Apply the dates to the selected report.
export function Reports({ data }) {
  const [filteredReport, setFilteredReport] = useState(null);
  const [error, setError] = useState("");
  const [period, setPeriod] = useState("range");
  const { counts, waste, customers, collectors, rating, points, records = [], customerActivity = [], rewardTrend = [] } = filteredReport ?? data.summary;
  const admin = data.user.role === "admin";
  const maximum = Math.max(...waste.map(({ kilograms }) => kilograms), 1);
  const totalWaste = waste.reduce((sum, item) => sum + item.kilograms, 0);
  async function filter(form) {
    setError("");
    try {
      const query = new URLSearchParams();
      const month = form.get("month");
      const from = form.get("from");
      const to = form.get("to");
      if (month) {
        const start = `${month}-01`;
        const next = new Date(`${start}T00:00:00Z`);
        next.setUTCMonth(next.getUTCMonth() + 1);
        query.set("from", localIso(start, data.timeZone));
        query.set("to", localIso(next.toISOString().slice(0, 10), data.timeZone));
      } else {
        if (from) query.set("from", localIso(from, data.timeZone));
        // Use the next day as the end date to include the full selected day.
        if (to) {
          const end = new Date(`${to}T00:00:00Z`);
          end.setUTCDate(end.getUTCDate() + 1);
          query.set("to", localIso(end.toISOString().slice(0, 10), data.timeZone));
        }
      }
      const result = await api(`report?${query}`);
      setFilteredReport(admin || from || to ? result : null);
    } catch (failure) {
      setError(failure.message);
    }
  }
  return <div className="stack">
    <Panel title={admin ? "Recycling analytics" : "Report period"} description={admin ? `Pickups use the request date. Points use the transaction date. Dates use ${data.timeZone}.` : "Filter jobs by scheduled pickup date."}>
      <ActionForm label="Apply date filter" onSubmit={filter}>
        {admin && <Field label="Period"><Select value={period} onChange={(event) => setPeriod(event.target.value)}>
          <option value="range">Custom date range</option><option value="month">Month</option><option value="all">All time</option>
        </Select></Field>}
        {period === "month" && <Field label="Month"><input type="month" name="month" required /></Field>}
        {period === "range" && <>
          <Field label="From"><input type="date" name="from" /></Field><Field label="Through"><input type="date" name="to" /></Field>
        </>}
        {error && <p className="message error full" role="alert">{error}</p>}
      </ActionForm>
    </Panel>
    {admin && !Object.keys(counts).length && !points.length && <Empty>No recycling activity in this period.</Empty>}
    <div className="metrics">
      <Metric label={admin ? "Total requests" : "Assigned jobs"} value={Object.values(counts).reduce((sum, count) => sum + count, 0)} icon={Truck} />
      <Metric label="Completed" value={counts.completed || 0} icon={CheckCircle2} />
      <Metric label="Cancelled" value={counts.cancelled || 0} icon={CalendarDays} />
      <Metric label="Collected waste" value={`${number.format(totalWaste)} kg`} icon={PackageCheck} />
      {admin ? <Metric label="Customers with requests" value={customers} icon={UsersRound} />
        : <Metric label="Average customer rating" value={rating ? `${rating.average.toFixed(1)}/5` : "—"} icon={Star} />}
    </div>
    {/* Member 2 (Module 3) - Collector performance report */}
    {!admin && <PerformanceRecords records={records} timeZone={data.timeZone} />}
    <Panel title="Collected waste by category">
      {waste.length ? <ul className="chart-list">{waste.map(({ _id, name, kilograms }) => <li key={_id}>
        <div className="row between"><strong>{name}</strong><span>{number.format(kilograms)} kg</span></div>
        <div className="bar-track"><span style={{ width: `${kilograms / maximum * 100}%` }} /></div>
      </li>)}</ul> : <Empty>No collected waste in this range.</Empty>}
    </Panel>
    {/* Member 4 (Module 3) - Admin recycling reports */}
    {admin && <>
      <AnalyticsTable title="Customer participation" columns={["Customer", "Pickup requests", "Collected waste", "Points earned"]}
        rows={customerActivity.map(({ _id, name, requests, kilograms, points }) => ({
          _id, cells: [name || "Unknown customer", number.format(requests), `${number.format(kilograms)} kg`, number.format(points)],
        }))} />
      <AnalyticsTable title="Collector activity" columns={["Collector", "Completed pickups", "Cancelled pickups", "Average customer rating"]}
        rows={collectors.map(({ _id, name, completed, cancelled, averageRating }) => ({
          _id, cells: [name || "Unknown collector", number.format(completed), number.format(cancelled),
            averageRating == null ? "—" : `${averageRating.toFixed(1)}/5`],
        }))} />
      <Panel title="Reward-point distribution">
        <ul className="data-list">{["earned", "redeemed"].map((type) => {
          const value = points.find(({ _id }) => _id === type);
          return <li key={type} className="row between"><strong className="capitalize">{type}</strong>
            <span>{number.format(Math.abs(value?.points || 0))} points · {value?.count || 0} transactions</span>
          </li>;
        })}</ul>
      </Panel>
      <AnalyticsTable title="Monthly reward activity" columns={["Month", "Points earned", "Points redeemed", "Earning transactions", "Redemptions"]}
        rows={rewardTrend.map(({ month, earned, redeemed }) => ({
          _id: month, cells: [month, number.format(earned?.points ?? 0), number.format(Math.abs(redeemed?.points ?? 0)),
            number.format(earned?.count ?? 0), number.format(redeemed?.count ?? 0)],
        }))} />
    </>}
  </div>;
}

// Member 4 (Module 3) - Admin recycling reports
function AnalyticsTable({ title, columns, rows }) {
  return <Panel title={title}>
    {rows.length ? <div className="analytics-table-scroll" tabIndex={0} role="region" aria-label={title}>
      <table className="analytics-table">
        <thead><tr>{columns.map((column) => <th key={column} scope="col">{column}</th>)}</tr></thead>
        <tbody>{rows.map(({ _id, cells }) => <tr key={_id}>
          <th scope="row">{cells[0]}</th>
          {cells.slice(1).map((cell, index) => <td key={columns[index + 1]}>{cell}</td>)}
        </tr>)}</tbody>
      </table>
    </div> : <Empty>No records for this period.</Empty>}
  </Panel>;
}
