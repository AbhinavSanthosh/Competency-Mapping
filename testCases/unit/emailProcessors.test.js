const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createEmailProcessors } = require('../../utils/emailProcessors');

test('report delivery failure rejects the job so BullMQ can retry', async () => {
  const seen = [];
  const { processReport } = createEmailProcessors({
    sendReportEmailForAttempt: async (id) => {
      seen.push(id);
      return { ok: seen.length > 1, status: seen.length > 1 ? 'sent' : 'failed' };
    },
  });
  const job = { data: { attemptId: 'example-attempt' } };
  await assert.rejects(processReport(job), /Report email delivery failed/);
  await processReport(job);
  assert.deepEqual(seen, ['example-attempt', 'example-attempt']);
});

test('auth delivery retries failures using only the persisted email ID', async () => {
  const seen = [];
  const { processAuth } = createEmailProcessors({
    retryOutbound: async (id) => {
      seen.push(id);
      return { status: seen.length > 1 ? 'sent' : 'failed' };
    },
  });
  const job = { data: { emailId: 'example-id' } };
  await assert.rejects(processAuth(job), /Auth email delivery failed/);
  await processAuth(job);
  assert.deepEqual(seen, ['example-id', 'example-id']);
});

test('expired and missing auth messages are not retried', async () => {
  for (const outcome of [null, { status: 'expired' }]) {
    const { processAuth } = createEmailProcessors({ retryOutbound: async () => outcome });
    await processAuth({ data: { emailId: 'example-id' } });
  }
});

test('missing report or recipient does not trigger delivery retries', async () => {
  for (const reason of ['no-result', 'no-email']) {
    const { processReport } = createEmailProcessors({
      sendReportEmailForAttempt: async () => ({ ok: false, reason }),
    });
    await processReport({ data: { attemptId: 'example-attempt' } });
  }
});
