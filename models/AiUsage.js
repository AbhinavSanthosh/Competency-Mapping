const mongoose = require('mongoose');

// Lightweight audit trail for each OpenAI RIASEC analysis call so the admin
// panel can surface AI usage (calls, tokens, cache hit rate, failures).
const AiUsageSchema = new mongoose.Schema(
  {
    attemptId: { type: String, default: null, index: true },
    model: { type: String, default: null },
    reasoningEffort: { type: String, default: null },
    promptTokens: { type: Number, default: 0 },
    cachedTokens: { type: Number, default: 0 },
    cacheHitRatePct: { type: Number, default: 0 },
    completionTokens: { type: Number, default: 0 },
    reasoningTokens: { type: Number, default: 0 },
    durationMs: { type: Number, default: 0 },
    ok: { type: Boolean, default: true },
    error: { type: String, default: null },
    status: { type: Number, default: null },
  },
  { timestamps: true }
);

module.exports =
  mongoose.models.AiUsage || mongoose.model('AiUsage', AiUsageSchema);
