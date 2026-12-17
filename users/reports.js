const express = require('express');
const mongoose = require('mongoose');

const Result = require('../models/ResultSchema');
const SurveyResponse = require('../models/suvey-response');
const Test = require('../models/TestsSchema');
const Question = require('../models/questionsSchema');
const User = require('../models/Login');
const { generateResultFromSurvey } = require('../utils/resultGenerator');
const { buildReport, scoreTraits, scoreLine } = require('../utils/report');
const {
  RIASEC_SURVEY_ID,
  buildEndorsedStatementsByTopTrait,
} = require('../utils/riasecProfile');
const { generateReportPdf } = require('../utils/reportPdf');
const { sendMailLogged } = require('../utils/mailer');
const { reportEmail } = require('../utils/emailTemplates');
const { createUserRateLimiter, getRateLimitConfig } = require('../utils/userRateLimit');

const router = express.Router();
const rateLimitConfig = getRateLimitConfig();
const attemptsReadLimiter = createUserRateLimiter({
  prefix: 'user:rl:attempts:read',
  ...rateLimitConfig.attemptsRead,
});
const reportEmailLimiter = createUserRateLimiter({
  prefix: 'user:rl:attempts:email',
  ...rateLimitConfig.reportEmail,
});
const APP_BASE_URL = () => (process.env.APP_BASE_URL || 'http://localhost:4000').replace(/\/+$/, '');

function currentUser(req) {
  return req.user || {};
}

function userIdMatches(result, user) {
  if (!result || !user) return false;
  const sessionId = user.sub || user.id;
  if (sessionId && result.user_id && String(result.user_id) === String(sessionId)) return true;
  if (user.email && result.userId === user.email) return true;
  if (user.username && result.userId === user.username) return true;
  return false;
}

function surveyOwnedBy(survey, user) {
  if (!survey || !user) return false;
  const sessionId = user.sub || user.id;
  if (sessionId && survey.user_id && String(survey.user_id) === String(sessionId)) return true;
  if (user.email && survey.username === user.email) return true;
  if (user.username && survey.username === user.username) return true;
  return false;
}

async function loadOwnedResult(req, attemptId) {
  if (!mongoose.Types.ObjectId.isValid(attemptId)) return null;
  const user = currentUser(req);
  let result = await Result.findOne({ attemptId }).lean();
  if (result) return userIdMatches(result, user) ? result : null;

  // The worker generates results asynchronously. If it hasn't caught up yet
  // (or the queue is delayed), generate the report on demand for its owner.
  const response = await SurveyResponse.findById(attemptId).lean();
  if (!response || !surveyOwnedBy(response, user)) return null;

  try {
    // Deterministic scores are ready immediately; let RIASEC AI analysis
    // continue in the background so this request never blocks on the LLM.
    await generateResultFromSurvey(response, { waitForAi: false });
  } catch (err) {
    console.error('On-demand result generation failed:', err.message || err);
  }

  result = await Result.findOne({ attemptId }).lean();
  return result && userIdMatches(result, user) ? result : null;
}

async function ensurePendingResults(user, sessionObjectIds) {
  const ors = [];
  if (sessionObjectIds.length) ors.push({ user_id: { $in: sessionObjectIds } });
  if (user.email) ors.push({ username: user.email });
  if (user.username) ors.push({ username: user.username });
  if (!ors.length) return;

  try {
    const responses = await SurveyResponse.find({ $or: ors })
      .sort({ completedAt: -1 })
      .limit(5)
      .select('_id')
      .lean();
    if (!responses.length) return;

    const ids = responses.map((response) => response._id);
    const existing = await Result.find({ attemptId: { $in: ids } }).select('attemptId').lean();
    const existingIds = new Set(existing.map((result) => String(result.attemptId)));

    const missing = responses.filter((response) => !existingIds.has(String(response._id))).slice(0, 2);
    for (const item of missing) {
      const response = await SurveyResponse.findById(item._id).lean();
      if (!response) continue;
      try {
        await generateResultFromSurvey(response, { waitForAi: false });
      } catch (err) {
        console.error('On-demand result generation failed for list:', err.message || err);
      }
    }
  } catch (err) {
    console.error('Pending result check failed:', err.message || err);
  }
}

