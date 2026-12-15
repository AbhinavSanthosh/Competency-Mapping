const mongoose = require('mongoose');

const OutboundEmailSchema = new mongoose.Schema(
  {
    to: { type: String, required: true, index: true },
    subject: { type: String, required: true },
    kind: { type: String, required: true, index: true },
    status: {
      type: String,
      enum: ['pending', 'sent', 'failed'],
      default: 'pending',
      index: true,
    },
    error: { type: String, default: null },
    attempts: { type: Number, default: 0 },
    provider: { type: String, default: null },
    payload: { type: Object, default: {} },
    sentAt: { type: Date, default: null },
  },
  { timestamps: true }
);

module.exports =
  mongoose.models.OutboundEmail ||
  mongoose.model('OutboundEmail', OutboundEmailSchema);
