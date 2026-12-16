// Idempotent upgrade for the RIASEC (2CF5A30) scoring/AI pipeline.
// Usage: node scripts/upgrade-riasec-pipeline.js
require('dotenv').config({ quiet: true });
const mongoose = require('mongoose');
const Test = require('../models/TestsSchema');
const Question = require('../models/questionsSchema');
const Result = require('../models/ResultSchema');
const SurveyResponse = require('../models/suvey-response');
const scoringActions = require('../utils/scoringActions');
const { RIASEC_SURVEY_ID, computeTraitPercent } = require('../utils/riasecProfile');

async function main() {
  await mongoose.connect(process.env.MONGO_URI);

  const test = await Test.findOne({ surveyId: RIASEC_SURVEY_ID }).lean();
  if (!test) throw new Error(`RIASEC test not found: ${RIASEC_SURVEY_ID}`);

  const steps = Array.isArray(test.steps) ? [...test.steps] : [];
  if (!steps.length || steps[steps.length - 1].action !== 'compute_percentages') {
    const withoutExisting = steps.filter((step) => step.action !== 'compute_percentages');
    withoutExisting.push({ action: 'compute_percentages' });
    await Test.updateOne(
      { surveyId: RIASEC_SURVEY_ID },
      { $set: { steps: withoutExisting } }
    );
    console.log('Updated RIASEC test steps ->', withoutExisting.map((s) => s.action).join(' -> '));
  } else {
    console.log('RIASEC test steps already include compute_percentages.');
  }

  const resultsCollection = mongoose.connection.collection('results');
  try {
    const indexName = await resultsCollection.createIndex(
      { attemptId: 1 },
      { unique: true, name: 'attemptId_1' }
    );
    console.log('Ensured unique results.attemptId index:', indexName);
  } catch (err) {
    console.error('Could not create unique results.attemptId index:', err.message || err);
    throw err;
  }

  const questions = await Question.find({ surveyId: RIASEC_SURVEY_ID }).lean();
  const baseCtx = scoringActions.compute_raw_scores({}, {}, test, [], questions);
  const maxPerTrait = baseCtx.maxPerTrait || {};

  const results = await Result.find({ surveyId: RIASEC_SURVEY_ID }).lean();
  let backfilled = 0;
  for (const result of results) {
    const currentMax = result.advanced && result.advanced.maxPerTrait;
    if (currentMax && typeof currentMax === 'object' && Object.keys(currentMax).length) continue;

    const finalScores = {};
    const percentages = {};
    for (const item of result.traitBreakdown || []) {
      const numeric = Number(item.score);
      if (!Number.isFinite(numeric)) continue;
      finalScores[item.trait] = numeric;
      const max = Number(maxPerTrait[item.trait]) > 0 ? Number(maxPerTrait[item.trait]) : 100;
      percentages[item.trait] = computeTraitPercent(numeric, max);
    }

    const update = {
      $set: {
        finalScores,
        advanced: {
          ...(result.advanced || {}),
          maxPerTrait,
          percentages,
        },
        aiStatus: result.aiStatus || 'not_applicable',
        aiAnalysis: result.aiAnalysis || null,
      },
    };
    await Result.updateOne({ _id: result._id }, update);
    backfilled += 1;
  }

  console.log(`Backfilled deterministic score metadata for ${backfilled} existing RIASEC result(s).`);
  console.log(`SurveyResponses for RIASEC: ${await SurveyResponse.countDocuments({ surveyId: RIASEC_SURVEY_ID })}`);
  await mongoose.disconnect();
}

main().catch(async (err) => {
  console.error('Upgrade failed:', err);
  try { await mongoose.disconnect(); } catch {}
  process.exit(1);
});
