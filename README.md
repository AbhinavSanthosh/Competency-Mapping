hello test 123

### Email delivery

Run both the API and `node worker.js` (or the existing `psych-worker` service)
against the same MongoDB and Redis. Deploy the updated worker before the API.
Configure the worker with the same `APP_BASE_URL` and mail transport settings
as the API. Without SMTP or SES, the existing local outbox runs in the worker,
so inspect the worker's `data/outbox`.

The worker consumes both the existing report queue and the auth email queue.
Redis jobs contain record IDs, not sign-in links or PDF bytes; the Mongo email
log stores the existing message payloads. A queued response does not confirm
delivery. Delivery failures retry up to three attempts; review failed jobs and
the email log if delivery does not complete. Use persistent Redis in production.
