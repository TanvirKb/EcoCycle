import { MongoClient, ServerApiVersion } from "mongodb";

let connection;

export function databaseErrorMessage(error) {
  if (!process.env.MONGODB_URI) {
    return "Set MONGODB_URI in .env.local to connect to MongoDB Atlas.";
  }
  if (error.syscall === "querySrv" || error.syscall === "queryTxt") {
    return "This network could not look up MongoDB Atlas. In Atlas, open Connect → Drivers, turn off SRV Connection String, and update MONGODB_URI in .env.local.";
  }
  if (error.name === "MongoParseError") {
    return "MONGODB_URI is invalid. Copy the connection string from Atlas and replace the database password placeholder.";
  }
  if (error.name === "MongoServerError" && /authentication failed|bad auth/i.test(error.message)) {
    return "Atlas rejected the database username or password in MONGODB_URI.";
  }
  if (error.name === "MongoServerSelectionError") {
    return "MongoDB Atlas is unreachable. Check that your cluster is running and your current IP address is allowed in Atlas.";
  }
  return null;
}

// Shared - MongoDB connection
// Reuse the database connection and retry if it fails.
export function database() {
  if (!connection) {
    // Save the connection promise so simultaneous requests use the same MongoClient.
    connection = connect().catch((error) => {
      connection = undefined;
      throw error;
    });
  }
  return connection;
}

async function connect() {
  if (!process.env.MONGODB_URI) {
    throw new Error("Set MONGODB_URI in .env.local to connect to MongoDB Atlas.");
  }

  const client = new MongoClient(process.env.MONGODB_URI, {
    serverApi: ServerApiVersion.v1,
    serverSelectionTimeoutMS: 8000,
  });
  try {
    await client.connect();
    const db = client.db(process.env.MONGODB_DB || "ecocycle");
    // Indexes speed up queries and enforce unique emails, categories and reserved pickup times.
    await Promise.all([
      db.collection("users").createIndex({ email: 1 }, { unique: true }),
      db.collection("sessions").createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
      db.collection("categories").createIndex({ nameKey: 1 }, { unique: true }),
      db.collection("pickups").createIndexes([
        { key: { createdAt: 1 } },
        { key: { customerId: 1, scheduledAt: -1 } },
        { key: { collectorId: 1, scheduledAt: -1 } },
        // One collector can only have one pickup in a reserved time slot.
        { key: { collectorId: 1, scheduledAt: 1 }, unique: true, partialFilterExpression: { reserved: true } },
      ]),
      db.collection("ledger").createIndex({ customerId: 1, createdAt: -1 }),
      db.collection("ledger").createIndex({ createdAt: 1 }),
      db.collection("reviews").createIndexes([
        { key: { collectorId: 1, createdAt: -1 } },
        { key: { customerId: 1 } },
      ]),
      db.collection("complaints").createIndex({ customerId: 1, createdAt: -1 }),
      db.collection("campaigns").createIndex({ startsAt: 1, endsAt: 1 }),
      db.collection("rewards").createIndex({ active: 1, points: 1 }),
      db.collection("outbox").createIndex({ state: 1, dueAt: 1, leaseUntil: 1 }),
    ]);
    return { client, db };
  } catch (error) {
    await client.close();
    throw error;
  }
}
