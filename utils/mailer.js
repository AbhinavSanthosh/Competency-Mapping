const OutboundEmail = require('../models/OutboundEmail');
const { createSesSender } = require('./sesTransport');

const sendEmail = createSesSender();

function serializeAttachment(attachment) {
  if (!attachment || !attachment.content) return null;
  const content = Buffer.isBuffer(attachment.content)
    ? attachment.content
    : Buffer.from(attachment.content, 'base64');
  return {
    filename: attachment.filename,
    contentType: attachment.contentType,
    contentBase64: content.toString('base64'),
  };
}

function deserializeAttachment(stored) {
  if (!stored || !stored.contentBase64) return null;
  return {
    filename: stored.filename,
    contentType: stored.contentType,
    content: Buffer.from(stored.contentBase64, 'base64'),
  };
}

async function deliver(record, message) {
  record.attempts = (record.attempts || 0) + 1;
  try {
    const provider = await sendEmail(message);
    record.status = 'sent';
    record.provider = provider;
    record.sentAt = new Date();
    record.error = null;
  } catch (err) {
    record.status = 'failed';
    record.sentAt = null;
    record.error = err.message || String(err);
    console.error('Email send failed:', record.to, record.kind, record.error);
  }
  await record.save().catch(() => {});
  return record;
}

async function sendMailLogged({ to, subject, html, text, kind, attachment, payload = {} }) {
  // Make email delivery idempotent per `kind`: report emails are (auto)sent
  // from the worker and can also be triggered manually, and BullMQ retries
  // call this again after transient failures. Reuse an existing record
  // instead of creating a duplicate.
  const sent = await OutboundEmail.findOne({ kind, status: 'sent', provider: { $ne: 'outbox' } }).lean();
  if (sent) return sent;

  const storedPayload = { ...payload, html, text, attachment: serializeAttachment(attachment) };
  // Rebuild a recovered report for the currently authorized recipient rather
  // than replaying a local-outbox copy containing a potentially stale address.
  let record = await OutboundEmail.findOne({ kind, status: { $ne: 'sent' } });
  if (!record) record = await OutboundEmail.findOne({ kind, status: 'sent', provider: 'outbox' });
  if (record) {
    Object.assign(record, { to, subject, payload: storedPayload });
    await record.save();
  } else {
    record = await OutboundEmail.create({ to, subject, kind, status: 'pending', payload: storedPayload });
  }

  const message = { to, subject, html, text, attachment };
  return deliver(record, message);
}

// Store message bodies and sign-in links in the existing Mongo outbox, not Redis.
async function queueAuthEmail({ to, subject, html, text, kind, payload }) {
  const { enqueueAuthEmail } = require('../queues/emailJobs');
  const record = await OutboundEmail.create({
    to, subject, kind, status: 'pending', payload: { ...payload, html, text },
  });
  try {
    await enqueueAuthEmail(record._id);
  } catch (error) {
    // The enqueue deadline can expire after Redis accepted the job. Only
    // change a record still pending; a worker may already have delivered it.
    await OutboundEmail.updateOne(
      { _id: record._id, status: 'pending' },
      { $set: { status: 'failed', error: 'Email enqueue not confirmed' } }
    );
    throw error;
  }
  return record;
}

async function retryOutbound(id) {
  const record = await OutboundEmail.findById(id);
  if (!record) return null;
  if (record.status === 'sent') return record.provider === 'outbox' ? { status: 'expired' } : record;
  if (record.payload?.expiresAt && new Date(record.payload.expiresAt) <= new Date()) {
    record.status = 'failed';
    record.error = 'Email link expired before delivery';
    await record.save();
    return { status: 'expired' };
  }
  const attachment = deserializeAttachment(record.payload && record.payload.attachment);
  const html = (record.payload && record.payload.html) || '';
  const text = (record.payload && record.payload.text) || '';
  const message = { to: record.to, subject: record.subject, html, text, attachment };
  return deliver(record, message);
}

async function hasSentKind(kind) {
  const found = await OutboundEmail.findOne({ kind, status: 'sent', provider: { $ne: 'outbox' } }).lean();
  return Boolean(found);
}

module.exports = {
  sendEmail,
  sendMailLogged,
  queueAuthEmail,
  retryOutbound,
  hasSentKind,
};
