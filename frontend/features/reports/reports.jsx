"use client";

import { useState } from "react";
import { CalendarDays, CheckCircle2, PackageCheck, Star, Truck, UsersRound } from "lucide-react";
import { ActionForm, api, Badge, displayDate, Empty, Field, localIso, Panel, Select } from "../../shared/ui.jsx";
import { Metric, number } from "../../shared/metric.jsx";

// Member 2 (Module 3) - Collector performance report
function PerformanceRecords({ records, timeZone }) {
  const tableRows = [];
  for (const record of records) {
    let quantity = "—";
    if (record.kilograms !== null) quantity = `${number.format(record.kilograms)} kg`;
    let rating = "—";
    if (record.rating !== null) rating = `${record.rating}/5`;
    tableRows.push(
      <tr key={record._id}>
        <td>{displayDate(record.scheduledAt, timeZone)}</td>
        <th scope="row">{record._id}</th>
        <td>{record.customerName}</td>
        <td>{record.categories.join(", ")}</td>
        <td>{quantity}</td>
        <td><Badge value={record.status} /></td>
        <td>{rating}</td>
      </tr>
    );
  }
  return <Panel title="Performance records">
    {records.length > 0 && <div className="report-table-scroll" role="region" aria-label="Performance records table" tabIndex={0}>
      <table className="report-table">
        <thead><tr>{["Pickup date", "Request ID", "Customer", "Category", "Quantity", "Status", "Rating"].map((label) =>
          <th key={label} scope="col">{label}</th>)}</tr></thead>
        <tbody>{tableRows}</tbody>
      </table>
    </div>}
    {records.length === 0 && <Empty>No pickup records for this period.</Empty>}
  </Panel>;
}

