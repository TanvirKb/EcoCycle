import { handle } from "../../../backend/api.js";

// Send GET, POST and PATCH requests to the backend.
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = handle;
export const POST = handle;
export const PATCH = handle;
