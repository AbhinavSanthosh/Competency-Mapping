const fs = require('fs');
const path = require('path');
const OutboundEmail = require('../models/OutboundEmail');

const OUTBOX_DIR = path.join(__dirname, '..', 'data', 'outbox');

function sesConfigured() {
  return Boolean(process.env.SES_FROM_EMAIL && (process.env.SES_REGION || process.env.AWS_REGION));
}

function smtpConfigured() {
  return Boolean(process.env.SMTP_HOST);
}

function smtpFrom() {
  return process.env.SMTP_FROM || process.env.SES_FROM_EMAIL || 'no-reply@localhost';
}

function smtpTransportOptions() {
  const security = String(process.env.SMTP_SECURITY || 'starttls').trim().toLowerCase();
  const secure = security === 'ssl';
  const defaultPort = secure ? 465 : 587;
  const options = {
    host: process.env.SMTP_HOST,
    port: Number(process.env.SMTP_PORT || defaultPort),
    secure,
    requireTLS: security === 'starttls',
    ignoreTLS: security === 'none',
  };

  if (process.env.SMTP_USER) {
    options.auth = {
      user: process.env.SMTP_USER,
      pass: process.env.SMTP_PASS || '',
    };
  }

  return options;
}

async function sendViaSmtp({ to, subject, text, html, attachment }) {
  const nodemailer = require('nodemailer');
  const transporter = nodemailer.createTransport(smtpTransportOptions());

  const mail = {
    from: smtpFrom(),
    to,
    subject,
    text: text || '',
    html: html || '',
  };

  if (attachment && attachment.content) {
    const content = Buffer.isBuffer(attachment.content)
      ? attachment.content
      : Buffer.from(attachment.content, 'base64');
    mail.attachments = [
      {
        filename: attachment.filename || 'report.pdf',
        content,
        contentType: attachment.contentType || 'application/pdf',
      },
    ];
  }

  await transporter.sendMail(mail);
  return 'smtp';
}

function buildMime({ from, to, subject, text, html, attachment }) {
  const boundary = `cmp_${Date.now()}_${Math.random().toString(16).slice(2)}`;
  const alt = `alt_${boundary}`;
  const lines = [
    `From: ${from}`,
    `To: ${to}`,
    `Subject: ${subject}`,
    'MIME-Version: 1.0',
    `Content-Type: multipart/mixed; boundary="${boundary}"`,
    '',
    `--${boundary}`,
    `Content-Type: multipart/alternative; boundary="${alt}"`,
    '',
    `--${alt}`,
    'Content-Type: text/plain; charset=UTF-8',
    'Content-Transfer-Encoding: base64',
    '',
    Buffer.from(text || '').toString('base64'),
    `--${alt}`,
    'Content-Type: text/html; charset=UTF-8',
    'Content-Transfer-Encoding: base64',
    '',
    Buffer.from(html || '').toString('base64'),
    `--${alt}--`,
    '',
  ];

  if (attachment && attachment.content) {
    const content = Buffer.isBuffer(attachment.content)
      ? attachment.content
      : Buffer.from(attachment.content, 'base64');
    lines.push(
      `--${boundary}`,
      `Content-Type: ${attachment.contentType || 'application/pdf'}; name="${attachment.filename || 'report.pdf'}"`,
      'Content-Transfer-Encoding: base64',
      `Content-Disposition: attachment; filename="${attachment.filename || 'report.pdf'}"`,
      '',
      content.toString('base64'),
      ''
    );
  }

  lines.push(`--${boundary}--`, '');
  return lines.join('\r\n');
}

async function sendViaSes({ to, subject, text, html, attachment }) {
  const { SESv2Client, SendEmailCommand } = require('@aws-sdk/client-sesv2');
  const client = new SESv2Client({
    region: process.env.SES_REGION || process.env.AWS_REGION,
  });
  const from = process.env.SES_FROM_EMAIL;
  const raw = buildMime({ from, to, subject, text, html, attachment });
  await client.send(
    new SendEmailCommand({
      FromEmailAddress: from,
      Destination: { ToAddresses: [to] },
      Content: { Raw: { Data: Buffer.from(raw) } },
    })
  );
  return 'ses';
}

function writeToOutbox({ to, subject, text, html, attachment }) {
  fs.mkdirSync(OUTBOX_DIR, { recursive: true });
  const stamp = `${Date.now()}_${Math.random().toString(16).slice(2, 8)}`;
  const record = {
    to,
    subject,
    text,
    html,
    attachment: attachment
      ? { filename: attachment.filename, contentType: attachment.contentType }
      : null,
    createdAt: new Date().toISOString(),
  };
  fs.writeFileSync(path.join(OUTBOX_DIR, `${stamp}.json`), JSON.stringify(record, null, 2));
  if (attachment && attachment.content) {
    const content = Buffer.isBuffer(attachment.content)
      ? attachment.content
      : Buffer.from(attachment.content, 'base64');
    fs.writeFileSync(path.join(OUTBOX_DIR, attachment.filename || `${stamp}.pdf`), content);
  }
  return 'outbox';
}

async function sendEmail(message) {
  if (smtpConfigured()) {
    return sendViaSmtp(message);
  }
  if (sesConfigured()) {
    return sendViaSes(message);
  }
  return writeToOutbox(message);
}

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
  const existing = await OutboundEmail.findOne({ kind }).lean();
  if (existing) {
    if (existing.status === 'sent') return existing;
    const stored = existing.payload || {};
    const message = {
      to: existing.to,
      subject: existing.subject,
      html: stored.html || '',
      text: stored.text || '',
      attachment: deserializeAttachment(stored.attachment),
    };
    const record = await OutboundEmail.findById(existing._id);
    return record ? deliver(record, message) : existing;
  }

  const record = await OutboundEmail.create({
    to,
    subject,
    kind,
    status: 'pending',
    payload: {
      ...payload,
      html,
      text,
      attachment: serializeAttachment(attachment),
    },
  });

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
  if (record.status === 'sent') return record;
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
  const found = await OutboundEmail.findOne({ kind, status: 'sent' }).lean();
  return Boolean(found);
}

module.exports = {
  sendEmail,
  sendMailLogged,
  queueAuthEmail,
  retryOutbound,
  hasSentKind,
  sesConfigured,
  smtpConfigured,
  OUTBOX_DIR,
};
