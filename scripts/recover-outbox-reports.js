// Lists counts only by default. Never replays a saved sign-in or reset link.
require('dotenv').config();
const mongoose = require('mongoose');
const OutboundEmail = require('../models/OutboundEmail');

const reportKind = /^report:[0-9a-f]{24}$/i;
const authKind = /^(set_password|login_link|forgot):/;

async function main() {
  const args = process.argv.slice(2);
  const apply = args[0] === '--apply';
  const limit = Number(args[1]);
  if (args.length && (!apply || args.length !== 2 || !Number.isInteger(limit) || limit < 1 || limit > 100)) {
    throw new Error('Usage: node scripts/recover-outbox-reports.js [--apply LIMIT (1–100)]');
  }
  if (apply && !(process.env.SES_FROM_EMAIL && (process.env.SES_REGION || process.env.AWS_REGION))) {
    throw new Error('Set the worker SES sender and region before applying recovery');
  }
  if (!process.env.MONGO_URI) throw new Error('MONGO_URI is required');
  await mongoose.connect(process.env.MONGO_URI, {
    autoIndex: false, autoCreate: false, serverSelectionTimeoutMS: 5000,
  });

  const filter = { provider: 'outbox', status: { $in: ['sent', 'failed'] } };
  const reports = OutboundEmail.aggregate([
    { $match: { ...filter, kind: reportKind } },
    { $group: { _id: '$kind' } },
    { $sort: { _id: 1 } },
  ]).cursor({ batchSize: 100 });
  const summary = {
    mode: apply ? 'apply' : 'dry-run',
    eligibleReports: 0,
    alreadySentReports: 0,
    authLinksNotReplayed: await OutboundEmail.countDocuments({ ...filter, kind: authKind }),
    queued: 0,
  };
  let stopQueue;
  let enqueueReportEmail;
  try {
    if (apply) {
      ({ enqueueReportEmail, closeEmailQueues: stopQueue } = require('../queues/emailJobs'));
    }
    for await (const { _id: kind } of reports) {
      if (await OutboundEmail.exists({ kind, status: 'sent', provider: { $ne: 'outbox' } })) {
        summary.alreadySentReports++;
        continue;
      }
      summary.eligibleReports++;
      if (apply && summary.queued < limit) {
        await enqueueReportEmail(kind.slice('report:'.length), { retryFinished: true });
        summary.queued++;
      }
    }
  } finally {
    console.log(JSON.stringify(summary));
    await reports.close();
    if (stopQueue) await stopQueue();
  }
}

main().catch((error) => {
  // Do not print credentials, addresses or stored content.
  console.error(['MONGO_URI is required', 'Set the worker SES sender and region before applying recovery']
    .includes(error.message) || error.message.startsWith('Usage:')
    ? error.message : 'Recovery stopped. Check MongoDB/Redis and the partial count above.');
  process.exitCode = 1;
}).finally(() => mongoose.disconnect());
