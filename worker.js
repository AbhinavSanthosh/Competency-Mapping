// worker.js
require("dotenv").config();
const mongoose = require("mongoose");

// Watchers
const { startSurveyResponseWatcher } = require("./watchers/resultWatcher");
const { startTestIndexWatcher, buildSingleTestIndex } = require("./watchers/IndexWatcher");

// BullMQ queues
const resultQueue = require("./queues/resultQueue");
const indexQueue = require("./queues/indexQueue");
const emailQueue = require("./queues/emailQueue");

// Models / Utils
const SurveyResponse = require("./models/suvey-response");
const { generateResultFromSurvey } = require("./utils/resultGenerator");
const { sendReportEmailForAttempt } = require("./utils/reportMailer");

// BullMQ Worker
const { Worker } = require("bullmq");
const { redisConfig } = require("./database/redis");

// -----------------------------------------
// ✔ SINGLE Redis connection used everywhere
// -----------------------------------------
const redisConnection = {
  ...redisConfig,
  maxRetriesPerRequest: null,
  enableReadyCheck: false,
};

console.log("🔗 Redis connected for workers:", {
  host: redisConnection.host,
  port: redisConnection.port,
});


// ===================================================
// 🟩 RESULT WORKER — consumes resultQueue jobs only
// ===================================================
const resultWorker = new Worker(
  "resultQueue",
  async (job) => {
    const attemptId = job.data.attemptId;
    console.log(`⚙️ Processing result job: ${attemptId}`);

    const doc = await SurveyResponse.findById(attemptId).lean();
    if (!doc) {
      console.log(`❌ No SurveyResponse found: ${attemptId}`);
      return;
    }

    await generateResultFromSurvey(doc);
    console.log(`✅ Result generated for: ${attemptId}`);

    try {
      await emailQueue.add(
        "reportEmail",
        { attemptId: String(attemptId) },
        {
          attempts: 3,
          backoff: { type: "exponential", delay: 5000 },
          removeOnComplete: 100,
          removeOnFail: 200,
        }
      );
    } catch (err) {
      console.error("❌ Could not queue report email:", err.message);
    }
  },
  { connection: redisConnection }
);

resultWorker.on("failed", (job, err) => {
  console.error(`Result job failed (${job && job.data && job.data.attemptId}):`, err && err.stack ? err.stack : err);
});


// ===================================================
// 📧 EMAIL WORKER — consumes emailQueue jobs
// ===================================================
const emailWorker = new Worker(
  "emailQueue",
  async (job) => {
    const attemptId = job.data.attemptId;
    console.log(`📧 Processing report email: ${attemptId}`);

    const outcome = await sendReportEmailForAttempt(attemptId);
    if (!outcome.ok) {
      if (outcome.status === 'failed') {
        // Transient delivery failure: throw so BullMQ retries with backoff.
        throw new Error(`Report email delivery failed for ${attemptId}`);
      }
      console.log(`⚠️ Report email not sent (${outcome.reason || outcome.status || "unknown"}): ${attemptId}`);
    }
  },
  { connection: redisConnection }
);

emailWorker.on("failed", (job, err) => {
  console.error(`Email job failed (${job && job.data && job.data.attemptId}):`, err && err.stack ? err.stack : err);
});


// ===================================================
// 🟦 INDEX WORKER — consumes indexQueue jobs only
// ===================================================
new Worker(
  "indexQueue",
  async (job) => {
    const surveyId = job.data.surveyId;
    console.log(`⚙️ Processing index job: ${surveyId}`);

    await buildSingleTestIndex(surveyId);

    console.log(`✅ Indexed: ${surveyId}`);
  },
  { connection: redisConnection }
);


// ===================================================
// 🚀 START WATCHERS
// ===================================================
(async () => {
  try {
    console.log("🚀 Worker starting…");

    await startSurveyResponseWatcher();  // listens → adds jobs → queue only
    await startTestIndexWatcher();       // listens → adds jobs → queue only

    console.log("✅ Worker initialized successfully");
  } catch (err) {
    console.error("❌ Worker startup error:", err);
  }
})();
