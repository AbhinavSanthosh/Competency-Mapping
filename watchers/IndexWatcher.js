// watchers/testIndexWatcher.js
const mongoose = require("mongoose");
const Test = require("../models/TestsSchema");
const Question = require("../models/questionsSchema");
const indexQueue = require("../queues/indexQueue");
const { redisClient } = require("../database/redis");

const INDEX_COLLECTION = "test_index";

async function invalidateTestCache(surveyId) {
  try {
    await redisClient.del("tests:all:v1");
    if (surveyId) await redisClient.del(`tests:single:${surveyId}:v1`);
  } catch (err) {
    console.error("⚠️ Cache invalidation failed:", err.message);
  }
}

async function buildSingleTestIndex(surveyId) {
  try {
    // Normalize ObjectId/string
    let idQuery = surveyId;
    if (mongoose.isValidObjectId(surveyId)) {
      idQuery = new mongoose.Types.ObjectId(surveyId);
    }

    // Try both surveyId and _id
    const test =
      (await Test.findOne({ surveyId: idQuery })) ||
      (await Test.findById(idQuery));

    if (!test) {
      console.warn(`⚠️ Test not found for ${surveyId}`);
      return;
    }

    const questions = await Question.find({ surveyId: test.surveyId })
      .sort({ testIndex: 1 })
      .lean();

    const testIndexDoc = {
      surveyId: test.surveyId,
      name: test.name,
      type: test.type || "psychological",
      description: test.description,
      categories: test.categories,
      totalQuestions: test.totalQuestions,
      scoringMethod: test.scoringMethod,
      duration: test.duration || "8 min",
      level: test.level || "Intermediate",
      recommended: typeof test.recommended === "boolean" ? test.recommended : true,
      questions,
      updatedAt: new Date()
    };

    await mongoose.connection
      .collection(INDEX_COLLECTION)
      .updateOne(
        { surveyId: test.surveyId },
        { $set: testIndexDoc },
        { upsert: true }
      );

    await invalidateTestCache(test.surveyId);

    console.log(`✅ Indexed: ${test.name}`);
  } catch (err) {
    console.error("❌ Index build error:", err.message);
  }
}

async function buildAllTestIndexes() {
  try {
    const tests = await Test.find({});

    for (const t of tests) {
      if (t.surveyId) {
        try {
          await indexQueue.add("buildIndex", { surveyId: t.surveyId.toString() });
        } catch (err) {
          console.error(`❌ Failed to queue index job for ${t.surveyId}:`, err.message);
        }
      }
    }

    console.log("🏗 All test indexes queued.");
  } catch (err) {
    console.error("❌ buildAllTestIndexes:", err.message);
  }
}

async function startTestIndexWatcher() {
  try {
    if (mongoose.connection.readyState === 0) {
      await mongoose.connect(process.env.MONGO_URI);
      console.log("✅ Mongo Connected (IndexWatcher)");
    }

    await buildAllTestIndexes();

    watchModel(Test, "Test");
    watchModel(Question, "Question");

    console.log("👀 Watching Test & Questions…");
  } catch (err) {
    console.error("❌ startTestIndexWatcher:", err.message);
  }
}

// Attach a change stream with error handling so transient stream errors
// (e.g. primary step-down) reconnect instead of crashing the worker.
function watchModel(Model, label) {
  let retryTimer = null;

  function scheduleReconnect() {
    if (retryTimer) return;
    retryTimer = setTimeout(() => {
      retryTimer = null;
      attach();
    }, 3000);
  }

  function attach() {
    let stream;
    try {
      stream = Model.watch();
    } catch (err) {
      console.error(`❌ ${label} watch failed:`, err.message);
      scheduleReconnect();
      return;
    }

    stream.on("change", (change) => {
      const surveyId = change.fullDocument?.surveyId;
      if (!surveyId) return;

      indexQueue
        .add("buildIndex", { surveyId: surveyId.toString() })
        .catch((err) => console.error(`❌ Failed to queue index job for ${surveyId}:`, err.message));
    });

    stream.on("error", (err) => {
      console.error(`⚠️ ${label} ChangeStream error:`, err.message);
      try {
        stream.close();
      } catch (_) {}
      scheduleReconnect();
    });
  }

  attach();
}

module.exports = {
  startTestIndexWatcher,
  buildSingleTestIndex,
  buildAllTestIndexes
};
