const express = require('express');
const Joi = require('joi');
const cookieParser = require('cookie-parser');
const rateLimit = require('express-rate-limit');

const User = require('../models/Login');
const OutboundEmail = require('../models/OutboundEmail');
const { hashPassword, verifyPassword } = require('../utils/password');
const {
  signSession,
  setSessionCookie,
  clearSessionCookie,
  resolveUser,
  revokeSessions,
  publicUser,
} = require('../utils/session');
const { issueCsrf, requireCsrf, requireSameOrigin } = require('../utils/csrf');
const { createToken, consumeToken } = require('../utils/tokens');
const { sendMailLogged } = require('../utils/mailer');
const {
  passwordSetEmail,
  loginLinkEmail,
  forgotPasswordEmail,
} = require('../utils/emailTemplates');

const router = express.Router();
router.use(cookieParser());

const GENERIC_LINK_MSG =
  "If this email is registered, we've sent you a link to log in.";

// Minimum gap between set-password emails for the same account.
const PASSWORD_LINK_COOLDOWN_MS = 10 * 60 * 1000;

function appBaseUrl() {
  return (process.env.APP_BASE_URL || 'http://localhost:4000').replace(/\/+$/, '');
}

function normalizePhone(input) {
  const digits = String(input || '').replace(/\D/g, '');
  const local =
    digits.length === 12 && digits.startsWith('91') ? digits.slice(2) : digits;
  return /^[6-9]\d{9}$/.test(local) ? local : null;
}

function normalizeEmail(input) {
  return String(input || '').trim().toLowerCase();
}

function rateLimiter(limit) {
  return rateLimit({
    windowMs: 15 * 60 * 1000,
    limit,
    standardHeaders: true,
    legacyHeaders: false,
    message: { Status: false, Msg: 'Too many attempts. Please try again later.' },
  });
}

function emailLimiter(limit) {
  return rateLimit({
    windowMs: 15 * 60 * 1000,
    limit,
    standardHeaders: true,
    legacyHeaders: false,
    keyGenerator: (req) => {
      const email = normalizeEmail(req.body && req.body.email);
      return email ? `email:${email}` : `ip:${req.ip}`;
    },
    message: { Status: false, Msg: 'Too many attempts. Please try again later.' },
  });
}

const ipLimiter = rateLimiter(60);
const sensitiveIpLimiter = rateLimiter(30);
const linkEmailLimiter = emailLimiter(5);

function sessionResponse(user) {
  const token = signSession(user);
  return {
    Status: true,
    Token: token,
    User: publicUser(user),
  };
}

async function safeSend(build) {
  try {
    await build();
  } catch (err) {
    console.error('Email trigger failed:', err.message || err);
  }
}

async function passwordLinkSentRecently(userId) {
  const sent = await OutboundEmail.findOne({
    kind: new RegExp(`^set_password:${String(userId)}:`),
  })
    .sort({ createdAt: -1 })
    .lean();
  if (!sent) return false;
  return Date.now() - new Date(sent.createdAt).getTime() < PASSWORD_LINK_COOLDOWN_MS;
}

async function invalidatePasswordTokens(userId) {
  const PasswordToken = require('../models/PasswordToken');
  await PasswordToken.updateMany(
    { userId, purpose: 'set_password', usedAt: null },
    { $set: { usedAt: new Date() } }
  );
}

async function sendPasswordEmail(user, rawToken) {
  const link = `${appBaseUrl()}/auth/set-password?token=${encodeURIComponent(rawToken)}`;
  const email = passwordSetEmail({ firstName: String(user.name).split(' ')[0], link });
  await sendMailLogged({
    to: user.email,
    subject: 'Set your password',
    kind: `set_password:${user._id}:${Date.now()}`,
    html: email.html,
    text: email.text,
  });
}

