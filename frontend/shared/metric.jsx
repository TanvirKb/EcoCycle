"use client";

export const number = new Intl.NumberFormat("en-GB", { maximumFractionDigits: 2 });

// The overview and report screens use the same layout for summary numbers.
export function Metric({ icon: Icon, label, value }) {
  return <article className="metric">
    <span className="icon-tile"><Icon size={21} /></span>
    <span>{label}</span><strong>{value}</strong>
  </article>;
}
