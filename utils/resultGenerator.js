// generateResultFromSurvey.js
const Question = require('../models/questionsSchema');
const Result = require('../models/ResultSchema');
const Test = require('../models/TestsSchema');
const SurveyResponse = require('../models/suvey-response');
const mongoose = require('mongoose');
const scoringActions = require('./scoringActions');
const riasecAiAnalyzer = require('../services/riasecAiAnalyzer');
const {
  RIASEC_SURVEY_ID,
  sortTraitsByPercent,
  deriveProfileMetadata,
  computeTraitPercent,
  buildEndorsedStatementsByTopTrait,
} = require('./riasecProfile');

let resultAttemptIndexPromise = null;

async function ensureUniqueAttemptIndex() {
  if (!Result.collection || typeof Result.collection.createIndex !== 'function') return;
  if (!resultAttemptIndexPromise) {
    resultAttemptIndexPromise = Result.collection
      .createIndex({ attemptId: 1 }, { unique: true, name: 'attemptId_1' })
      .catch((err) => {
        // Allow a later process/call to retry index creation if it failed.
        resultAttemptIndexPromise = null;
        console.error('Could not ensure unique attemptId index:', err.message || err);
      });
  }
  await resultAttemptIndexPromise;
}

function toCamel(str) {
  if (!str || typeof str !== 'string') return str;
  return str.replace(/([-_][a-z])/g, group =>
    group.toUpperCase().replace('-', '').replace('_', '')
  );
}

function buildRiasecAiPayload({ ctx, filteredFinalScores, answers, questions }) {
  const maxPerTrait = ctx.maxPerTrait || {};

  const traits = Object.entries(filteredFinalScores).map(([trait, rawValue]) => {
    const numericRaw = Number(rawValue);
    const rawScore = Number.isFinite(numericRaw) ? numericRaw : 0;
    const configuredMax = Number(maxPerTrait[trait]);
    const maxScore = Number.isFinite(configuredMax) && configuredMax > 0 ? configuredMax : 100;
    const percent =
      ctx.percentages && Number.isFinite(Number(ctx.percentages[trait]))
        ? Number(ctx.percentages[trait])
        : computeTraitPercent(rawScore, maxScore);
    return { trait, rawScore, maxScore, percent };
  });

  const sortedTraits = sortTraitsByPercent(traits);
  const { hollandCode, isFlatProfile, hasTieAtCutoff } = deriveProfileMetadata(sortedTraits);
  const topTraits = sortedTraits.slice(0, 3).map((item) => item.trait);

  return {
    hollandCode,
    isFlatProfile,
    hasTieAtCutoff,
    traits: sortedTraits,
    endorsedStatementsByTopTrait: buildEndorsedStatementsByTopTrait(
      answers,
      questions,
      topTraits
    ),
  };
}

