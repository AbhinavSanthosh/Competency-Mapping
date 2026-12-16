const mongoose = require("mongoose");
const dotenv = require("dotenv");
const path = require("path");

dotenv.config({ path: path.join(__dirname, "..", ".env") });

(async () => {
  await mongoose.connect(process.env.MONGO_URI, { serverSelectionTimeoutMS: 10000 });
  const coll = mongoose.connection.collection("refreshtokens");
  const indexes = await coll.indexes();
  console.log("refreshtokens indexes:", indexes.map((i) => i.name).join(", "));

  const stale = indexes.filter((i) => i.name === "tokenHash_1");
  for (const idx of stale) {
    await coll.dropIndex(idx.name);
    console.log("dropped stale index:", idx.name);
  }

  await mongoose.disconnect();
})().catch((err) => {
  console.error("failed:", err.message);
  process.exit(1);
});
