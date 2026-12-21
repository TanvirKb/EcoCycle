"use client";

export const number = new Intl.NumberFormat("en-GB", { maximumFractionDigits: 2 });

// Display a summary number on the dashboard or report.
export function Metric({ icon: Icon, label, value }) {
  // The parent chooses which icon, label and number to display.
  return <article className="metric">
    <span className="icon-tile"><Icon size={21} /></span>
    <span>{label}</span><strong>{value}</strong>
  </article>;
}