async function generateResultFromSurvey(surveyResponse) {
  if (!surveyResponse) throw new Error('Missing surveyResponse');

  // normalize answers
  let answers = surveyResponse.answers;
  if (!answers) answers = [];
  else if (!Array.isArray(answers) && typeof answers === 'object') {
    answers = Object.values(answers);
  }

  const { surveyId, username, _id: attemptId } = surveyResponse;
  if (!surveyId || !username) throw new Error('Missing surveyId or username');

  // Load test + questions
  const test = await Test.findOne({ surveyId }).lean();
  if (!test) {
    throw new Error(
      `No test found for surveyId: ${surveyId} in database "${mongoose.connection.name}"`
    );
  }

  const questions = await Question.find({ surveyId }).lean();
  if (!questions.length) throw new Error(`No questions found for surveyId: ${surveyId}`);

  // Convert constants
  let constants = {};
  if (test.categoryConstants instanceof Map) constants = Object.fromEntries(test.categoryConstants);
  else if (typeof test.categoryConstants?.toObject === 'function')
    constants = test.categoryConstants.toObject();
  else if (typeof test.categoryConstants === 'object' && test.categoryConstants !== null)
    constants = { ...test.categoryConstants };

  // default scoring pipeline
  const defaultSteps = [
    { action: "compute_raw_scores" },
    { action: (String(test.scoringMethod || '').toLowerCase() === 'sum') ? "sum_traits" : "avg_traits" },
    { action: "add_constants", constants }
  ];

  const steps =
    Array.isArray(test.steps) && test.steps.length ? test.steps : defaultSteps;

  let ctx = {};

  // execute scoring pipeline
  for (const step of steps) {
    const actionName = step.action;
    const fn =
      scoringActions[actionName] ||
      scoringActions[toCamel(actionName)] ||
      scoringActions[actionName?.toLowerCase()];

    if (typeof fn !== 'function') throw new Error(`Unknown scoring action: ${actionName}`);

    ctx = await fn(ctx, step, test, answers, questions) || ctx;
  }

  // ---- Collect final scores ----
  let finalScores = {};
  const containers = [
    "final",
    "summed",
    "averaged",
    "formulaResults",
    "percentile",
    "z",
    "total"
  ];

  for (const key of containers) {
    if (ctx[key] !== undefined) {
      if (typeof ctx[key] === "object" && !Array.isArray(ctx[key])) {
        finalScores = { ...finalScores, ...ctx[key] };
      } else {
        finalScores[key] = ctx[key];
      }
    }
  }

  // FILTER technical / object values
  const filteredFinalScores = {};
  for (const [trait, value] of Object.entries(finalScores)) {
    if (["modes", "quadrants", "dominant"].includes(trait)) continue;
    if (typeof value === "object" && value !== null) continue;
    filteredFinalScores[trait] = value;
  }

  const traitBreakdown = Object.entries(filteredFinalScores).map(([trait, finalScore]) => {
    const raw = ctx.rawScores?.[trait] ?? null;
    const constant = constants?.[trait] ?? 0;

    let description = `Final score for ${trait}: ${finalScore}`;
    let parts = [];
    if (raw !== null) parts.push(`raw ${raw}`);
    if (constant !== 0) parts.push(`constant ${constant}`);
    if (parts.length) description += ` (${parts.join(" + ")} = ${finalScore})`;

    return {
      trait,
      score: String(finalScore),
      description
    };
  });

  const summary = Object.entries(finalScores).map(([t, s]) => `${t}: ${s}`).join(', ');
  const isRiasec = String(surveyId) === RIASEC_SURVEY_ID;

  // ---------------------------
  // ⭐ UPSERT-ONLY (PREVENT DUPLICATES REGARDLESS OF CLUSTER SIZE)
  // The unique attemptId index + insert-winner check guarantees that only the
  // process that actually creates the Result may invoke the AI analyzer.
  // ---------------------------
  await ensureUniqueAttemptIndex();

  let existing = null;
  try {
    existing = await Result.findOneAndUpdate(
      { attemptId },
      {
        $setOnInsert: {
          surveyId,
          userId: username,
          user_id: surveyResponse.user_id || null,
          attemptId,
          overallSummary: summary,
          traitBreakdown,
          finalScores: filteredFinalScores,
          advanced: ctx,
          aiStatus: isRiasec ? "pending" : "not_applicable",
          aiAnalysis: null
        }
      },
      { new: false, upsert: true } // new:false gives old doc if existed
    );
  } catch (err) {
    // A concurrent call may win the unique-index race between our check and
    // insert. In that case treat the existing document as the winner's result.
    if (err && err.code === 11000) {
      existing = await Result.findOne({ attemptId });
      if (!existing) throw err;
    } else {
      throw err;
    }
  }

  // If result already existed, return existing doc without calling OpenAI.
  if (existing) {
    console.log(`♻️ Result already existed for attempt ${attemptId}`);
    return existing;
  }

  // If new result was created: resultUpsert is null → fetch inserted doc
  const createdResult = await Result.findOne({ attemptId });

  // update SurveyResponse with scores
  await SurveyResponse.updateOne(
    { _id: new mongoose.Types.ObjectId(attemptId) },
    { $set: { scores: filteredFinalScores, advanced: ctx } }
  );

  let finalResult = createdResult;

  if (isRiasec) {
    const payload = buildRiasecAiPayload({
      ctx,
      filteredFinalScores,
      answers,
      questions,
    });

    let aiAnalysis = null;
    try {
      aiAnalysis = await riasecAiAnalyzer.generateRiasecAiAnalysis({
        attemptId: String(attemptId),
        payload,
      });
    } catch (err) {
      console.error('RIASEC AI analysis failed:', err.message || err);
    }

    try {
      if (aiAnalysis) {
        await Result.updateOne(
          { attemptId },
          { $set: { aiStatus: "completed", aiAnalysis } }
        );
      } else {
        await Result.updateOne(
          { attemptId },
          { $set: { aiStatus: "failed", aiAnalysis: null } }
        );
      }
    } catch (err) {
      console.error('Could not persist RIASEC AI analysis:', err.message || err);
    }

    finalResult = (await Result.findOne({ attemptId })) || createdResult;
  }

  console.log(`✅ Result generated for ${username} (${surveyId})`);
  return finalResult;
}

module.exports = { generateResultFromSurvey };
