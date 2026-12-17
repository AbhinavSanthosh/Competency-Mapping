const Result = require('../models/ResultSchema');
const Test = require('../models/TestsSchema');
const User = require('../models/Login');
const { buildReport, scoreLine } = require('./report');
const { generateReportPdf } = require('./reportPdf');
const { sendMailLogged, hasSentKind } = require('./mailer');
const { reportEmail } = require('./emailTemplates');

const AI_EMAIL_WAIT_MS = Math.max(
  0,
  Number(process.env.REPORT_EMAIL_AI_WAIT_MS) || 35000
);
const AI_EMAIL_POLL_MS = 600;

function appBaseUrl() {
  return (process.env.APP_BASE_URL || 'http://localhost:4000').replace(/\/+$/, '');
}

// The result worker normally waits for AI before queueing the report email.
// Keep a second guard here so a stale/retried email job never sends a report
// without the completed AI narrative just because it raced the worker that
// finished the analysis.
async function waitForAiBeforeEmail(attemptId, result) {
  if (!result || result.aiStatus !== 'pending' || AI_EMAIL_WAIT_MS <= 0) {
    return result;
  }
  const deadline = Date.now() + AI_EMAIL_WAIT_MS;
  let current = result;
  while (current && current.aiStatus === 'pending' && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, AI_EMAIL_POLL_MS));
    current = await Result.findOne({ attemptId }).lean();
  }
  return current || result;
}

async function resolveUserForResult(result) {
  if (result.user_id) {
    const byId = await User.findById(result.user_id).select('name email').lean();
    if (byId) return byId;
  }
  return User.findOne({ $or: [{ username: result.userId }, { email: result.userId }] })
    .select('name email')
    .lean();
}

async function sendReportEmailForAttempt(attemptId) {
  let result = await Result.findOne({ attemptId }).lean();
  if (!result) return { ok: false, reason: 'no-result' };

  const kind = `report:${attemptId}`;
  if (await hasSentKind(kind)) return { ok: true, skipped: true };

  const readyResult = await waitForAiBeforeEmail(attemptId, result);
  if (!readyResult) return { ok: false, reason: 'no-result' };
  result = readyResult;

  if (await hasSentKind(kind)) return { ok: true, skipped: true };

  const [test, user] = await Promise.all([
    Test.findOne({ surveyId: result.surveyId }).select('name level').lean(),
    resolveUserForResult(result),
  ]);

  if (!user || !user.email) return { ok: false, reason: 'no-email' };

  const report = buildReport({ result, test, user, attemptId: result.attemptId });
  const pdf = await generateReportPdf(report);
  const email = reportEmail({
    firstName: report.user.firstName,
    testName: report.testName,
    scoreLine: scoreLine(report),
    link: `${appBaseUrl()}/results/${report.attemptId}`,
    report,
  });

  const record = await sendMailLogged({
    to: user.email,
    subject: `Your ${report.testName} report`,
    kind,
    html: email.html,
    text: email.text,
    attachment: {
      filename: `report-${report.attemptId}.pdf`,
      contentType: 'application/pdf',
      content: pdf,
    },
    payload: { attemptId: report.attemptId },
  });

  return { ok: record.status === 'sent', status: record.status };
}

module.exports = { sendReportEmailForAttempt };
