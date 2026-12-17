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

const inFlightAiByAttempt = new Map();
const AI_CLAIM_STALE_MS = 2 * 60 * 1000;
const AI_WAIT_TIMEOUT_MS = 35000;

async function claimAiAnalysis(attemptId) {
  const staleBefore = new Date(Date.now() - AI_CLAIM_STALE_MS);
  return Result.findOneAndUpdate(
    {
      attemptId,
      aiStatus: 'pending',
      $or: [
        { aiStartedAt: null },
        { aiStartedAt: { $exists: false } },
        { aiStartedAt: { $lt: staleBefore } },
      ],
    },
    { $set: { aiStartedAt: new Date() } },
    { new: true }
  )
    .lean()
    .catch((err) => {
      console.error('Could not claim RIASEC AI analysis:', err.message || err);
      return null;
    });
}

function trackAiAnalysis(attemptId, task) {
  const key = String(attemptId);
  const existing = inFlightAiByAttempt.get(key);
  if (existing) return existing;
  const promise = Promise.resolve()
    .then(task)
    .finally(() => {
      if (inFlightAiByAttempt.get(key) === promise) {
        inFlightAiByAttempt.delete(key);
      }
    });
  inFlightAiByAttempt.set(key, promise);
  return promise;
}

async function runRiasecAiAnalysis(attemptId, payload) {
  const key = String(attemptId);
  return trackAiAnalysis(key, async () => {
    try {
      const aiAnalysis = await riasecAiAnalyzer.generateRiasecAiAnalysis({
        attemptId: key,
        payload,
      });

      if (aiAnalysis) {
        await Result.updateOne(
          { attemptId: key },
          {
            $set: {
              aiStatus: 'completed',
              aiAnalysis,
              aiCompletedAt: new Date(),
            },
          }
        );
      } else {
        // Only the process that owns the pending run may mark it failed; never
        // overwrite a completed narrative written by another instance.
        await Result.updateOne(
          { attemptId: key, aiStatus: 'pending' },
          {
            $set: {
              aiStatus: 'failed',
              aiAnalysis: null,
              aiCompletedAt: new Date(),
            },
          }
        );
      }
    } catch (err) {
      console.error('RIASEC AI analysis failed:', err.message || err);
      try {
        await Result.updateOne(
          { attemptId: key, aiStatus: 'pending' },
          {
            $set: {
              aiStatus: 'failed',
              aiAnalysis: null,
              aiCompletedAt: new Date(),
            },
          }
        );
      } catch (updateErr) {
        console.error('Could not persist RIASEC AI failure:', updateErr.message || updateErr);
      }
    }
  });
}

async function waitForRiasecAiCompletion(attemptId, timeoutMs = AI_WAIT_TIMEOUT_MS) {
  const key = String(attemptId);
  const inFlight = inFlightAiByAttempt.get(key);
  if (inFlight) {
    await inFlight.catch(() => {});
  }

  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const current = await Result.findOne({ attemptId: key }).select('aiStatus').lean();
    if (!current || current.aiStatus !== 'pending') return;
    if (Date.now() >= deadline) return;
    await new Promise((resolve) => setTimeout(resolve, 750));
  }
}

async function ensureRiasecAiAnalysis({ attemptId, payload, waitForAi }) {
  const key = String(attemptId);
  const inFlight = inFlightAiByAttempt.get(key);
  if (inFlight) {
    if (waitForAi) await inFlight.catch(() => {});
    return;
  }

  const claimed = await claimAiAnalysis(key);
  if (claimed) {
    const runPromise = runRiasecAiAnalysis(key, payload);
    if (waitForAi) {
      await runPromise.catch(() => {});
    } else {
      runPromise.catch((err) => {
        console.error(`Background RIASEC AI task failed for ${key}:`, err?.message || err);
      });
    }
    return;
  }

  // Another worker/process owns the in-flight AI call. When the caller needs
  // the completed narrative (e.g. report email), wait briefly for it.
  if (waitForAi) {
    await waitForRiasecAiCompletion(key);
  }
}

async function generateResultFromSurvey(surveyResponse, options = {}) {
  const { waitForAi = true } = options;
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

  // Build the deterministic RIASEC metadata before the upsert so the pending
  // Result document can be returned (and displayed) without waiting for AI.
  const riasecPayload = isRiasec
    ? buildRiasecAiPayload({ ctx, filteredFinalScores, answers, questions })
    : null;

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
          aiStartedAt: null,
          aiCompletedAt: null,
          aiAnalysis: null,
          endorsedStatementsByTopTrait: riasecPayload
            ? riasecPayload.endorsedStatementsByTopTrait
            : null,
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

  // If result already existed, return existing doc (or wait for an already
  // pending AI analysis when the caller explicitly needs the narrative).
  if (existing) {
    console.log(`♻️ Result already existed for attempt ${attemptId}`);

    if (isRiasec && riasecPayload && !existing.endorsedStatementsByTopTrait) {
      await Result.updateOne(
        { attemptId, endorsedStatementsByTopTrait: null },
        { $set: { endorsedStatementsByTopTrait: riasecPayload.endorsedStatementsByTopTrait } }
      ).catch(() => {});
      existing.endorsedStatementsByTopTrait = riasecPayload.endorsedStatementsByTopTrait;
    }

    if (isRiasec && existing.aiStatus === 'pending') {
      await ensureRiasecAiAnalysis({
        attemptId,
        payload: riasecPayload,
        waitForAi,
      });
      if (waitForAi) {
        return (await Result.findOne({ attemptId })) || existing;
      }
    }

    return existing;
  }

  // If new result was created: resultUpsert is null → fetch inserted doc
  const createdResult = await Result.findOne({ attemptId });

  // update SurveyResponse with scores
  await SurveyResponse.updateOne(
    { _id: new mongoose.Types.ObjectId(attemptId) },
    { $set: { scores: filteredFinalScores, advanced: ctx } }
  );

  if (isRiasec) {
    await ensureRiasecAiAnalysis({
      attemptId,
      payload: riasecPayload,
      waitForAi,
    });

    const finalResult = (await Result.findOne({ attemptId })) || createdResult;
    console.log(`✅ Result generated for ${username} (${surveyId})`);
    return finalResult;
  }

  console.log(`✅ Result generated for ${username} (${surveyId})`);
  return createdResult;
}

module.exports = { generateResultFromSurvey };