function listScore(result) {
  const traits = scoreTraits(result);
  return Math.round(traits.reduce((sum, item) => sum + item.score, 0));
}

router.get('/', attemptsReadLimiter, async (req, res) => {
  try {
    const user = currentUser(req);
    const sessionId = user.sub || user.id;
    const ids = [];
    if (sessionId && mongoose.Types.ObjectId.isValid(sessionId)) {
      ids.push(new mongoose.Types.ObjectId(sessionId));
    }

    const ors = [];
    if (ids.length) ors.push({ user_id: { $in: ids } });
    if (user.email) ors.push({ userId: user.email });
    if (user.username) ors.push({ userId: user.username });

    if (!ors.length) {
      return res.json({ Status: true, Count: 0, Data: [] });
    }

    await ensurePendingResults(user, ids);

    const results = await Result.find({ $or: ors })
      .sort({ generatedAt: -1, createdAt: -1 })
      .lean();

    if (!results.length) {
      return res.json({ Status: true, Count: 0, Data: [] });
    }

    const tests = await Test.find({ surveyId: { $in: results.map((r) => r.surveyId) } })
      .select('surveyId name level')
      .lean();
    const testMap = {};
    tests.forEach((t) => {
      testMap[t.surveyId] = t;
    });

    const data = results.map((result) => ({
      attemptId: String(result.attemptId),
      surveyId: result.surveyId,
      name: (testMap[result.surveyId] && testMap[result.surveyId].name) || 'Test',
      level: (testMap[result.surveyId] && testMap[result.surveyId].level) || null,
      dateAttempted: result.generatedAt || result.createdAt,
      score: listScore(result),
      summary: result.overallSummary || '',
    }));

    return res.json({ Status: true, Count: data.length, Data: data });
  } catch (err) {
    console.error('List attempts error:', err.message || err);
    return res.status(500).json({ Status: false, Msg: 'Could not load results' });
  }
});

async function buildOwnedReport(req, attemptId) {
  const result = await loadOwnedResult(req, attemptId);
  if (!result) return null;

  const [test, user] = await Promise.all([
    Test.findOne({ surveyId: result.surveyId }).select('name level description').lean(),
    User.findById(result.user_id || (currentUser(req).sub || currentUser(req).id))
      .select('name email')
      .lean(),
  ]);

  const report = buildReport({
    result,
    test,
    user: user || { name: (currentUser(req).email || '').split('@')[0] },
    attemptId: result.attemptId,
  });

  // Backfill endorsed statements for legacy RIASEC results created before
  // they were saved with the Result document.
  if (
    String(result.surveyId) === RIASEC_SURVEY_ID &&
    !report.endorsedStatementsByTopTrait
  ) {
    try {
      const [response, questions] = await Promise.all([
        SurveyResponse.findById(result.attemptId).select('answers').lean(),
        Question.find({ surveyId: result.surveyId }).select('questionId text trait').lean(),
      ]);
      const endorsed = buildEndorsedStatementsByTopTrait(
        response?.answers || [],
        questions,
        (report.traits || []).slice(0, 3).map((trait) => trait.trait)
      );
      report.endorsedStatementsByTopTrait = endorsed;
      if (result._id) {
        Result.updateOne(
          { _id: result._id },
          { $set: { endorsedStatementsByTopTrait: endorsed } }
        ).catch(() => {});
      }
    } catch (err) {
      console.error('Could not derive endorsed statements:', err.message || err);
    }
  }

  return report;
}

