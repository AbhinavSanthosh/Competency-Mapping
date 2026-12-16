const mongoose = require('mongoose');

const userSchema = new mongoose.Schema(
  {
    username: { type: String, required: true, unique: true, index: true },

    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
      match: [/^\S+@\S+\.\S+$/, "Invalid email format"]
    },

    // null until the user sets a password via an emailed link
    passwordHash: { type: String, default: null },

    // profile fields
    name: { type: String, required: true },
    class: { type: String, required: true },
    section: { type: String, default: null },
    rollNo: { type: Number, default: null },
    phone: { type: String, default: null },

    emailVerified: { type: Boolean, default: false },

    // bumped to revoke every previously issued session token
    tokenVersion: { type: Number, default: 0 },

    // security fields
    failedLoginAttempts: { type: Number, default: 0 },
    lockUntil: { type: Date, default: null },

    // roles
    roles: { type: [String], default: ['student'] },

    // Date of Birth
    dob: { type: Date, default: null },

    // OTP fields (legacy flow)
    resetOtp: { type: String, default: null },
    resetOtpExpiresAt: { type: Date, default: null },
  },
  { timestamps: true }
);

module.exports = mongoose.models.User || mongoose.model('User', userSchema);
