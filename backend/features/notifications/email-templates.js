import { timeZone } from "../../shared/scheduling.js";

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
  const name = recipient === "collector" ? pickup.collectorName : pickup.customerName;
  const greeting = name ? `Hi ${name},` : "Hello,";
  const fields = [
    ["Pickup ID", pickup._id],
    ["Status", pickup.status?.replace(/^./, (letter) => letter.toUpperCase())],
    ["Schedule", `${dateFormat.format(pickup.scheduledAt)} (${timeZone})`],
    ["Pickup address", pickup.address],
    ["Waste category", pickup.categoryName],
    recipient === "collector" ? ["Customer", pickup.customerName]
      : ["Collector", event === "rescheduled" ? null : pickup.collectorName],
  ].filter(([, value]) => value);
  const rows = fields.map(([key, value]) => `
    <tr><td style="padding:10px 16px;border-bottom:1px solid #dce6df">
      <strong style="font-size:13px;color:#52665c">${key}</strong><br>${escapeHtml(value)}
    </td></tr>`).join("");
  return {
    subject: `EcoCycle | ${title}`,
    body: ["EcoCycle", title, "", greeting, message, "", ...fields.map(([key, value]) => `${key}: ${value}`), "", "Open EcoCycle for details."].join("\n"),
    html: `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${title}</title></head>
<body style="margin:0;background:#f4f7f4;color:#1b2923;font-family:Arial,sans-serif;font-size:16px;line-height:1.5">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0"><tr><td align="center" style="padding:16px">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:600px;background:#fff;border:1px solid #dce6df;text-align:left">
    <tr><td style="padding:20px 24px;background:#226345;color:#fff;font-size:23px"><strong>EcoCycle</strong></td></tr>
    <tr><td style="padding:24px">
      <p style="margin:0;color:#226345;font-size:14px;font-weight:bold">${label}</p>
      <h1 style="margin:6px 0 16px;font-size:26px;line-height:1.25">${title}</h1>
      <p style="margin:0 0 8px">${escapeHtml(greeting)}</p>
      <p style="margin:0 0 20px">${message}</p>
      <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#f4f7f4;word-break:break-word">${rows}</table>
      <p style="margin:20px 0 0;color:#52665c">Open EcoCycle for details.</p>
    </td></tr>
  </table>
</td></tr></table>
</body></html>`,
  };
}
