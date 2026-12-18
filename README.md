hello test 123

### Email delivery

Run both the API and `node worker.js` (or the existing `psych-worker` service)
against the same MongoDB and Redis. Deploy the updated worker before the API.
The worker sends only through AWS SES. Set `SES_FROM_EMAIL` to a verified
identity, set `SES_REGION` (or `AWS_REGION`), and give the worker AWS SDK
credentials or a workload role with `ses:SendEmail`. Keep the existing
`APP_BASE_URL`. SMTP is not used, and missing SES configuration fails the
job instead of marking a local file as sent.

The worker consumes both the existing report queue and the auth email queue.
Redis jobs contain record IDs, not sign-in links or PDF bytes; the Mongo email
log stores the existing message payloads. A queued response does not confirm
delivery. Delivery failures retry up to three attempts; review failed jobs and
the email log if delivery does not complete. Use persistent Redis in production.

### Recover legacy outbox reports

After deploying the updated worker and confirming a test email via SES, run
`node scripts/recover-outbox-reports.js` in the worker environment for a
read-only count. Review the scope and SES quota. Then run
`node scripts/recover-outbox-reports.js --apply 10` for the first batch.
Check SES acceptance and the failed jobs before progressing in batches up to
100. Do not run concurrent batches. This only requeues report attempts marked
with the legacy `outbox` provider and skips kinds already sent externally.
No old sign-in, setup, or reset links are replayed; users must request fresh
links. Previously false-sent setup messages no longer block that request.