// Shared by Members 2 and 4 - Report screen
// Apply the dates to the selected report.
export function Reports({ data }) {
  const [filteredReport, setFilteredReport] = useState(null);
  const [error, setError] = useState("");
  const [period, setPeriod] = useState("range");
  const report = filteredReport ?? data.summary;
  const { counts, waste, customers, collectors, rating, points, records = [], customerActivity = [], rewardTrend = [] } = report;
  const admin = data.user.role === "admin";
  // The longest bar is the largest category weight. Show the combined waste total separately.
  let maximum = 1;
  let totalWaste = 0;
  for (const item of waste) {
    maximum = Math.max(maximum, item.kilograms);
    totalWaste += item.kilograms;
  }
  let totalRequests = 0;
  for (const count of Object.values(counts)) {
    totalRequests += count;
  }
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
      // Send the selected date range to the report API, then replace the displayed report.
      const result = await api(`report?${query}`);
      if (admin || from || to) setFilteredReport(result);
      else setFilteredReport(null);
    } catch (failure) {
      setError(failure.message);
    }
  }
  let title = "Report period";
  let description = "Filter jobs by scheduled pickup date.";
  let requestLabel = "Assigned jobs";
  if (admin) {
    title = "Recycling analytics";
    description = `Pickups use the request date. Points use the transaction date. Dates use ${data.timeZone}.`;
    requestLabel = "Total requests";
  }
  let averageRating = "—";
  if (rating) averageRating = `${rating.average.toFixed(1)}/5`;
  // Prepare the rows for each admin report before displaying the tables.
  const customerRows = [];
  const collectorRows = [];
  const monthlyRows = [];
  const pointRows = [];
  if (admin) {
    for (const customer of customerActivity) {
      customerRows.push({ _id: customer._id, cells: [
        customer.name || "Unknown customer", number.format(customer.requests),
        `${number.format(customer.kilograms)} kg`, number.format(customer.points),
      ] });
    }
    for (const collector of collectors) {
      let ratingText = "—";
      if (collector.averageRating != null) ratingText = `${collector.averageRating.toFixed(1)}/5`;
      collectorRows.push({ _id: collector._id, cells: [
        collector.name || "Unknown collector", number.format(collector.completed),
        number.format(collector.cancelled), ratingText,
      ] });
    }
    for (const entry of rewardTrend) {
      monthlyRows.push({ _id: entry.month, cells: [
        entry.month, number.format(entry.earned?.points ?? 0), number.format(Math.abs(entry.redeemed?.points ?? 0)),
        number.format(entry.earned?.count ?? 0), number.format(entry.redeemed?.count ?? 0),
      ] });
    }
    for (const type of ["earned", "redeemed"]) {
      const value = points.find((item) => item._id === type);
      pointRows.push(
        <li key={type} className="row between">
          <strong className="capitalize">{type}</strong>
          <span>{number.format(Math.abs(value?.points || 0))} points · {value?.count || 0} transactions</span>
        </li>
      );
    }
  }
  return <div className="stack">
    <Panel title={title} description={description}>
      <ActionForm label="Apply date filter" onSubmit={filter}>
        {admin && <Field label="Period">
          <Select value={period} onChange={(event) => setPeriod(event.target.value)}>
            <option value="range">Custom date range</option>
            <option value="month">Month</option>
            <option value="all">All time</option>
          </Select>
        </Field>}
        {period === "month" && <Field label="Month">
          <input type="month" name="month" required />
        </Field>}
        {period === "range" && <>
          <Field label="From">
            <input type="date" name="from" />
          </Field>
          <Field label="Through">
            <input type="date" name="to" />
          </Field>
        </>}
        {error && <p className="message error full" role="alert">{error}</p>}
      </ActionForm>
    </Panel>
    {admin && !Object.keys(counts).length && !points.length && <Empty>No recycling activity in this period.</Empty>}
    <div className="metrics">
      <Metric label={requestLabel} value={totalRequests} icon={Truck} />
      <Metric label="Completed" value={counts.completed || 0} icon={CheckCircle2} />
      <Metric label="Cancelled" value={counts.cancelled || 0} icon={CalendarDays} />
      <Metric label="Collected waste" value={`${number.format(totalWaste)} kg`} icon={PackageCheck} />
      {admin && <Metric label="Customers with requests" value={customers} icon={UsersRound} />}
      {!admin && <Metric label="Average customer rating" value={averageRating} icon={Star} />}
    </div>
    {/* Member 2 (Module 3) - Collector performance report */}
    {!admin && <PerformanceRecords records={records} timeZone={data.timeZone} />}
    <Panel title="Collected waste by category">
      {waste.length > 0 && <ul className="chart-list">{waste.map((item) => <li key={item._id}>
        <div className="row between"><strong>{item.name}</strong><span>{number.format(item.kilograms)} kg</span></div>
        <progress className="bar-track" value={item.kilograms} max={maximum} aria-label={item.name} />
      </li>)}</ul>}
      {waste.length === 0 && <Empty>No collected waste in this range.</Empty>}
    </Panel>
    {/* Member 4 (Module 3) - Admin recycling reports */}
    {admin && <>
      <AnalyticsTable title="Customer participation" columns={["Customer", "Pickup requests", "Collected waste", "Points earned"]}
        rows={customerRows} />
      <AnalyticsTable title="Collector activity" columns={["Collector", "Completed pickups", "Cancelled pickups", "Average customer rating"]}
        rows={collectorRows} />
      <Panel title="Reward-point distribution">
        <ul className="data-list">{pointRows}</ul>
      </Panel>
      <AnalyticsTable title="Monthly reward activity" columns={["Month", "Points earned", "Points redeemed", "Earning transactions", "Redemptions"]}
        rows={monthlyRows} />
    </>}
  </div>;
}

// Member 4 (Module 3) - Admin recycling reports
function AnalyticsTable({ title, columns, rows }) {
  const tableRows = [];
  for (const row of rows) {
    const cells = [];
    // The first column is a row heading. The remaining columns are normal cells.
    for (let index = 1; index < row.cells.length; index++) {
      cells.push(<td key={columns[index]}>{row.cells[index]}</td>);
    }
    tableRows.push(
      <tr key={row._id}>
        <th scope="row">{row.cells[0]}</th>
        {cells}
      </tr>
    );
  }
  return <Panel title={title}>
    {rows.length > 0 && <div className="analytics-table-scroll" tabIndex={0} role="region" aria-label={title}>
      <table className="analytics-table">
        <thead><tr>{columns.map((column) => <th key={column} scope="col">{column}</th>)}</tr></thead>
        <tbody>{tableRows}</tbody>
      </table>
    </div>}
    {rows.length === 0 && <Empty>No records for this period.</Empty>}
  </Panel>;
}
