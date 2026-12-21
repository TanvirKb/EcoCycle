import { jsonPost } from "./integration-http.js";

// Member 3 (Module 2) - SendGrid emails and reminders
export function emailConfigured() {
  return Boolean(process.env.SENDGRID_API_KEY && process.env.SENDGRID_FROM_EMAIL);
}

// Send one queued email. The queue handles retries.
export async function sendPickupEmail({ _id, to, subject, body, html }) {
  const content = [{ type: "text/plain", value: body }];
  if (html) content.push({ type: "text/html", value: html });
  const request = jsonPost(
    { Authorization: `Bearer ${process.env.SENDGRID_API_KEY}` },
    {
      personalizations: [{ to: [{ email: to }], custom_args: { ecocycle_notification: _id } }],
      from: { email: process.env.SENDGRID_FROM_EMAIL, name: "EcoCycle" },
      subject,
      content,
    },
  );
  const response = await fetch("https://api.sendgrid.com/v3/mail/send", {
    ...request, signal: AbortSignal.timeout(20000),
  });
  const status = response.status;
  const retryAfter = response.headers.get("retry-after");
  let reason;
  // A 403 can mean the sender email has not been verified in SendGrid.
  if (status === 403) {
    const { errors } = await response.json().catch(() => ({})) ?? {};
    if (Array.isArray(errors) && errors.some((error) => /verified sender identity/i.test(String(error?.message)))) {
      reason = "SendGrid sender not verified";
    }
  } else {
    await response.body?.cancel().catch(() => {});
  }
  return { status, retryAfter, reason };
}
