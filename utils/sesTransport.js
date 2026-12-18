const { SESv2Client, SendEmailCommand } = require('@aws-sdk/client-sesv2');

function createSesSender({ env = process.env, createClient = (region) => new SESv2Client({ region }) } = {}) {
  let client;
  return async function sendEmail({ to, subject, text, html, attachment }) {
    const region = env.SES_REGION || env.AWS_REGION;
    const from = env.SES_FROM_EMAIL;
    if (!region || !from) {
      throw new Error('AWS SES requires SES_FROM_EMAIL and SES_REGION (or AWS_REGION)');
    }
    const body = {};
    if (text) body.Text = { Data: text, Charset: 'UTF-8' };
    if (html) body.Html = { Data: html, Charset: 'UTF-8' };
    const simple = { Subject: { Data: subject, Charset: 'UTF-8' }, Body: body };
    if (attachment?.content) {
      simple.Attachments = [{
        FileName: attachment.filename || 'report.pdf',
        ContentType: attachment.contentType || 'application/pdf',
        RawContent: Buffer.isBuffer(attachment.content)
          ? attachment.content : Buffer.from(attachment.content, 'base64'),
        ContentTransferEncoding: 'BASE64',
      }];
    }
    client ||= createClient(region);
    const result = await client.send(new SendEmailCommand({
      FromEmailAddress: from,
      Destination: { ToAddresses: [to] },
      Content: { Simple: simple },
    }));
    if (!result?.MessageId) throw new Error('AWS SES did not confirm acceptance');
    return 'ses';
  };
}

module.exports = { createSesSender };
