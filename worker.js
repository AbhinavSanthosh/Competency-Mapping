// worker.js
require("dotenv").config();
const http = require("http");

// Watchers
const { startSurveyResponseWatcher } = require("./watchers/resultWatcher");
const { startTestIndexWatcher, buildSingleTestIndex } = require("./watchers/IndexWatcher");

// BullMQ queues
const { AUTH_EMAIL_QUEUE, enqueueReportEmail } = require("./queues/emailJobs");

// Models / Utils
const SurveyResponse = require("./models/suvey-response");
const { generateResultFromSurvey } = require("./utils/resultGenerator");
const { sendReportEmailForAttempt } = require("./utils/reportMailer");
const { retryOutbound } = require("./utils/mailer");
const { createEmailProcessors } = require("./utils/emailProcessors");

// BullMQ Worker
const { Worker } = require("bullmq");
const { redisConfig } = require("./database/redis");

// -----------------------------------------
// 🩺 HEALTH SERVER (used by Coolify)
// -----------------------------------------
const healthPort = Number(process.env.WORKER_PORT || process.env.PORT || 3050);
const healthServer = http.createServer((req, res) => {
  if (req.url === "/" || req.url === "/health" || req.url === "/metrics") {
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ status: "ok" }));
    return;
  }
  res.writeHead(404, { "Content-Type": "application/json" });
  res.end(JSON.stringify({ status: "not_found" }));
});

healthServer.listen(healthPort, "0.0.0.0", () => {
  console.log(`🩺 Worker health server listening on ${healthPort}`);
});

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
    console.log(`�o. Result generated for: ${attemptId}`);

    await enqueueReportEmail(attemptId);
  },
  { connection: redisConnection }
);

resultWorker.on("failed", (job, err) => {
  console.error(`Result job failed (${job && job.data && job.data.attemptId}):`, err && err.stack ? err.stack : err);
});


// ===================================================
// dYYc EMAIL WORKER �?" consumes emailQueue jobs
// ===================================================
const { processReport, processAuth } = createEmailProcessors({
  sendReportEmailForAttempt,
  retryOutbound,
});
const emailWorker = new Worker("emailQueue", processReport, { connection: redisConnection });
const authEmailWorker = new Worker(AUTH_EMAIL_QUEUE, processAuth, { connection: redisConnection });

for (const worker of [emailWorker, authEmailWorker]) {
  worker.on("failed", (job, error) => {
    console.error(`Email job failed (${worker.name}, ${job?.id}):`, error.message);
  });
  worker.on("error", (error) => {
    console.error(`Email worker error (${worker.name}):`, error.message);
  });
}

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
