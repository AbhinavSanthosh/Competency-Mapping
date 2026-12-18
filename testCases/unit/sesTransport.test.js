const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createSesSender } = require('../../utils/sesTransport');

const message = { to: 'recipient@example.com', subject: 'Report', text: 'Hello', html: '<p>Hello</p>' };

test('SMTP-only config does not fall back to a local file or transport', async () => {
  const send = createSesSender({
    env: { SMTP_HOST: 'obsolete.example.com' },
    createClient: () => { assert.fail('must not create a client without SES settings'); },
  });
  await assert.rejects(send(message), /AWS SES requires/);
});

test('SES uses the existing region and sender, preserving the report attachment', async () => {
  const pdf = Buffer.from('test PDF');
  const send = createSesSender({
    env: { AWS_REGION: 'ap-south-1', SES_FROM_EMAIL: 'sender@example.com', SMTP_HOST: 'unused.example.com' },
    createClient(region) {
      assert.equal(region, 'ap-south-1');
      return { send: async ({ input }) => {
        assert.equal(input.FromEmailAddress, 'sender@example.com');
        assert.deepEqual(input.Destination.ToAddresses, [message.to]);
        assert.equal(input.Content.Simple.Body.Html.Data, message.html);
        assert.deepEqual(input.Content.Simple.Attachments[0].RawContent, pdf);
        return { MessageId: 'test-message' };
      } };
    },
  });
  assert.equal(await send({ ...message, attachment: { filename: 'report.pdf', content: pdf } }), 'ses');
});

test('SES rejection and missing acceptance go back to the worker as failures', async () => {
  const env = { SES_REGION: 'ap-south-1', SES_FROM_EMAIL: 'sender@example.com' };
  const failed = createSesSender({ env, createClient: () => ({ send: async () => { throw new Error('rejected'); } }) });
  await assert.rejects(failed(message), /rejected/);
  const unconfirmed = createSesSender({ env, createClient: () => ({ send: async () => ({}) }) });
  await assert.rejects(unconfirmed(message), /did not confirm/);
});
