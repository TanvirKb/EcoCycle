import { handle } from "../../../backend/api.js";

// This catch-all route forwards every supported API method to the shared backend handler.
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = handle;
export const POST = handle;
export const PATCH = handle;