async function sendLoginEmail(user, rawToken) {
  const link = `${appBaseUrl()}/auth/magic?token=${encodeURIComponent(rawToken)}`;
  const email = loginLinkEmail({ firstName: String(user.name).split(' ')[0], link });
  await sendMailLogged({
    to: user.email,
    subject: 'Log in to Competency Mapping',
    kind: `login_link:${user._id}:${Date.now()}`,
    html: email.html,
    text: email.text,
  });
}

async function sendForgotEmail(user, rawToken) {
  const link = `${appBaseUrl()}/auth/set-password?token=${encodeURIComponent(rawToken)}`;
  const email = forgotPasswordEmail({ firstName: String(user.name).split(' ')[0], link });
  await sendMailLogged({
    to: user.email,
    subject: 'Reset your Competency Mapping password',
    kind: `forgot:${user._id}:${Date.now()}`,
    html: email.html,
    text: email.text,
  });
}

const signupSchema = Joi.object({
  fullName: Joi.string().trim().min(2).max(120).required(),
  email: Joi.string().trim().lowercase().email({ tlds: false }).max(160).required(),
  phone: Joi.string().trim().max(20).required(),
  className: Joi.string().trim().min(2).max(60).required(),
  consent: Joi.boolean().valid(true).required(),
});

router.get('/csrf', (req, res) => {
  const token = issueCsrf(res);
  res.json({ Status: true, token });
});

router.post(
  '/signup',
  ipLimiter,
  linkEmailLimiter,
  requireSameOrigin,
  requireCsrf,
  async (req, res) => {
    try {
      const { error, value } = signupSchema.validate(req.body || {}, { abortEarly: false });
      if (error) {
        return res.status(400).json({ Status: false, Msg: 'Please check the form and try again.' });
      }

      const email = normalizeEmail(value.email);
      const phone = normalizePhone(value.phone);
      if (!phone) {
        return res.status(400).json({ Status: false, Msg: 'Enter a valid 10-digit Indian mobile number.' });
      }

      const existing = await User.findOne({ email }).lean();
      if (existing) {
        const raw = await createToken(existing._id, 'login');
        await safeSend(() => sendLoginEmail(existing, raw));
        return res.json({ Status: true, Msg: GENERIC_LINK_MSG });
      }

      let user;
      try {
        user = await User.create({
          username: email,
          email,
          name: value.fullName,
          class: value.className,
          phone,
          passwordHash: null,
          emailVerified: false,
          roles: ['student'],
        });
      } catch (err) {
        if (err && err.code === 11000) {
          const found = await User.findOne({ email }).lean();
          if (found) {
            const raw = await createToken(found._id, 'login');
            await safeSend(() => sendLoginEmail(found, raw));
          }
          return res.json({ Status: true, Msg: GENERIC_LINK_MSG });
        }
        throw err;
      }

      if (!(await passwordLinkSentRecently(user._id))) {
        const raw = await createToken(user._id, 'set_password');
        await safeSend(() => sendPasswordEmail(user, raw));
      }

      const payload = sessionResponse(user);
      setSessionCookie(res, payload.Token);
      // Same body for new and existing addresses so the endpoint does not
      // reveal which emails are registered.
      return res.json({ Status: true, Msg: GENERIC_LINK_MSG });
    } catch (err) {
      console.error('Signup error:', err.message || err);
      return res.status(500).json({ Status: false, Msg: 'Something went wrong. Please try again.' });
    }
  }
);

// Lets the signup form tell the user to log in instead of registering again.
// Note: this intentionally exposes whether an address is registered, at the
// same rate limit as other email-keyed endpoints.
router.post(
  '/check-email',
  ipLimiter,
  emailLimiter(10),
  requireSameOrigin,
  requireCsrf,
  async (req, res) => {
    try {
      const email = normalizeEmail(req.body && req.body.email);
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        return res.status(400).json({ Status: false, Msg: 'Enter a valid email address.' });
      }

      const user = await User.findOne({ email }).select('_id').lean();
      return res.json({ Status: true, Exists: Boolean(user) });
    } catch (err) {
      console.error('Check email error:', err.message || err);
      return res.status(500).json({ Status: false, Msg: 'Something went wrong. Please try again.' });
    }
  }
);

