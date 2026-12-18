// BullMQ only retries rejected jobs. The mailer persists delivery outcomes,
// so turn retryable failures into rejected jobs without logging the email body.
function createEmailProcessors({ sendReportEmailForAttempt, retryOutbound }) {
  async function processReport(job) {
    const outcome = await sendReportEmailForAttempt(job.data.attemptId);
    if (outcome.ok || outcome.reason === 'no-result' || outcome.reason === 'no-email') return;
    throw new Error('Report email delivery failed');
  }

  async function processAuth(job) {
    const outcome = await retryOutbound(job.data.emailId);
    if (!outcome || outcome.status === 'sent' || outcome.status === 'expired') return;
    throw new Error('Auth email delivery failed');
  }

  return { processReport, processAuth };
}

module.exports = { createEmailProcessors };
