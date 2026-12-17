import { HttpError, requireCondition } from "../shared/http.js";

// Give provider calls a common timeout and return errors that the frontend can display.
export async function serviceRequest(url, options, service, notFoundMessage) {
  let response;
  try {
    response = await fetch(url, { ...options, signal: AbortSignal.timeout(20000) });
  } catch {
    throw new HttpError(502, `${service} couldn't be reached. Try again shortly.`);
  }
  if (response.status === 404 && notFoundMessage) throw new HttpError(404, notFoundMessage);
  requireCondition(response.ok, 502, `${service} rejected the request. Check its configuration and try again.`);
  return response;
}

export function jsonPost(headers, body) {
  return { method: "POST", headers: { "Content-Type": "application/json", ...headers }, body: JSON.stringify(body) };
}