router.get('/:attemptId', attemptsReadLimiter, async (req, res) => {
  try {
    const report = await buildOwnedReport(req, req.params.attemptId);
    if (!report) return res.status(404).json({ Status: false, Msg: 'Report not found' });
    return res.json({ Status: true, Report: report });
  } catch (err) {
    console.error('Report error:', err.message || err);
    return res.status(404).json({ Status: false, Msg: 'Report not found' });
  }
});

router.get('/:attemptId/pdf', attemptsReadLimiter, async (req, res) => {
  try {
    const report = await buildOwnedReport(req, req.params.attemptId);
    if (!report) return res.status(404).json({ Status: false, Msg: 'Report not found' });

    const pdf = await generateReportPdf(report);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="report-${report.attemptId}.pdf"`
    );
    return res.send(pdf);
  } catch (err) {
    console.error('Report PDF error:', err.message || err);
    return res.status(500).json({ Status: false, Msg: 'Could not generate PDF' });
  }
});

router.post('/:attemptId/retry-insights', attemptsReadLimiter, async (req, res) => {
  try {
    const attemptId = req.params.attemptId;
    if (!mongoose.Types.ObjectId.isValid(attemptId)) {
      return res.status(404).json({ Status: false, Msg: 'Report not found' });
    }

    const existing = await Result.findOne({ attemptId }).lean();
    if (!existing || !userIdMatches(existing, currentUser(req))) {
      return res.status(404).json({ Status: false, Msg: 'Report not found' });
    }
    if (String(existing.surveyId) !== RIASEC_SURVEY_ID) {
      return res
        .status(400)
        .json({ Status: false, Msg: 'AI insights are not available for this assessment' });
    }

    if (existing.aiStatus === 'failed') {
      await Result.updateOne(
        { attemptId, aiStatus: 'failed' },
        {
          $set: {
            aiStatus: 'pending',
            aiAnalysis: null,
            aiStartedAt: null,
            aiCompletedAt: null,
          },
        }
      );
    }

    const current = await Result.findOne({ attemptId }).lean();
    if (current && current.aiStatus === 'pending') {
      const response = await SurveyResponse.findById(attemptId).lean();
      if (!response) {
        return res.status(404).json({ Status: false, Msg: 'Report not found' });
      }
      // Never block the retry request on the LLM; kick it off in the
      // background and let the results page poll as usual.
      try {
        await generateResultFromSurvey(response, { waitForAi: false });
      } catch (err) {
        console.error('Retry insights generation error:', err.message || err);
      }
    }

    const report = await buildOwnedReport(req, attemptId);
    if (!report) return res.status(404).json({ Status: false, Msg: 'Report not found' });
    return res.json({ Status: true, Report: report });
  } catch (err) {
    console.error('Retry insights error:', err.message || err);
    return res.status(500).json({ Status: false, Msg: 'Could not retry insights' });
  }
});

router.post('/:attemptId/email', reportEmailLimiter, async (req, res) => {
  try {
    const report = await buildOwnedReport(req, req.params.attemptId);
    if (!report || !report.user.email) {
      return res.status(404).json({ Status: false, Msg: 'Report not found' });
    }

    const link = `${APP_BASE_URL()}/results/${report.attemptId}`;
    const email = reportEmail({
      firstName: report.user.firstName,
      testName: report.testName,
      scoreLine: scoreLine(report),
      link,
      report,
    });
    const pdf = await generateReportPdf(report);

    const record = await sendMailLogged({
      to: report.user.email,
      subject: `Your ${report.testName} report`,
      kind: `report:${report.attemptId}`,
      html: email.html,
      text: email.text,
      attachment: {
        filename: `report-${report.attemptId}.pdf`,
        contentType: 'application/pdf',
        content: pdf,
      },
      payload: { attemptId: report.attemptId },
    });

    return res.json({
      Status: true,
      Msg:
        record.status === 'sent'
          ? 'Report emailed to you.'
          : 'We queued the report email and will retry if needed.',
    });
  } catch (err) {
    console.error('Report email error:', err.message || err);
    return res.status(500).json({ Status: false, Msg: 'Could not email the report' });
  }
});

module.exports = router;
