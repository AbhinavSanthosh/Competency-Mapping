const mongoose = require('mongoose');

const PasswordTokenSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    tokenHash: { type: String, required: true, unique: true, index: true },
    purpose: {
      type: String,
      enum: ['set_password', 'login'],
      required: true,
    },
    expiresAt: { type: Date, required: true, index: true },
    usedAt: { type: Date, default: null },
  },
  { timestamps: true }
);

module.exports =
  mongoose.models.PasswordToken ||
  mongoose.model('PasswordToken', PasswordTokenSchema);
