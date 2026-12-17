// Creates (or resets) the platform admin account and prints a one-time
// generated password. Run from the backend directory:
//   node scripts/create-admin.js
require('dotenv').config({ quiet: true });

const crypto = require('crypto');
const mongoose = require('mongoose');
const User = require('../models/Login');
const { hashPassword } = require('../utils/password');

const ADMIN_EMAIL = 'admin@capskengeri.com';

function generatePassword(length = 18) {
  const alphabet =
    'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!#$%';
  const bytes = crypto.randomBytes(length);
  let out = '';
  for (let i = 0; i < length; i += 1) {
    out += alphabet[bytes[i] % alphabet.length];
  }
  return out;
}

(async () => {
  if (!process.env.MONGO_URI) {
    console.error('MONGO_URI is missing from .env');
    process.exit(1);
  }

  await mongoose.connect(process.env.MONGO_URI);

  const password = generatePassword();
  const passwordHash = await hashPassword(password);

  const existing = await User.findOne({ email: ADMIN_EMAIL });
  if (existing) {
    existing.passwordHash = passwordHash;
    existing.roles = ['admin'];
    existing.emailVerified = true;
    if (!existing.name) existing.name = 'Administrator';
    if (!existing.class) existing.class = 'Admin';
    await existing.save();
  } else {
    await User.create({
      username: ADMIN_EMAIL,
      email: ADMIN_EMAIL,
      name: 'Administrator',
      class: 'Admin',
      passwordHash,
      emailVerified: true,
      roles: ['admin'],
    });
  }

  console.log('==============================================================');
  console.log('Admin account ready');
  console.log('  Email    : ' + ADMIN_EMAIL);
  console.log('  Password : ' + password);
  console.log('  URL      : /admin');
  console.log('==============================================================');
  console.log('Save this password now — it is generated fresh on each run.');

  await mongoose.disconnect();
  process.exit(0);
})().catch((err) => {
  console.error('Failed to create admin:', err && err.stack ? err.stack : err);
  process.exit(1);
});
