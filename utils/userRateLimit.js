const rateLimit = require('express-rate-limit');
const { ipKeyGenerator } = require('express-rate-limit');
const Redis = require('ioredis');

const FIFTEEN_MINUTES_MS = 15 * 60 * 1000;
const ONE_DAY_MS = 24 * 60 * 60 * 1000;

const INCREMENT_SCRIPT = `
local current = redis.call('INCR', KEYS[1])
local ttl = redis.call('PTTL', KEYS[1])
if current == 1 or ttl < 0 then
  redis.call('PEXPIRE', KEYS[1], ARGV[1])
  ttl = tonumber(ARGV[1])
end
return { current, ttl }
`;

const DECREMENT_SCRIPT = `
local current = tonumber(redis.call('GET', KEYS[1]) or '0')
if current > 0 then
  return redis.call('DECR', KEYS[1])
end
return 0
`;

let sharedRedisClient = null;

function getRateLimitRedisClient() {
  if (sharedRedisClient) return sharedRedisClient;

  const port = Number.parseInt(process.env.REDIS_PORT || '', 10);
  const client = new Redis({
    host: process.env.REDIS_HOST || '127.0.0.1',
    port: Number.isFinite(port) && port > 0 ? port : 6379,
    password: process.env.REDIS_PASSWORD || undefined,
    enableReadyCheck: false,
    // Unlike the long-lived cache client, limiter commands must fail promptly
    // instead of hanging a request indefinitely when Redis is unavailable.
    maxRetriesPerRequest: 1,
    connectTimeout: 2000,
    commandTimeout: 2000,
    retryStrategy(times) {
      return Math.min(times * 50, 2000);
    },
  });

  client.on('error', (err) => {
    console.error('Rate-limit Redis error:', err.message || err);
  });

  sharedRedisClient = client;
  return client;
}

class RedisRateLimitStore {
  constructor({ prefix, windowMs, client = null } = {}) {
    if (!prefix || typeof prefix !== 'string') {
      throw new Error('RedisRateLimitStore requires a non-empty prefix');
    }
    if (!Number.isFinite(windowMs) || windowMs <= 0) {
      throw new Error('RedisRateLimitStore requires a positive windowMs');
    }
    this.prefix = prefix;
    this.windowMs = windowMs;
    this.client = client;
  }

  init(options) {
    if (options && Number.isFinite(options.windowMs) && options.windowMs > 0) {
      this.windowMs = options.windowMs;
    }
  }

  redisKey(key) {
    return `${this.prefix}:${key}`;
  }

  resolveClient() {
    if (!this.client) {
      this.client = getRateLimitRedisClient();
    }
    return this.client;
  }

  async increment(key) {
    const windowMs = Math.round(this.windowMs);
    const result = await this.resolveClient().eval(
      INCREMENT_SCRIPT,
      1,
      this.redisKey(key),
      String(windowMs)
    );

    const totalHits = Number(Array.isArray(result) ? result[0] : result);
    if (!Number.isFinite(totalHits) || totalHits < 1) {
      throw new Error('Unexpected Redis rate-limit increment result');
    }

    const reportedTtlMs = Number(Array.isArray(result) ? result[1] : NaN);
    const ttlMs =
      Number.isFinite(reportedTtlMs) && reportedTtlMs > 0
        ? reportedTtlMs
        : windowMs;

    return {
      totalHits,
      resetTime: new Date(Date.now() + ttlMs),
    };
  }

  async decrement(key) {
    await this.resolveClient().eval(DECREMENT_SCRIPT, 1, this.redisKey(key));
  }

  async resetKey(key) {
    await this.resolveClient().del(this.redisKey(key));
  }
}

function readPositiveInt(name, fallback) {
  const raw = process.env[name];
  if (raw === undefined || raw === null || String(raw).trim() === '') {
    return fallback;
  }
  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

function getRateLimitConfig() {
  return {
    entryBurst: {
      limit: readPositiveInt('USER_ENTRY_BURST_LIMIT', 10),
      windowMs: FIFTEEN_MINUTES_MS,
      message:
        'Too many survey submissions from this account. Please try again later.',
    },
    entryDaily: {
      limit: readPositiveInt('USER_ENTRY_DAILY_LIMIT', 30),
      windowMs: ONE_DAY_MS,
      message:
        'Daily survey submission limit reached for this account. Please try again later.',
    },
    attemptsRead: {
      limit: readPositiveInt('USER_ATTEMPTS_READ_LIMIT', 60),
      windowMs: FIFTEEN_MINUTES_MS,
      message:
        'Too many report requests from this account. Please try again later.',
    },
    reportEmail: {
      limit: readPositiveInt('USER_REPORT_EMAIL_LIMIT', 5),
      windowMs: FIFTEEN_MINUTES_MS,
      message:
        'Too many report email requests from this account. Please try again later.',
    },
  };
}

function userRateLimitKey(req) {
  const user = req && req.user ? req.user : {};
  const userId = user.sub || user.id || user._id;
  if (userId !== undefined && userId !== null && String(userId).trim()) {
    return `user:${String(userId)}`;
  }

  // Authenticated user routes are the intended callers. If a route is ever
  // mounted without req.user, fall back to a normalized IP key.
  const ip = req && typeof req.ip === 'string' && req.ip ? req.ip : 'unknown';
  return `ip:${ipKeyGenerator(ip)}`;
}

function createUserRateLimiter({
  prefix,
  limit,
  windowMs,
  message = 'Too many requests from this account. Please try again later.',
  client = null,
}) {
  if (!prefix || typeof prefix !== 'string') {
    throw new Error('createUserRateLimiter requires a non-empty prefix');
  }
  if (!Number.isInteger(limit) || limit <= 0) {
    throw new Error('createUserRateLimiter requires a positive integer limit');
  }
  if (!Number.isFinite(windowMs) || windowMs <= 0) {
    throw new Error('createUserRateLimiter requires a positive windowMs');
  }

  const store = new RedisRateLimitStore({ prefix, windowMs, client });
  const limiter = rateLimit({
    windowMs,
    limit,
    standardHeaders: true,
    legacyHeaders: false,
    keyGenerator: userRateLimitKey,
    store,
    message: {
      Status: false,
      Error: true,
      Msg: message,
    },
  });

  return function userRateLimitMiddleware(req, res, next) {
    limiter(req, res, (err) => {
      if (!err) return next();

      console.error(`Rate limiter "${prefix}" unavailable:`, err.message || err);
      if (res.headersSent) return next(err);

      res.setHeader('Retry-After', '5');
      return res.status(503).json({
        Status: false,
        Error: true,
        Msg: 'Rate limiting is temporarily unavailable. Please try again shortly.',
      });
    });
  };
}

module.exports = {
  FIFTEEN_MINUTES_MS,
  ONE_DAY_MS,
  INCREMENT_SCRIPT,
  DECREMENT_SCRIPT,
  RedisRateLimitStore,
  getRateLimitRedisClient,
  getRateLimitConfig,
  userRateLimitKey,
  createUserRateLimiter,
};
