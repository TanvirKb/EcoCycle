// Use this error to return the correct HTTP status and message.
export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export function requireCondition(condition, status, message) {
  if (!condition) throw new HttpError(status, message);
}

export function requireRole(user, ...roles) {
  requireCondition(roles.includes(user.role), 403, "This action is unavailable for your role.");
}

// Read the JSON body and validate the input.
export async function readBody(request, schema) {
  const contentType = request.headers.get("content-type");
  requireCondition(contentType?.startsWith("application/json"), 415, "Send a JSON request.");
  let body;
  try {
    body = await request.json();
  } catch {
    throw new HttpError(400, "Invalid JSON request.");
  }
  const result = schema.safeParse(body);
  if (!result.success) {
    const issue = result.error.issues[0];
    throw new HttpError(400, [issue.path.join("."), issue.message].filter(Boolean).join(" · "));
  }
  return result.data;
}