const loginSchema = Joi.object({
  email: Joi.string().trim().lowercase().email({ tlds: false }).required(),
  password: Joi.string().min(1).max(200).required(),
});

router.post(
  '/login-email',
  sensitiveIpLimiter,
  emailLimiter(10),
  requireSameOrigin,
  requireCsrf,
  async (req, res) => {
    const invalid = () => res.status(401).json({ Status: false, Msg: 'Invalid email or password' });
    try {
      const { error, value } = loginSchema.validate(req.body || {});
      if (error) return invalid();

      const user = await User.findOne({ email: normalizeEmail(value.email) });
      if (!user || !user.passwordHash) return invalid();

      const ok = await verifyPassword(user.username, value.password, user.passwordHash);
      if (!ok) return invalid();

      const payload = sessionResponse(user);
      setSessionCookie(res, payload.Token);
      return res.json(payload);
    } catch (err) {
      console.error('Login error:', err.message || err);
      return res.status(500).json({ Status: false, Msg: 'Something went wrong. Please try again.' });
    }
  }
);

const emailOnlySchema = Joi.object({
  email: Joi.string().trim().lowercase().email({ tlds: false }).required(),
});

router.post(
  '/magic-link',
  ipLimiter,
  linkEmailLimiter,
  requireSameOrigin,
  requireCsrf,
  async (req, res) => {
    try {
      const { error, value } = emailOnlySchema.validate(req.body || {});
      if (error) return res.json({ Status: true, Msg: GENERIC_LINK_MSG });

      const user = await User.findOne({ email: normalizeEmail(value.email) }).lean();
      if (user) {
        const raw = await createToken(user._id, 'login');
        await safeSend(() => sendLoginEmail(user, raw));
      }
      return res.json({ Status: true, Msg: GENERIC_LINK_MSG });
    } catch (err) {
      console.error('Magic link error:', err.message || err);
      return res.json({ Status: true, Msg: GENERIC_LINK_MSG });
    }
  }
);

router.post(
  '/forgot',
  ipLimiter,
  linkEmailLimiter,
  requireSameOrigin,
  requireCsrf,
  async (req, res) => {
    try {
      const { error, value } = emailOnlySchema.validate(req.body || {});
      if (error) return res.json({ Status: true, Msg: GENERIC_LINK_MSG });

      const user = await User.findOne({ email: normalizeEmail(value.email) }).lean();
      if (user) {
        const raw = await createToken(user._id, 'set_password');
        await safeSend(() => sendForgotEmail(user, raw));
      }
      return res.json({ Status: true, Msg: GENERIC_LINK_MSG });
    } catch (err) {
      console.error('Forgot error:', err.message || err);
      return res.json({ Status: true, Msg: GENERIC_LINK_MSG });
    }
  }
);

router.post(
  '/resend-password',
  ipLimiter,
  requireSameOrigin,
  requireCsrf,
  async (req, res) => {
    try {
      const user = await resolveUser(req);
      if (!user) {
        return res.status(401).json({ Status: false, Msg: 'Unauthorized' });
      }
      if (await passwordLinkSentRecently(user._id)) {
        // Respect the cooldown but keep the response generic.
        return res.json({ Status: true, Msg: 'If your email is registered, we sent you a link.' });
      }
      await invalidatePasswordTokens(user._id);
      const raw = await createToken(user._id, 'set_password');
      await sendPasswordEmail(user, raw);
      return res.json({ Status: true, Msg: 'If your email is registered, we sent you a link.' });
    } catch (err) {
      console.error('Resend error:', err.message || err);
      return res.json({ Status: true, Msg: 'If your email is registered, we sent you a link.' });
    }
  }
);

