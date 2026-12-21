import { timeZone } from "../../shared/scheduling.js";
import { readFileSync } from "node:fs";
import { join } from "node:path";

// Member 3 (Module 2) - Email layout and CSS are in separate files.
const emailFolder = join(process.cwd(), "backend", "features", "notifications");
const emailHtml = readFileSync(join(emailFolder, "email-template.html"), "utf8");
const emailRow = readFileSync(join(emailFolder, "email-row.html"), "utf8");
const emailCss = readFileSync(join(emailFolder, "email-styles.css"), "utf8");
const emailStyles = {};

// Read the simple class rules from our CSS file.
for (const rule of emailCss.split("}")) {
  const [selector, declarations] = rule.split("{");
  if (!declarations) continue;
  emailStyles[selector.trim().slice(1)] = declarations.trim();
}

// Copy CSS into the outgoing email because email clients may remove style sheets.
function inlineStyles(html) {
  return html.replace(/class="([^"]+)"/g, (match, name) => `style="${emailStyles[name]}"`);
}

const dateFormat = new Intl.DateTimeFormat("en-GB", {
  timeZone, dateStyle: "medium", timeStyle: "short",
});

// Member 3 (Module 2) - SendGrid emails and reminders
// Set the email message for each pickup event.
const templates = {
  requested: {
    label: "Confirmation", title: "Pickup request received",
    message: "Your pickup request is pending. We'll email you when a collector accepts it.",
  },
  accepted: {
    label: "Status update", title: "Your pickup was accepted",
    message: "A collector accepted your pickup. Please have your waste ready at the scheduled time.",
  },
  rescheduled: {
    label: "Status update", title: "Pickup rescheduled",
    message: "The pickup time changed. The request is pending while we arrange a collector for the new time.",
  },
  cancelled: {
    label: "Status update", title: "Pickup cancelled",
    message: "This pickup has been cancelled. No collection is scheduled for this request.",
  },
  completed: {
    label: "Status update", title: "Pickup completed",
    message: "Your collection is complete. Thank you for recycling with EcoCycle.",
  },
  assigned: {
    label: "Assignment", title: "New pickup assignment",
    message: "Review the pickup details in your collector dashboard and accept or decline the assignment.",
  },
  reminder: {
    label: "Reminder", title: "Upcoming pickup reminder",
    message: "This is a reminder that the pickup below is scheduled soon.",
  },
};

const htmlEntities = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
const escapeHtml = (value) => String(value).replace(/[&<>"']/g, (character) => htmlEntities[character]);

export function pickupEmail(pickup, event, recipient) {
  const { label, title, message } = templates[event];
  let name = pickup.customerName;
  if (recipient === "collector") name = pickup.collectorName;
  let greeting = "Hello,";
  if (name) greeting = `Hi ${name},`;
  // Select the information for the person receiving the email.
  let contact = ["Collector", pickup.collectorName];
  if (event === "rescheduled") contact = ["Collector", null];
  if (recipient === "collector") contact = ["Customer", pickup.customerName];
  const fields = [
    ["Pickup ID", pickup._id],
    ["Status", pickup.status?.replace(/^./, (letter) => letter.toUpperCase())],
    ["Schedule", `${dateFormat.format(pickup.scheduledAt)} (${timeZone})`],
    ["Pickup address", pickup.address],
    ["Waste category", pickup.categoryName],
    contact,
  ];
  // Escape user-entered content before placing it in the HTML email.
  const rowHtml = inlineStyles(emailRow);
  let rows = "";
  const bodyLines = ["EcoCycle", title, "", greeting, message, ""];
  for (const [key, value] of fields) {
    if (!value) continue;
    const rowValues = { key: escapeHtml(key), value: escapeHtml(value) };
    rows += rowHtml.replace(/\{\{(\w+)\}\}/g, (match, field) => rowValues[field]);
    bodyLines.push(`${key}: ${value}`);
  }
  bodyLines.push("", "Open EcoCycle for details.");
  // Fill the HTML placeholders with email content after applying the styles.
  const values = { title, label, greeting: escapeHtml(greeting), message, rows };
  const html = inlineStyles(emailHtml).replace(/\{\{(\w+)\}\}/g, (match, field) => values[field]);
  return {
    subject: `EcoCycle | ${title}`,
    body: bodyLines.join("\n"),
    html,
  };
}
