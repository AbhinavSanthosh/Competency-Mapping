const crypto = require('crypto');

const CSRF_COOKIE = 'cmp_csrf';

function issueCsrf(res) {
  const token = crypto.randomBytes(32).toString('hex');
  res.cookie(CSRF_COOKIE, token, {
    httpOnly: false,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    maxAge: 2 * 60 * 60 * 1000,
  });
  return token;
}

function requireCsrf(req, res, next) {
  const header = req.headers['x-csrf-token'];
  const cookie = req.cookies ? req.cookies[CSRF_COOKIE] : null;
  if (!header || !cookie || header !== cookie) {
    return res.status(403).json({ Status: false, Msg: 'Invalid CSRF token' });
  }
  return next();
}

function originAllowed(req) {
  const allowed = [
    process.env.FRONTEND_ORIGIN,
    'http://localhost:3000',
    'http://127.0.0.1:3000',
    'http://localhost:3001',
    'http://127.0.0.1:3001',
  ].filter(Boolean);
  const origin = req.headers.origin;
  if (!origin) return true;
  return allowed.includes(origin);
}

function requireSameOrigin(req, res, next) {
  if (!originAllowed(req)) {
    return res.status(403).json({ Status: false, Msg: 'Origin not allowed' });
  }
  return next();
}

module.exports = { CSRF_COOKIE, issueCsrf, requireCsrf, requireSameOrigin };
