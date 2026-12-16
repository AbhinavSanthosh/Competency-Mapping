/**
 * migrate-db.js
 * Copies every collection (documents + indexes + collection options) from a
 * source MongoDB database to a target MongoDB database.
 *
 * Usage (reads .env for SOURCE_URI unless overridden):
 *   SOURCE_URI=... SOURCE_DB=test TARGET_URI=... TARGET_DB=competency-mapping node scripts/migrate-db.js
 *
 * Defaults:
 *   SOURCE_URI = MONGO_URI from backend/.env
 *   SOURCE_DB  = "test"
 *   TARGET_DB  = "competency-mapping"
 *   TARGET_URI = required (must include credentials if needed)
 *
 * Optional:
 *   DROP_TARGET=true   drop existing target collections before copying (default true)
 *   EXCLUDE=a,b        comma-separated collection names to skip (default: none)
 */
require('dotenv').config({ path: require('path').join(__dirname, '../.env'), quiet: true });
const { MongoClient } = require('mongodb');

const SOURCE_URI = process.env.SOURCE_URI || process.env.MONGO_URI;
const TARGET_URI = process.env.TARGET_URI;
const SOURCE_DB = process.env.SOURCE_DB || 'test';
const TARGET_DB = process.env.TARGET_DB || 'competency-mapping';
const DROP_TARGET = (process.env.DROP_TARGET || 'true').toLowerCase() !== 'false';
const EXCLUDE = new Set((process.env.EXCLUDE || '').split(',').map(s => s.trim()).filter(Boolean));
const BATCH_SIZE = 500;

const COLLECTION_OPTION_KEYS = [
  'capped', 'size', 'max', 'validator', 'validationLevel', 'validationAction',
  'collation', 'timeseries', 'expireAfterSeconds', 'clusteredIndex',
  'changeStreamPreAndPostImages'
];

const INDEX_OPTION_KEYS = [
  'unique', 'sparse', 'expireAfterSeconds', 'partialFilterExpression',
  'collation', 'weights', 'default_language', 'language_override',
  'textIndexVersion', '2dsphereIndexVersion', 'bits', 'min', 'max',
  'wildcardProjection', 'hidden'
];

function pick(obj, keys) {
  const out = {};
  for (const k of keys) {
    if (obj && obj[k] !== undefined) out[k] = obj[k];
  }
  return out;
}

async function main() {
  if (!SOURCE_URI) throw new Error('SOURCE_URI (or MONGO_URI) is missing');
  if (!TARGET_URI) throw new Error('TARGET_URI is missing');
  if (!TARGET_DB) throw new Error('TARGET_DB is missing');

  const src = new MongoClient(SOURCE_URI, { serverSelectionTimeoutMS: 15000 });
  const dst = new MongoClient(TARGET_URI, { serverSelectionTimeoutMS: 15000 });

  await src.connect();
  await dst.connect();
  const sdb = src.db(SOURCE_DB);
  const ddb = dst.db(TARGET_DB);

  console.log(`Source: ${src.options.hosts?.join(',')} / ${SOURCE_DB}`);
  console.log(`Target: ${dst.options.hosts?.join(',')} / ${TARGET_DB}\n`);

  const infos = await sdb.listCollections({}, { nameOnly: false }).toArray();
  const cols = infos.filter(c => !EXCLUDE.has(c.name) && !c.name.startsWith('system.'));

  let totalDocs = 0;
  const report = [];

  for (const info of cols) {
    const name = info.name;
    const scoll = sdb.collection(name);
    const dcoll = ddb.collection(name);

    const count = await scoll.countDocuments();
    if (DROP_TARGET) {
      const exists = await ddb.listCollections({ name }, { nameOnly: true }).hasNext();
      if (exists) await ddb.collection(name).drop();
    }

    const options = pick(info.options, COLLECTION_OPTION_KEYS);
    // Always create the collection (even if empty) so target schema matches source.
    try { await ddb.createCollection(name, options); } catch (e) {
      if (e.code !== 48) throw e; // 48 = NamespaceExists
    }

    // Copy documents in batches, preserving BSON types and _id values.
    if (count > 0) {
      const cursor = scoll.find({}).batchSize(BATCH_SIZE);
      let batch = [];
      let copied = 0;
      while (await cursor.hasNext()) {
        batch.push(await cursor.next());
        if (batch.length >= BATCH_SIZE) {
          await dcoll.insertMany(batch, { ordered: true });
          copied += batch.length;
          batch = [];
        }
      }
      if (batch.length) {
        await dcoll.insertMany(batch, { ordered: true });
        copied += batch.length;
      }
      if (copied !== count) throw new Error(`Count mismatch while copying ${name}: expected ${count}, copied ${copied}`);
    }

    // Copy indexes (skip the default _id index).
    const indexes = await scoll.listIndexes().toArray().catch(() => []);
    const toCreate = indexes
      .filter(ix => ix.name !== '_id_')
      .map(ix => ({ key: ix.key, name: ix.name, ...pick(ix, INDEX_OPTION_KEYS) }));
    if (toCreate.length) {
      await dcoll.createIndexes(toCreate);
    }

    totalDocs += count;
    report.push({ name, count, indexes: toCreate.length });
    console.log(`✔ ${name}: ${count} docs, ${toCreate.length} indexes`);
  }

  // Verify target counts
  console.log('\n--- verification ---');
  let ok = true;
  for (const r of report) {
    const n = await ddb.collection(r.name).countDocuments();
    if (n !== r.count) { ok = false; console.log(`✘ ${r.name}: source ${r.count} vs target ${n}`); }
  }
  console.log(ok ? `✅ All ${report.length} collections verified — ${totalDocs} documents total` : '❌ Verification failed');

  await src.close();
  await dst.close();
  if (!ok) process.exit(1);
}

main().catch(err => {
  console.error('❌ Migration failed:', err.message);
  process.exit(1);
});
