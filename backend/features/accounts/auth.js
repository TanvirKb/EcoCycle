import { createHash, randomBytes, randomUUID, scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { z } from "zod";
import { requireCondition } from "../../shared/http.js";

const deriveKey = promisify(scrypt);
const lifetimeSeconds = 60 * 60 * 24 * 7;
// Store only a hash of the session token in the database.
function digest(token) {
  return createHash("sha256").update(token).digest("hex");
}
// Run the password check even if the email is not registered.
const missingPasswordHash = `${"0".repeat(32)}:${"0".repeat(128)}`;
// Shared - Authentication and profile
export const sessionCookie = "ecocycle_session";
export const cookieOptions = {
  httpOnly: true,
  sameSite: "lax",
  secure: process.env.NODE_ENV === "production",
  path: "/",
};

const name = z.string().trim().min(2).max(80);
const phone = z.string().trim().regex(/^\+?[0-9][0-9 ()-]{6,24}$/);
const email = z.email().max(254).transform((value) => value.toLowerCase());
const password = z.string().min(8).max(128);
const address = z.string().trim().min(5).max(240);
const collectorDetails = {
  serviceArea: z.string().trim().min(2).max(120),
  vehicle: z.string().trim().min(2).max(120),
};
export const registrationSchema = z.discriminatedUnion("role", [
  z.object({ role: z.literal("customer"), name, email, password, phone, address }),
  z.object({
    role: z.literal("collector"), name, email, password, phone, ...collectorDetails,
    identification: z.string().trim().min(3).max(120),
  }),
]);
export const loginSchema = z.object({ email, password: z.string().min(1).max(128) });
export const profileSchema = {
  customer: z.object({
    name, phone, address,
    savedAddresses: z.array(z.object({ label: z.string().trim().min(2).max(40), address })).max(10).default([]),
  }),
  collector: z.object({ name, phone, ...collectorDetails }),
};

export async function hashPassword(value) {
  const salt = randomBytes(16).toString("hex");
  const hash = await deriveKey(value, salt, 64);
  return `${salt}:${hash.toString("hex")}`;
}

async function verifyPassword(value, stored) {
  const [salt, expected] = (stored || missingPasswordHash).split(":");
  const actual = await deriveKey(value, salt, 64);
  // Compare hashes in constant time to protect password checks.
  const matches = timingSafeEqual(actual, Buffer.from(expected, "hex"));
  return matches && Boolean(stored);
}

export function publicUser(user) {
  const { passwordHash, ...profile } = user;
  return profile;
}

export async function register(db, { password, ...data }) {
  const { role } = data;
  const user = {
    _id: randomUUID(), ...data, passwordHash: await hashPassword(password),
    status: "active",
    createdAt: new Date(),
  };
  if (role === "collector") user.status = "pending";
  if (role === "customer") user.points = 0;
  else user.availability = [];
  await db.collection("users").insertOne(user);
  return user;
}

export async function login(db, { email, password }) {
  const user = await db.collection("users").findOne({ email });
  const valid = await verifyPassword(password, user?.passwordHash);
  requireCondition(valid, 401, "Email or password is incorrect.");
  return user;
}

// Send the token to the cookie and save its hash and expiry in MongoDB.
export async function issueSession(db, user) {
  const token = randomBytes(32).toString("hex");
  const expiresAt = new Date(Date.now() + lifetimeSeconds * 1000);
  await db.collection("sessions").insertOne({ _id: digest(token), userId: user._id, expiresAt });
  return { token, maxAge: lifetimeSeconds };
}

export async function currentUser(db, token) {
  if (!token || !/^[a-f0-9]{64}$/.test(token)) return null;
  const session = await db.collection("sessions").findOne({
    _id: digest(token), expiresAt: { $gt: new Date() },
  });
  if (!session) return null;
  return db.collection("users").findOne({ _id: session.userId });
}

export async function logout(db, token) {
  if (token) await db.collection("sessions").deleteOne({ _id: digest(token) });
}
