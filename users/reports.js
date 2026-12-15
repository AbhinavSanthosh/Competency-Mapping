const express = require('express');
const mongoose = require('mongoose');

const Result = require('../models/ResultSchema');
const Test = require('../models/TestsSchema');
const User = require('../models/Login');
const { buildReport, scoreTraits, scoreLine } = require('../utils/report');
const { generateReportPdf } = require('../utils/reportPdf');
const { sendMailLogged } = require('../utils/mailer');
const { reportEmail } = require('../utils/emailTemplates');

const router = express.Router();
const APP_BASE_URL = () => (process.env.APP_BASE_URL || 'http://localhost:3001').replace(/\/+$/, '');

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

async function loadOwnedResult(req, attemptId) {
  if (!mongoose.Types.ObjectId.isValid(attemptId)) return null;
  const result = await Result.findOne({ attemptId }).lean();
  if (!result || !userIdMatches(result, currentUser(req))) return null;
  return result;
}

function listScore(result) {
  const traits = scoreTraits(result);
  return Math.round(traits.reduce((sum, item) => sum + item.score, 0));
}

router.get('/', async (req, res) => {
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

  return buildReport({
    result,
    test,
    user: user || { name: (currentUser(req).email || '').split('@')[0] },
    attemptId: result.attemptId,
  });
}

router.get('/:attemptId', async (req, res) => {
  try {
    const report = await buildOwnedReport(req, req.params.attemptId);
    if (!report) return res.status(404).json({ Status: false, Msg: 'Report not found' });
    return res.json({ Status: true, Report: report });
  } catch (err) {
    console.error('Report error:', err.message || err);
    return res.status(404).json({ Status: false, Msg: 'Report not found' });
  }
});

router.get('/:attemptId/pdf', async (req, res) => {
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

router.post('/:attemptId/email', async (req, res) => {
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
