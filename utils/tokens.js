const crypto = require('crypto');
const PasswordToken = require('../models/PasswordToken');

const TOKEN_TTL_MS = 24 * 60 * 60 * 1000;

function hashToken(raw) {
  return crypto.createHash('sha256').update(String(raw)).digest('hex');
}

async function createToken(userId, purpose) {
  const raw = crypto.randomBytes(32).toString('hex');
  await PasswordToken.create({
    userId,
    tokenHash: hashToken(raw),
    purpose,
    expiresAt: new Date(Date.now() + TOKEN_TTL_MS),
  });
  return raw;
}

async function consumeToken(raw, purpose) {
  if (!raw) return null;
  return PasswordToken.findOneAndUpdate(
    {
      tokenHash: hashToken(raw),
      purpose,
      usedAt: null,
      expiresAt: { $gt: new Date() },
    },
    { $set: { usedAt: new Date() } },
    { new: true }
  );
}

module.exports = { TOKEN_TTL_MS, hashToken, createToken, consumeToken };
