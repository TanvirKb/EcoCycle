import { handle } from "../../../backend/api.js";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export { handle as GET, handle as POST, handle as PATCH };
