const jwt = require('jsonwebtoken');

const SESSION_COOKIE = 'cmp_session';
const SESSION_DAYS = 7;
const MAX_AGE_MS = SESSION_DAYS * 24 * 60 * 60 * 1000;

function signSession(user) {
  return jwt.sign(
    {
      id: user._id,
      sub: String(user._id),
      username: user.username,
      email: user.email,
      roles: user.roles || ['student'],
    },
    process.env.JWT_SECRET,
    { expiresIn: `${SESSION_DAYS}d` }
  );
}

function cookieOptions() {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    maxAge: MAX_AGE_MS,
  };
}

function setSessionCookie(res, token) {
  res.cookie(SESSION_COOKIE, token, cookieOptions());
}

function clearSessionCookie(res) {
  res.clearCookie(SESSION_COOKIE, { path: '/' });
}

function verifyToken(token) {
  if (!token) return null;
  try {
    return jwt.verify(token, process.env.JWT_SECRET);
  } catch {
    return null;
  }
}

function tokenFromRequest(req) {
  const auth = req.headers.authorization || '';
  if (auth.startsWith('Bearer ')) return auth.slice(7);
  if (req.cookies && req.cookies[SESSION_COOKIE]) return req.cookies[SESSION_COOKIE];
  return null;
}

async function resolveUser(req) {
  const payload = verifyToken(tokenFromRequest(req));
  if (!payload) return null;
  const User = require('../models/Login');
  const id = payload.sub || payload.id;
  if (!id) return null;
  return User.findById(id).lean();
}

function publicUser(user) {
  if (!user) return null;
  return {
    id: String(user._id),
    username: user.username,
    name: user.name,
    fullName: user.name,
    email: user.email,
    phone: user.phone || null,
    class: user.class,
    roles: user.roles || ['student'],
    emailVerified: !!user.emailVerified,
    hasPassword: !!user.passwordHash,
  };
}

module.exports = {
  SESSION_COOKIE,
  MAX_AGE_MS,
  signSession,
  setSessionCookie,
  clearSessionCookie,
  verifyToken,
  tokenFromRequest,
  resolveUser,
  publicUser,
};
