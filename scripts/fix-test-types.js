const mongoose = require("mongoose");
const dotenv = require("dotenv");
const path = require("path");

dotenv.config({ path: path.join(__dirname, "..", ".env") });

(async () => {
  await mongoose.connect(process.env.MONGO_URI, { serverSelectionTimeoutMS: 10000 });
  const db = mongoose.connection.db;

  for (const collName of ["tests", "Tests", "test_index"]) {
    const coll = db.collection(collName);
    const total = await coll.countDocuments();
    const res = await coll.updateMany(
      { $or: [{ type: { $exists: false } }, { type: null }, { type: "general" }, { type: "General" }] },
      { $set: { type: "psychological" } }
    );
    const psych = await coll.countDocuments({ type: "psychological" });
    console.log(`${collName}: total=${total} updated=${res.modifiedCount} psychological=${psych}`);
  }

  const Redis = require("ioredis");
  const redis = new Redis({
    host: process.env.REDIS_HOST,
    port: Number(process.env.REDIS_PORT),
    password: process.env.REDIS_PASSWORD || undefined,
    maxRetriesPerRequest: 2,
  });

  let cursor = "0";
  let deleted = 0;
  do {
    const [next, keys] = await redis.scan(cursor, "MATCH", "tests:*", "COUNT", 200);
    cursor = next;
    if (keys.length) {
      deleted += await redis.del(...keys);
    }
  } while (cursor !== "0");
  console.log(`redis: deleted ${deleted} stale test cache key(s)`);

  redis.disconnect();
  await mongoose.disconnect();
})().catch((e) => { console.error(e); process.exit(1); });
