const { test } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const express = require('express');

const {
  INCREMENT_SCRIPT,
  DECREMENT_SCRIPT,
  RedisRateLimitStore,
  userRateLimitKey,
  createUserRateLimiter,
} = require('../../utils/userRateLimit');

class FakeRedis {
  constructor() {
    this.entries = new Map();
    this.fail = false;
  }

  current(key) {
    const entry = this.entries.get(key);
    if (!entry) return null;
    if (entry.expiresAt !== Infinity && entry.expiresAt <= Date.now()) {
      this.entries.delete(key);
      return null;
    }
    return entry;
  }

  async eval(script, _numKeys, key, arg) {
    if (this.fail) throw new Error('Redis unavailable');

    if (script === INCREMENT_SCRIPT) {
      let entry = this.current(key);
      if (!entry) {
        entry = { hits: 0, expiresAt: Infinity };
        this.entries.set(key, entry);
      }
      entry.hits += 1;
      let ttl = entry.expiresAt === Infinity ? -1 : entry.expiresAt - Date.now();
      if (entry.hits === 1 || ttl < 0) {
        const ms = Number(arg);
        entry.expiresAt = Date.now() + ms;
        ttl = ms;
      }
      return [entry.hits, ttl];
    }

    if (script === DECREMENT_SCRIPT) {
      const entry = this.current(key);
      if (!entry) return 0;
      entry.hits = Math.max(0, entry.hits - 1);
      return entry.hits;
    }

    throw new Error('Unexpected Redis script');
  }

  async del(key) {
    this.entries.delete(key);
  }
}

async function startApp(limiter, handler = (req, res) => res.json({ ok: true })) {
  const app = express();
  app.set('trust proxy', 1);
  app.use((req, _res, next) => {
    const userId = req.headers['x-test-user'];
    if (userId) req.user = { sub: String(userId) };
    next();
  });
  app.get('/test', limiter, handler);

  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return {
    port: server.address().port,
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}

async function request(port, userId) {
  const headers = { 'x-forwarded-for': '203.0.113.10' };
  if (userId) headers['x-test-user'] = userId;
  const res = await fetch(`http://127.0.0.1:${port}/test`, { headers });
  return { status: res.status, body: await res.json(), headers: res.headers };
}

test('userRateLimitKey uses the verified user ID before IP fallback', () => {
  assert.equal(
    userRateLimitKey({ user: { sub: 'user-1', id: 'user-2' }, ip: '203.0.113.10' }),
    'user:user-1'
  );
  assert.equal(
    userRateLimitKey({ user: { id: 'legacy-1' }, ip: '203.0.113.10' }),
    'user:legacy-1'
  );
  assert.equal(
    userRateLimitKey({ user: {}, ip: '203.0.113.10' }),
    'ip:203.0.113.10'
  );
});

test('limiter enforces limits per user and returns frontend-compatible JSON', async () => {
  const redis = new FakeRedis();
  const limiter = createUserRateLimiter({
    prefix: 'test:per-user',
    limit: 2,
    windowMs: 60000,
    message: 'Slow down',
    client: redis,
  });
  const app = await startApp(limiter);

  try {
    assert.equal((await request(app.port, 'alice')).status, 200);
    assert.equal((await request(app.port, 'alice')).status, 200);

    const blocked = await request(app.port, 'alice');
    assert.equal(blocked.status, 429);
    assert.deepEqual(blocked.body, {
      Status: false,
      Error: true,
      Msg: 'Slow down',
    });

    // Same forwarded IP, different authenticated user: independent quota.
    assert.equal((await request(app.port, 'bob')).status, 200);
  } finally {
    await app.close();
  }
});

test('limiter fails closed with JSON 503 when Redis is unavailable', async () => {
  const redis = new FakeRedis();
  redis.fail = true;

  let handlerCalls = 0;
  const limiter = createUserRateLimiter({
    prefix: 'test:fail-closed',
    limit: 2,
    windowMs: 60000,
    client: redis,
  });
  const app = await startApp(limiter, (_req, res) => {
    handlerCalls += 1;
    res.json({ ok: true });
  });

  const originalError = console.error;
  console.error = () => {};
  try {
    const result = await request(app.port, 'alice');
    assert.equal(result.status, 503);
    assert.equal(result.body.Status, false);
    assert.equal(result.body.Error, true);
    assert.match(result.body.Msg, /temporarily unavailable/i);
    assert.equal(result.headers.get('retry-after'), '5');
    assert.equal(handlerCalls, 0);
  } finally {
    await app.close();
    console.error = originalError;
  }
});

test('RedisRateLimitStore supports increment, decrement, and reset', async () => {
  const redis = new FakeRedis();
  const store = new RedisRateLimitStore({
    prefix: 'test:store',
    windowMs: 60000,
    client: redis,
  });

  assert.equal((await store.increment('user:alice')).totalHits, 1);
  assert.equal((await store.increment('user:alice')).totalHits, 2);

  await store.decrement('user:alice');
  assert.equal((await store.increment('user:alice')).totalHits, 2);

  await store.resetKey('user:alice');
  assert.equal((await store.increment('user:alice')).totalHits, 1);
  assert.equal((await store.increment('user:bob')).totalHits, 1);
});
