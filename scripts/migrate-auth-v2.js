require('dotenv').config();
const mongoose = require('mongoose');

const User = require('../models/Login');
const Result = require('../models/ResultSchema');
const SurveyResponse = require('../models/suvey-response');
const PasswordToken = require('../models/PasswordToken');
const OutboundEmail = require('../models/OutboundEmail');

async function run() {
  const uri = process.env.MONGO_URI;
  if (!uri) throw new Error('MONGO_URI is not set');

  await mongoose.connect(uri);
  console.log('Connected to MongoDB');

  const users = await User.find({}).select('_id username email passwordHash').lean();
  console.log(`Users found: ${users.length}`);

  const verified = await User.updateMany(
    { passwordHash: { $ne: null }, emailVerified: { $ne: true } },
    { $set: { emailVerified: true } }
  );
  console.log(`Marked ${verified.modifiedCount} existing password users as verified`);

  const phoneNull = await User.updateMany(
    { phone: { $exists: false } },
    { $set: { phone: null } }
  );
  console.log(`Backfilled phone=null on ${phoneNull.modifiedCount} users`);

  let linkedResults = 0;
  let linkedAttempts = 0;

  for (const user of users) {
    const keys = [user.username, user.email].filter(Boolean);
    const r = await Result.updateMany(
      { userId: { $in: keys }, user_id: null },
      { $set: { user_id: user._id } }
    );
    linkedResults += r.modifiedCount;

    const a = await SurveyResponse.updateMany(
      { username: { $in: keys }, user_id: null },
      { $set: { user_id: user._id } }
    );
    linkedAttempts += a.modifiedCount;
  }

  console.log(`Linked user_id on ${linkedResults} results and ${linkedAttempts} attempts`);

  await Promise.all([
    User.createIndexes(),
    PasswordToken.createIndexes(),
    OutboundEmail.createIndexes(),
    Result.createIndexes(),
    SurveyResponse.createIndexes(),
  ]);

  console.log('Indexes ensured');
  await mongoose.disconnect();
}

run().catch(async (err) => {
  console.error('Migration failed:', err.message || err);
  try {
    await mongoose.disconnect();
  } catch {}
  process.exit(1);
});
