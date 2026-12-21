import { randomUUID } from "node:crypto";
import { z } from "zod";
import { hashPassword } from "../backend/features/accounts/auth.js";
import { database, databaseErrorMessage } from "./mongo.js";

const seedSettings = z.object({
  ADMIN_EMAIL: z.email().transform((email) => email.toLowerCase()),
  ADMIN_PASSWORD: z.string().min(8).max(128),
  ADMIN_NAME: z.string().trim().min(2).max(80).default("EcoCycle Administrator"),
});
// Member 4 (Module 3) - Waste categories and point rules
const starterCategories = [
  ["Plastic", 10],
  ["Paper", 5],
  ["Glass", 6],
  ["Metal", 15],
  ["Electronic Waste", 20],
  ["Organic Waste", 0],
];
const settingsHelp = {
  ADMIN_EMAIL: "Set ADMIN_EMAIL to a complete email address in .env.local (for example, name@example.com).",
  ADMIN_PASSWORD: "Set ADMIN_PASSWORD to 8–128 characters in .env.local.",
  ADMIN_NAME: "Set ADMIN_NAME to 2–80 characters in .env.local or leave out that setting.",
};

// Add the default categories only if they are missing.
async function seedCategories(categories) {
  for (const [name, pointsPerKg] of starterCategories) {
    await categories.updateOne(
      { nameKey: name.toLowerCase() },
      { $setOnInsert: {
        _id: randomUUID(),
        name,
        pointsPerKg,
        active: true,
        recyclable: pointsPerKg > 0,
        createdAt: new Date(),
      } },
      { upsert: true },
    );
  }
}

async function seed() {
  const settings = seedSettings.safeParse(process.env);
  if (!settings.success) {
    for (const { path } of settings.error.issues) console.error(settingsHelp[path[0]]);
    process.exitCode = 1;
    return;
  }

  const email = settings.data.ADMIN_EMAIL;
  const password = settings.data.ADMIN_PASSWORD;
  const name = settings.data.ADMIN_NAME;
  let connection;
  try {
    connection = await database();
    const { db } = connection;
    const users = db.collection("users");
    const account = await users.findOne({ email });
    if (account && account.role !== "admin") {
      console.error("ADMIN_EMAIL already belongs to a non-admin account. Choose a different admin email.");
      process.exitCode = 1;
      return;
    }
    if (!account) {
      // Only create the administrator if the email does not already exist.
      await users.insertOne({
        _id: randomUUID(), email, name, role: "admin", status: "active",
        passwordHash: await hashPassword(password), createdAt: new Date(),
      });
    }
    await seedCategories(db.collection("categories"));
    console.log("EcoCycle admin and starter waste categories are ready.");
  } catch (error) {
    console.error(databaseErrorMessage(error) || `EcoCycle seed failed (${error.code || error.name}).`);
    process.exitCode = 1;
  } finally {
    await connection?.client.close();
  }
}

await seed();
