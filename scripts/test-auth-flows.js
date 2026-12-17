require('dotenv').config();
const mongoose = require('mongoose');

const User = require('../models/Login');
const PasswordToken = require('../models/PasswordToken');
const OutboundEmail = require('../models/OutboundEmail');
const Result = require('../models/ResultSchema');
const SurveyResponse = require('../models/suvey-response');
const Test = require('../models/TestsSchema');
const { createToken } = require('../utils/tokens');

const API = process.env.TEST_API_BASE || `http://localhost:${process.env.PORT || 4010}`;
const ORIGIN = process.env.TEST_ORIGIN || 'http://localhost:4000';
let csrfToken = '';
let csrfCookie = '';

const results = [];
function check(name, ok, extra = '') {
  results.push({ name, ok, extra });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${extra ? `  ${extra}` : ''}`);
}

function parseSetCookie(headers) {
  const list = typeof headers.getSetCookie === 'function'
    ? headers.getSetCookie()
    : [headers.get('set-cookie')].filter(Boolean);
  for (const item of list) {
    const match = /^cmp_csrf=([^;]+)/.exec(item || '');
    if (match) return match[1];
  }
  return '';
}

function captureSessionCookie(headers) {
  const list = typeof headers.getSetCookie === 'function'
    ? headers.getSetCookie()
    : [headers.get('set-cookie')].filter(Boolean);
  for (const item of list) {
    const match = /^cmp_session=([^;]*)/.exec(item || '');
    if (match) return match[1];
  }
  return null;
}

function cookieHeader(session) {
  return session ? `cmp_csrf=${csrfCookie}; cmp_session=${session}` : `cmp_csrf=${csrfCookie}`;
}

async function freshCsrf() {
  const res = await fetch(`${API}/auth/csrf`, { headers: { Origin: ORIGIN } });
  const data = await res.json();
  csrfToken = data.token;
  csrfCookie = parseSetCookie(res.headers);
  return csrfToken;
}

function authHeaders(extra = {}) {
  return {
    'Content-Type': 'application/json',
    Origin: ORIGIN,
    'x-csrf-token': csrfToken,
    Cookie: `cmp_csrf=${csrfCookie}`,
    ...extra,
  };
}

async function post(path, body, headers = {}) {
  const res = await fetch(`${API}${path}`, {
    method: 'POST',
    headers: authHeaders(headers),
    body: JSON.stringify(body || {}),
  });
  let data = null;
  try {
    data = await res.json();
  } catch {}
  return { res, data };
}

async function get(path, token, cookie) {
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  if (cookie) headers.Cookie = cookie;
  const res = await fetch(`${API}${path}`, { headers });
  let data = null;
  try {
    data = await res.json();
  } catch {}
  return { res, data };
}

function randomPhone() {
  return `9${String(Math.floor(100000000 + Math.random() * 899999999))}`;
}

async function main() {
  await mongoose.connect(process.env.MONGO_URI);
  const stamp = Date.now();
  const emailA = `authtest.a.${stamp}@example.com`;
  const emailB = `authtest.b.${stamp}@example.com`;
  const createdIds = [];

  try {
    await freshCsrf();
    check('csrf token issued', Boolean(csrfToken && csrfCookie));

    // 0) check-email for unknown address
    const chkUnknown = await post('/auth/check-email', { email: emailA });
    check(
      'check-email reports unknown email',
      chkUnknown.res.status === 200 &&
        chkUnknown.data.Status === true &&
        chkUnknown.data.Exists === false
    );

    // 1) new signup: new accounts get a session cookie immediately, but the
    // response body is byte-identical for new and existing addresses.
    const signup = await post('/auth/signup', {
      fullName: 'Auth Test A',
      email: emailA,
      phone: randomPhone(),
      className: '12',
      consent: true,
    });
    const sessionA = captureSessionCookie(signup.res.headers);
    check(
      'new signup returns generic 200 + session cookie',
      signup.res.status === 200 && Boolean(sessionA) && !signup.data.Token && !signup.data.Existing,
      `status=${signup.res.status}`
    );

    const meA = await get('/auth/me', null, cookieHeader(sessionA));
    const userA = meA.data && meA.data.User;
    if (userA && userA.id) createdIds.push(userA.id);
    check('new signup has no password', userA && userA.hasPassword === false);
    check('new signup not email verified', userA && userA.emailVerified === false);

    const setEmail = await OutboundEmail.findOne({ to: emailA, kind: /^set_password:/ }).lean();
    check('set-password email queued', Boolean(setEmail));

    // 2) check-email for registered address
    await freshCsrf();
    const chkKnown = await post('/auth/check-email', { email: emailA });
    check(
      'check-email reports registered email',
      chkKnown.res.status === 200 &&
        chkKnown.data.Status === true &&
        chkKnown.data.Exists === true
    );

    // 3) duplicate email
    await freshCsrf();
    const dup = await post('/auth/signup', {
      fullName: 'Auth Test A',
      email: emailA,
      phone: randomPhone(),
      className: '12',
      consent: true,
    });
    check(
      'duplicate signup is generic + no session',
      dup.res.status === 200 && !dup.data.Token && !dup.data.Existing && !captureSessionCookie(dup.res.headers)
    );

    const loginEmail = await OutboundEmail.findOne({ to: emailA, kind: /^login_link:/ }).lean();
    check('duplicate signup sends login link', Boolean(loginEmail));

    // 3) magic link consume + reuse
    const magicToken = await createToken(userA.id, 'login');
    await freshCsrf();
    const consume = await post('/auth/consume-link', { token: magicToken });
    check('magic link logs in', consume.res.status === 200 && Boolean(consume.data.Token));
    await freshCsrf();
    const consumeAgain = await post('/auth/consume-link', { token: magicToken });
    check('magic link cannot be reused', consumeAgain.res.status === 400 && consumeAgain.data.Code === 'INVALID_TOKEN');

    // 4) token expiry
    await freshCsrf();
    const expiredRaw = await createToken(userA.id, 'set_password');
    await PasswordToken.updateOne(
      { tokenHash: require('crypto').createHash('sha256').update(expiredRaw).digest('hex') },
      { $set: { expiresAt: new Date(Date.now() - 60000) } }
    );
    const expired = await post('/auth/set-password', {
      token: expiredRaw,
      password: 'longenough1',
      confirmPassword: 'longenough1',
    });
    check('expired token rejected', expired.res.status === 400 && expired.data.Code === 'INVALID_TOKEN');

    // 5) set password success + token reuse
    await freshCsrf();
    const resetRaw = await createToken(userA.id, 'set_password');
    const setOk = await post('/auth/set-password', {
      token: resetRaw,
      password: 'longenough1',
      confirmPassword: 'longenough1',
    });
    check('set password succeeds + session', setOk.res.status === 200 && Boolean(setOk.data.Token) && setOk.data.User.emailVerified === true);
    const tokenA2 = setOk.data.Token;

    await freshCsrf();
    const setAgain = await post('/auth/set-password', {
      token: resetRaw,
      password: 'longenough1',
      confirmPassword: 'longenough1',
    });
    check('set-password token is single use', setAgain.res.status === 400 && setAgain.data.Code === 'INVALID_TOKEN');

    // 6) email login
    await freshCsrf();
    const badLogin = await post('/auth/login-email', { email: emailA, password: 'wrong-password' });
    check('bad password is generic 401', badLogin.res.status === 401 && badLogin.data.Msg === 'Invalid email or password');

    await freshCsrf();
    const goodLogin = await post('/auth/login-email', { email: emailA, password: 'longenough1' });
    check('email login succeeds', goodLogin.res.status === 200 && Boolean(goodLogin.data.Token));
    const tokenALogin = goodLogin.data.Token;

    // 7) user B
    await freshCsrf();
    const signupB = await post('/auth/signup', {
      fullName: 'Auth Test B',
      email: emailB,
      phone: randomPhone(),
      className: '11',
      consent: true,
    });
    const sessionB = captureSessionCookie(signupB.res.headers);
    const meB = await get('/auth/me', null, cookieHeader(sessionB));
    const userB = meB.data && meB.data.User;
    if (userB && userB.id) createdIds.push(userB.id);
    check('second user signs up with a session', signupB.res.status === 200 && Boolean(sessionB));

    await freshCsrf();
    const tokenBRaw = await createToken(userB.id, 'login');
    const loginB = await post('/auth/consume-link', { token: tokenBRaw });
    const tokenB = loginB.data && loginB.data.Token;

    // 8) attempts + ownership
    const test = await Test.findOne({}).lean();
    if (!test) throw new Error('No test found in database to build an attempt');

    const attempt = await SurveyResponse.create({
      username: emailA,
      user_id: userA.id,
      surveyId: test.surveyId,
      answers: [{ questionId: 'q1', value: 1 }],
      scores: {},
    });
    const result = await Result.create({
      surveyId: test.surveyId,
      userId: emailA,
      user_id: userA.id,
      attemptId: attempt._id,
      overallSummary: 'Extraversion: 10, Openness: 8',
      traitBreakdown: [
        { trait: 'Extraversion', score: '10', description: 'test' },
        { trait: 'Openness', score: '8', description: 'test' },
      ],
    });

    const noAuth = await get(`/api/users/attempts/${attempt._id}`);
    check('reports require auth', noAuth.res.status === 401);

    const owner = await get(`/api/users/attempts/${attempt._id}`, tokenALogin);
    check('owner can open report', owner.res.status === 200 && owner.data.Report && owner.data.Report.testName === test.name);

    const stranger = await get(`/api/users/attempts/${attempt._id}`, tokenB);
    check('other user cannot open report', stranger.res.status === 404);

    const ownerList = await get('/api/users/attempts', tokenALogin);
    check('owner list includes attempt', ownerList.res.status === 200 && ownerList.data.Data.some((r) => r.attemptId === String(attempt._id)));

    const strangerList = await get('/api/users/attempts', tokenB);
    check('other user list is empty', strangerList.res.status === 200 && strangerList.data.Data.length === 0);

    const pdf = await fetch(`${API}/api/users/attempts/${attempt._id}/pdf`, {
      headers: { Authorization: `Bearer ${tokenALogin}` },
    });
    const pdfBuf = Buffer.from(await pdf.arrayBuffer());
    check('owner can download PDF', pdf.status === 200 && pdfBuf.slice(0, 4).toString() === '%PDF');

    await Result.deleteOne({ _id: result._id });
    await SurveyResponse.deleteOne({ _id: attempt._id });
  } finally {
    await OutboundEmail.deleteMany({ to: { $in: [emailA, emailB] } });
    await PasswordToken.deleteMany({ userId: { $in: createdIds } });
    await Result.deleteMany({ userId: { $in: [emailA, emailB] } });
    await SurveyResponse.deleteMany({ username: { $in: [emailA, emailB] } });
    await User.deleteMany({ email: { $in: [emailA, emailB] } });
    await mongoose.disconnect();
  }

  const failed = results.filter((r) => !r.ok);
  console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
  if (failed.length) process.exit(1);
}

main().catch((err) => {
  console.error('Test run failed:', err);
  process.exit(1);
});
