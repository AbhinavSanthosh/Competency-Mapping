const { Queue } = require('bullmq');
const { redisConfig } = require('../database/redis');
const reportQueue = require('./emailQueue');

const AUTH_EMAIL_QUEUE = 'authEmailQueue';
const authQueue = new Queue(AUTH_EMAIL_QUEUE, { connection: { ...redisConfig, maxRetriesPerRequest: 1, enableOfflineQueue: false } });

const retryOptions = {
  attempts: 3,
  backoff: { type: 'exponential', delay: 5000 },
  removeOnComplete: 100,
  removeOnFail: 200,
};

async function withEnqueueTimeout(operation) {
  let timer;
  try {
    return await Promise.race([
      operation,
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error('Email queue did not respond')), 3000);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

function enqueueAuthEmail(id) {
  const emailId = String(id);
  return withEnqueueTimeout(authQueue.add('outboundEmail', { emailId }, {
    ...retryOptions,
    jobId: `outboundEmail-${emailId}`,
  }));
}

function enqueueReportEmail(attemptId, { retryFinished = false } = {}) {
  attemptId = String(attemptId);
  const jobId = `reportEmail-${attemptId}`;
  return withEnqueueTimeout((async () => {
    if (retryFinished) {
      const existing = await reportQueue.getJob(jobId);
      const state = existing && await existing.getState();
      if (state === 'failed' || state === 'completed') {
        try {
          await existing.retry(state);
        } catch (error) {
          // A concurrent request may already have moved it back to the queue.
          if (!['waiting', 'active', 'delayed', 'completed'].includes(await existing.getState())) {
            throw error;
          }
        }
        return existing;
      }
    }
    return reportQueue.add('reportEmail', { attemptId }, { ...retryOptions, jobId });
  })());
}

async function closeEmailQueues() {
  const { redisClient } = require('../database/redis');
  try {
    await Promise.all([authQueue.close(), reportQueue.close()]);
  } finally {
    redisClient.disconnect();
  }
}

module.exports = { AUTH_EMAIL_QUEUE, enqueueAuthEmail, enqueueReportEmail, closeEmailQueues };