const setPasswordSchema = Joi.object({
  token: Joi.string().trim().required(),
  password: Joi.string().min(8).max(200).required(),
  confirmPassword: Joi.string().valid(Joi.ref('password')).required().messages({
    'any.only': 'Passwords do not match',
  }),
});

router.post(
  '/set-password',
  sensitiveIpLimiter,
  requireSameOrigin,
  requireCsrf,
  async (req, res) => {
    try {
      const { error, value } = setPasswordSchema.validate(req.body || {}, { abortEarly: false });
      if (error) {
        return res.status(400).json({
          Status: false,
          Code: 'INVALID_INPUT',
          Msg: 'Password must be at least 8 characters and both fields must match.',
        });
      }

      const token = await consumeToken(value.token, 'set_password');
      if (!token) {
        return res.status(400).json({
          Status: false,
          Code: 'INVALID_TOKEN',
          Msg: 'This link is invalid or has expired.',
        });
      }

      const user = await User.findById(token.userId);
      if (!user) {
        return res.status(400).json({
          Status: false,
          Code: 'INVALID_TOKEN',
          Msg: 'This link is invalid or has expired.',
        });
      }

      user.passwordHash = await hashPassword(value.password);
      user.emailVerified = true;
      await user.save();

      // Setting a password proves mailbox ownership. Revoke every session
      // issued before verification (e.g. whoever signed up with this email).
      const verifiedUser = await revokeSessions(user);

      const payload = sessionResponse(verifiedUser || user);
      setSessionCookie(res, payload.Token);
      return res.json(payload);
    } catch (err) {
      console.error('Set password error:', err.message || err);
      return res.status(500).json({ Status: false, Msg: 'Something went wrong. Please try again.' });
    }
  }
);

const tokenSchema = Joi.object({ token: Joi.string().trim().required() });

router.post(
  '/consume-link',
  sensitiveIpLimiter,
  requireSameOrigin,
  requireCsrf,
  async (req, res) => {
    try {
      const { error, value } = tokenSchema.validate(req.body || {});
      if (error) {
        return res.status(400).json({ Status: false, Code: 'INVALID_TOKEN', Msg: 'This link is invalid or has expired.' });
      }

      const token = await consumeToken(value.token, 'login');
      if (!token) {
        return res.status(400).json({ Status: false, Code: 'INVALID_TOKEN', Msg: 'This link is invalid or has expired.' });
      }

      const user = await User.findById(token.userId);
      if (!user) {
        return res.status(400).json({ Status: false, Code: 'INVALID_TOKEN', Msg: 'This link is invalid or has expired.' });
      }

      let sessionUser = user;
      if (!user.emailVerified) {
        user.emailVerified = true;
        await user.save();
        // Claiming the address revokes sessions issued before verification.
        sessionUser = (await revokeSessions(user)) || user;
      }

      const payload = sessionResponse(sessionUser);
      setSessionCookie(res, payload.Token);
      return res.json(payload);
    } catch (err) {
      console.error('Consume link error:', err.message || err);
      return res.status(500).json({ Status: false, Msg: 'Something went wrong. Please try again.' });
    }
  }
);

router.get('/me', async (req, res) => {
  try {
    const user = await resolveUser(req);
    if (!user) return res.status(401).json({ Status: false, Msg: 'Unauthorized' });
    return res.json({ Status: true, User: publicUser(user) });
  } catch (err) {
    return res.status(401).json({ Status: false, Msg: 'Unauthorized' });
  }
});

router.post('/logout', requireSameOrigin, async (req, res) => {
  try {
    const user = await resolveUser(req);
    if (user) await revokeSessions(user);
  } catch (err) {
    console.error('Logout revoke error:', err.message || err);
  }
  clearSessionCookie(res);
  return res.json({ Status: true });
});

module.exports = router;
