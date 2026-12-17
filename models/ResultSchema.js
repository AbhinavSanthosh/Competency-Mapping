const mongoose = require('mongoose');

const traitBreakdownSchema = new mongoose.Schema({
  trait: String,
  description: String,
  score: String
});

const ResultSchema = new mongoose.Schema({
  surveyId: { type: String, ref: 'Test', required: true },
  userId: { type: String, ref: 'User', required: true },
  user_id: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    default: null,
    index: true,
  },
  attemptId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'SurveyResponse',
    required: true,
    unique: true,
  },
  overallSummary: String,
  traitBreakdown: [traitBreakdownSchema],
  finalScores: { type: mongoose.Schema.Types.Mixed, default: {} },
  advanced: { type: mongoose.Schema.Types.Mixed, default: {} },
  aiStatus: {
    type: String,
    enum: ['pending', 'completed', 'failed', 'not_applicable'],
    default: 'not_applicable',
  },
  aiStartedAt: { type: Date, default: null },
  aiCompletedAt: { type: Date, default: null },
  aiAnalysis: { type: mongoose.Schema.Types.Mixed, default: null },
  endorsedStatementsByTopTrait: { type: mongoose.Schema.Types.Mixed, default: null },
  generatedAt: { type: Date, default: Date.now }
});

module.exports = mongoose.models.Result || mongoose.model('Result', ResultSchema);
