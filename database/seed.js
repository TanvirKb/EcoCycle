import { randomUUID } from "node:crypto";
import { z } from "zod";
import { hashPassword } from "../backend/auth.js";
import { database, databaseErrorMessage } from "./mongo.js";

const seedSettings = z.object({
  ADMIN_EMAIL: z.email().transform((email) => email.toLowerCase()),
  ADMIN_PASSWORD: z.string().min(8).max(128),
  ADMIN_NAME: z.string().trim().min(2).max(80).default("EcoCycle Administrator"),
});
const categories = [
  ["Plastic", 10], ["Paper", 5], ["Glass", 6], ["Metal", 15], ["Electronic Waste", 20], ["Organic Waste", 0],
];
const settingsHelp = {
  ADMIN_EMAIL: "Set ADMIN_EMAIL to a complete email address in .env.local (for example, name@example.com).",
  ADMIN_PASSWORD: "Set ADMIN_PASSWORD to 8–128 characters in .env.local.",
  ADMIN_NAME: "Set ADMIN_NAME to 2–80 characters in .env.local or leave out that setting.",
};

async function seed() {
  const settings = seedSettings.safeParse(process.env);
  if (!settings.success) {
    for (const { path } of settings.error.issues) console.error(settingsHelp[path[0]]);
    process.exitCode = 1;
    return;
  }

  let client;
  try {
    const connection = await database();
    ({ client } = connection);
    const { db } = connection;
    const { ADMIN_EMAIL: email, ADMIN_PASSWORD: password, ADMIN_NAME: name } = settings.data;
    const users = db.collection("users");
    const existing = await users.findOne({ email });
    if (existing && existing.role !== "admin") {
      console.error("ADMIN_EMAIL already belongs to a non-admin account. Choose a different admin email.");
      process.exitCode = 1;
      return;
    }
    if (!existing) {
      await users.insertOne({
        _id: randomUUID(), email, name, role: "admin", status: "active",
        passwordHash: await hashPassword(password), createdAt: new Date(),
      });
    }
    for (const [name, pointsPerKg] of categories) {
      const nameKey = name.toLowerCase();
      await db.collection("categories").updateOne({ nameKey }, { $setOnInsert: {
        _id: randomUUID(), name, pointsPerKg, active: true, recyclable: pointsPerKg > 0, createdAt: new Date(),
      } }, { upsert: true });
    }
    console.log("EcoCycle admin and starter waste categories are ready.");
  } catch (error) {
    console.error(databaseErrorMessage(error) || `EcoCycle seed failed (${error.code || error.name}).`);
    process.exitCode = 1;
  } finally {
    if (client) await client.close();
  }
}

await seed();
