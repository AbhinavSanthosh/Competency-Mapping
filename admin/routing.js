// Admin API. All routes require an authenticated admin JWT.
const express = require('express');
const jwt = require('jsonwebtoken');
const cookieParser = require('cookie-parser');
const mongoose = require('mongoose');

const User = require('../models/Login');
const SurveyResponse = require('../models/suvey-response');
const Result = require('../models/ResultSchema');
const Test = require('../models/TestsSchema');
const Question = require('../models/questionsSchema');
const OutboundEmail = require('../models/OutboundEmail');
const AiUsage = require('../models/AiUsage');

const router = express.Router();
router.use(cookieParser());

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------
function escapeRegex(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function intParam(value, fallback, min, max) {
  const parsed = parseInt(value, 10);
  if (Number.isNaN(parsed)) return fallback;
  return Math.min(Math.max(parsed, min), max);
}

function pagination(req, defaultLimit = 25) {
  const page = intParam(req.query.page, 1, 1, 100000);
  const limit = intParam(req.query.limit, defaultLimit, 1, 100);
  return { page, limit, skip: (page - 1) * limit };
}

function sortObject(sortBy, dir) {
  const direction = dir === 'asc' ? 1 : -1;
  return sortBy ? { [sortBy]: direction } : { createdAt: -1 };
}

const USER_PUBLIC_FIELDS =
  'username email name class section rollNo phone roles emailVerified createdAt updatedAt';

// ---------------------------------------------------------------------------
// Admin auth middleware
// ---------------------------------------------------------------------------
router.use('/', async (req, res, next) => {
  try {
    const auth = req.headers.authorization || '';
    const bearer = auth.startsWith('Bearer ') ? auth.slice(7) : null;
    const token =
      bearer || (req.cookies && req.cookies.cmp_session) || (req.cookies && req.cookies.accessToken) || null;

    if (!token) {
      return res.status(401).json({ Status: false, Msg: 'Unauthorized' });
    }

    let payload;
    try {
      payload = jwt.verify(token, process.env.JWT_SECRET, { algorithms: ['HS256'] });
    } catch {
      return res.status(401).json({ Status: false, Msg: 'Invalid token' });
    }

    const id = payload.sub || payload.id;
    if (!id) return res.status(401).json({ Status: false, Msg: 'Unauthorized' });

    const admin = await User.findById(id).select('_id username email name roles').lean();
    if (!admin || !Array.isArray(admin.roles) || !admin.roles.includes('admin')) {
      return res.status(403).json({ Status: false, Msg: 'Forbidden' });
    }

    req.admin = admin;
    return next();
  } catch (err) {
    console.error('Admin auth error:', err.message || err);
    return res.status(500).json({ Status: false, Msg: 'Server error' });
  }
});

// ---------------------------------------------------------------------------
// Overview stats
// ---------------------------------------------------------------------------
router.get('/stats', async (req, res) => {
  try {
    const [
      users,
      responses,
      results,
      emails,
      emailsSent,
      emailsFailed,
      aiCalls,
      aiOk,
      aiFailed,
    ] = await Promise.all([
      User.countDocuments(),
      SurveyResponse.countDocuments(),
      Result.countDocuments(),
      OutboundEmail.countDocuments(),
      OutboundEmail.countDocuments({ status: 'sent' }),
      OutboundEmail.countDocuments({ status: 'failed' }),
      AiUsage.countDocuments(),
      AiUsage.countDocuments({ ok: true }),
      AiUsage.countDocuments({ ok: false }),
    ]);

    const [aiTokens, recentUsers, recentResults] = await Promise.all([
      AiUsage.aggregate([
        {
          $group: {
            _id: null,
            promptTokens: { $sum: '$promptTokens' },
            cachedTokens: { $sum: '$cachedTokens' },
            completionTokens: { $sum: '$completionTokens' },
          },
        },
      ]),
      User.find().sort({ createdAt: -1 }).limit(5).select('username email name roles createdAt').lean(),
      Result.find().sort({ generatedAt: -1 }).limit(5).select('attemptId userId surveyId aiStatus generatedAt').lean(),
    ]);

    const tokenSummary = aiTokens[0] || { promptTokens: 0, cachedTokens: 0, completionTokens: 0 };

    return res.json({
      Status: true,
      Stats: {
        users,
        responses,
        results,
        emails: { total: emails, sent: emailsSent, failed: emailsFailed },
        ai: { calls: aiCalls, ok: aiOk, failed: aiFailed, ...tokenSummary },
      },
      RecentUsers: recentUsers,
      RecentResults: recentResults.map((r) => ({
        attemptId: String(r.attemptId),
        userId: r.userId,
        surveyId: r.surveyId,
        aiStatus: r.aiStatus,
        createdAt: r.generatedAt,
      })),
    });
  } catch (err) {
    console.error('Admin stats error:', err.message || err);
    return res.status(500).json({ Status: false, Msg: err.message || 'Server error' });
  }
});

// ---------------------------------------------------------------------------
// Users list (search / filter / sort / paginate)
// ---------------------------------------------------------------------------
router.get('/users', async (req, res) => {
  try {
    const { page, limit, skip } = pagination(req);
    const search = (req.query.search || '').toString().trim();
    const role = (req.query.role || '').toString().trim();
    const allowedSort = ['name', 'username', 'email', 'class', 'createdAt'];
    const sortBy = allowedSort.includes(req.query.sort) ? req.query.sort : 'createdAt';
    const dir = req.query.dir === 'asc' ? 'asc' : 'desc';

    const filter = {};
    if (search) {
      const rx = new RegExp(escapeRegex(search), 'i');
      filter.$or = [{ name: rx }, { email: rx }, { username: rx }];
    }
    if (role) filter.roles = role;

    const [total, users] = await Promise.all([
      User.countDocuments(filter),
      User.find(filter)
        .sort(sortObject(sortBy, dir))
        .skip(skip)
        .limit(limit)
        .select(USER_PUBLIC_FIELDS)
        .lean(),
    ]);

    // Per-user activity counts (attempts from SurveyResponse, results from Result).
    const keys = [];
    users.forEach((u) => {
      keys.push(String(u.username || ''));
      if (u.email && u.email !== u.username) keys.push(String(u.email));
    });
    const keySet = Array.from(new Set(keys.filter(Boolean)));

    const [attemptGroups, resultGroups] = await Promise.all([
      keySet.length
        ? SurveyResponse.aggregate([
            { $match: { username: { $in: keySet } } },
            { $group: { _id: '$username', count: { $sum: 1 }, last: { $max: '$completedAt' } } },
          ])
        : Promise.resolve([]),
      keySet.length
        ? Result.aggregate([
            { $match: { userId: { $in: keySet } } },
            { $group: { _id: '$userId', count: { $sum: 1 } } },
          ])
        : Promise.resolve([]),
    ]);

    const attemptMap = {};
    attemptGroups.forEach((g) => {
      attemptMap[String(g._id)] = { count: g.count, last: g.last };
    });
    const resultMap = {};
    resultGroups.forEach((g) => {
      resultMap[String(g._id)] = g.count;
    });

    const data = users.map((u) => {
      const attemptA = attemptMap[String(u.username)] || { count: 0, last: null };
      const attemptB = u.email && u.email !== u.username ? attemptMap[String(u.email)] || { count: 0, last: null } : { count: 0, last: null };
      const resultA = resultMap[String(u.username)] || 0;
      const resultB = u.email && u.email !== u.username ? resultMap[String(u.email)] || 0 : 0;
      const last = [attemptA.last, attemptB.last].filter(Boolean).sort((a, b) => new Date(b) - new Date(a))[0] || null;

      return {
        id: String(u._id),
        username: u.username,
        email: u.email,
        name: u.name,
        class: u.class,
        section: u.section || null,
        rollNo: u.rollNo ?? null,
        phone: u.phone || null,
        roles: u.roles || [],
        emailVerified: !!u.emailVerified,
        createdAt: u.createdAt,
        attemptsCount: attemptA.count + attemptB.count,
        resultsCount: resultA + resultB,
        lastAttemptAt: last,
      };
    });

    return res.json({ Status: true, total, page, limit, Users: data });
  } catch (err) {
    console.error('Admin users error:', err.message || err);
    return res.status(500).json({ Status: false, Msg: err.message || 'Server error' });
  }
});

// ---------------------------------------------------------------------------
// User detail (answers + results)
// ---------------------------------------------------------------------------
router.get('/users/:id', async (req, res) => {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(404).json({ Status: false, Msg: 'User not found' });
    }

    const user = await User.findById(id).select(USER_PUBLIC_FIELDS).lean();
    if (!user) return res.status(404).json({ Status: false, Msg: 'User not found' });

    const match = [{ user_id: user._id }];
    if (user.username) match.push({ username: user.username });
    if (user.email && user.email !== user.username) match.push({ username: user.email });

    const [responses, results] = await Promise.all([
      SurveyResponse.find({ $or: match }).sort({ completedAt: -1 }).limit(100).lean(),
      Result.find({
        userId: { $in: [user.username, user.email].filter(Boolean) },
      })
        .sort({ generatedAt: -1 })
        .limit(100)
        .select('attemptId surveyId aiStatus aiAnalysis.hollandCode overallSummary finalScores traitBreakdown generatedAt')
        .lean(),
    ]);

    const surveyIds = Array.from(
      new Set([
        ...responses.map((r) => r.surveyId),
        ...results.map((r) => r.surveyId),
      ])
    );

    const [tests, questions] = await Promise.all([
      Test.find({ surveyId: { $in: surveyIds } }).select('surveyId name').lean(),
      Question.find({ surveyId: { $in: surveyIds } }).select('surveyId questionId text trait options').lean(),
    ]);

    const testMap = {};
    tests.forEach((t) => {
      testMap[t.surveyId] = t;
    });
    const questionMap = {};
    questions.forEach((q) => {
      if (q.surveyId) questionMap[q.surveyId] = questionMap[q.surveyId] || {};
      questionMap[q.surveyId][q.questionId] = q;
    });

    const attempts = responses.map((r) => {
      const qMap = questionMap[r.surveyId] || {};
      const answers = (r.answers || []).map((a) => {
        const question = qMap[a.questionId];
        let label = a.value == null ? '' : String(a.value);
        let value = a.value;
        if (question) {
          const opt = (question.options || []).find((o) => Number(o.value) === Number(a.value));
          if (opt) label = String(opt.label);
        }
        return {
          questionId: a.questionId,
          text: question ? question.text : '',
          trait: question ? question.trait : '',
          value,
          label,
        };
      });
      return {
        attemptId: String(r._id),
        surveyId: r.surveyId,
        testName: (testMap[r.surveyId] && testMap[r.surveyId].name) || 'Unknown test',
        completedAt: r.completedAt,
        answeredCount: (r.answers || []).length,
        answers,
      };
    });

    const reportResults = results.map((r) => ({
      attemptId: String(r.attemptId),
      surveyId: r.surveyId,
      testName: (testMap[r.surveyId] && testMap[r.surveyId].name) || 'Unknown test',
      aiStatus: r.aiStatus,
      hollandCode: r.aiAnalysis && r.aiAnalysis.hollandCode ? r.aiAnalysis.hollandCode : null,
      overallSummary: r.overallSummary || '',
      finalScores: r.finalScores || {},
      traitBreakdown: r.traitBreakdown || [],
      createdAt: r.generatedAt || null,
    }));

    return res.json({
      Status: true,
      User: {
        id: String(user._id),
        username: user.username,
        email: user.email,
        name: user.name,
        class: user.class,
        section: user.section || null,
        rollNo: user.rollNo ?? null,
        phone: user.phone || null,
        roles: user.roles || [],
        emailVerified: !!user.emailVerified,
        createdAt: user.createdAt,
        updatedAt: user.updatedAt,
      },
      Attempts: attempts,
      Results: reportResults,
    });
  } catch (err) {
    console.error('Admin user detail error:', err.message || err);
    return res.status(500).json({ Status: false, Msg: err.message || 'Server error' });
  }
});

// ---------------------------------------------------------------------------
// Results list
// ---------------------------------------------------------------------------
router.get('/results', async (req, res) => {
  try {
    const { page, limit, skip } = pagination(req, 25);
    const search = (req.query.search || '').toString().trim();
    const aiStatus = (req.query.aiStatus || '').toString().trim();
    const surveyId = (req.query.surveyId || '').toString().trim();
    const dir = req.query.dir === 'asc' ? 'asc' : 'desc';

    const filter = {};
    if (surveyId) filter.surveyId = surveyId;
    if (aiStatus) filter.aiStatus = aiStatus;
    if (search) {
      const rx = new RegExp(escapeRegex(search), 'i');
      const ors = [{ userId: rx }, { overallSummary: rx }];
      if (mongoose.Types.ObjectId.isValid(search)) {
        ors.push({ attemptId: new mongoose.Types.ObjectId(search) });
      }
      filter.$or = ors;
    }

    const [total, results] = await Promise.all([
      Result.countDocuments(filter),
      Result.find(filter)
        .sort(sortObject('generatedAt', dir))
        .skip(skip)
        .limit(limit)
        // Keep the list payload light — skip aiAnalysis/advanced and only pull
        // the nested Holland code we actually display.
        .select('attemptId userId user_id surveyId aiStatus aiAnalysis.hollandCode overallSummary generatedAt')
        .lean(),
    ]);

    const userIds = Array.from(new Set(results.map((r) => String(r.userId || '')).filter(Boolean)));
    const surveyIds = Array.from(new Set(results.map((r) => String(r.surveyId || '')).filter(Boolean)));

    const [users, tests] = await Promise.all([
      userIds.length
        ? User.find({ $or: [{ username: { $in: userIds } }, { email: { $in: userIds } }] })
            .select('username email name').lean()
        : Promise.resolve([]),
      surveyIds.length
        ? Test.find({ surveyId: { $in: surveyIds } }).select('surveyId name').lean()
        : Promise.resolve([]),
    ]);

    const userMap = {};
    users.forEach((u) => {
      userMap[String(u.username)] = u;
      userMap[String(u.email)] = u;
    });
    const testMap = {};
    tests.forEach((t) => {
      testMap[t.surveyId] = t;
    });

    const data = results.map((r) => {
      const owner =
        (r.user_id && userMap[String(r.user_id)]) ||
        userMap[String(r.userId)] ||
        null;
      return {
        attemptId: String(r.attemptId),
        userId: r.userId,
        userName: owner ? owner.name : r.userId,
        userEmail: owner ? owner.email : r.userId,
        surveyId: r.surveyId,
        testName: (testMap[r.surveyId] && testMap[r.surveyId].name) || 'Unknown test',
        aiStatus: r.aiStatus,
        hollandCode: r.aiAnalysis && r.aiAnalysis.hollandCode ? r.aiAnalysis.hollandCode : null,
        overallSummary: r.overallSummary || '',
        createdAt: r.generatedAt || null,
      };
    });

    return res.json({ Status: true, total, page, limit, Results: data });
  } catch (err) {
    console.error('Admin results error:', err.message || err);
    return res.status(500).json({ Status: false, Msg: err.message || 'Server error' });
  }
});

// ---------------------------------------------------------------------------
// Result detail (full report for one attempt)
// ---------------------------------------------------------------------------
router.get('/results/:attemptId', async (req, res) => {
  try {
    const { attemptId } = req.params;
    if (!mongoose.Types.ObjectId.isValid(attemptId)) {
      return res.status(404).json({ Status: false, Msg: 'Result not found' });
    }

    const result = await Result.findOne({ attemptId }).lean();
    if (!result) return res.status(404).json({ Status: false, Msg: 'Result not found' });

    const [test, user] = await Promise.all([
      Test.findOne({ surveyId: result.surveyId }).select('surveyId name level description').lean(),
      result.user_id
        ? User.findById(result.user_id).select('username email name').lean()
        : User.findOne({
            $or: [{ username: result.userId }, { email: result.userId }],
          }).select('username email name').lean(),
    ]);

    return res.json({
      Status: true,
      Result: {
        attemptId: String(result.attemptId),
        userId: result.userId,
        user: user
          ? { name: user.name, email: user.email, username: user.username }
          : { name: result.userId, email: result.userId, username: result.userId },
        test: test
          ? { surveyId: test.surveyId, name: test.name, level: test.level }
          : { surveyId: result.surveyId, name: 'Unknown test', level: null },
        aiStatus: result.aiStatus,
        aiStartedAt: result.aiStartedAt || null,
        aiCompletedAt: result.aiCompletedAt || null,
        overallSummary: result.overallSummary || '',
        hollandCode: result.aiAnalysis && result.aiAnalysis.hollandCode ? result.aiAnalysis.hollandCode : null,
        finalScores: result.finalScores || {},
        traitBreakdown: result.traitBreakdown || [],
        advanced: result.advanced || {},
        aiAnalysis: result.aiAnalysis || null,
        createdAt: result.generatedAt || null,
        generatedAt: result.generatedAt || null,
      },
    });
  } catch (err) {
    console.error('Admin result detail error:', err.message || err);
    return res.status(500).json({ Status: false, Msg: err.message || 'Server error' });
  }
});

// ---------------------------------------------------------------------------
// SMTP usage (OutboundEmail)
// ---------------------------------------------------------------------------
router.get('/emails', async (req, res) => {
  try {
    const { page, limit, skip } = pagination(req, 25);
    const search = (req.query.search || '').toString().trim();
    const status = (req.query.status || '').toString().trim();
    const allowedSort = ['createdAt', 'to', 'status'];
    const sortBy = allowedSort.includes(req.query.sort) ? req.query.sort : 'createdAt';
    const dir = req.query.dir === 'asc' ? 'asc' : 'desc';

    const filter = {};
    if (status) filter.status = status;
    if (search) {
      const rx = new RegExp(escapeRegex(search), 'i');
      filter.$or = [{ to: rx }, { kind: rx }, { subject: rx }];
    }

    const [total, rows, summary] = await Promise.all([
      OutboundEmail.countDocuments(filter),
      OutboundEmail.find(filter)
        .sort(sortObject(sortBy, dir))
        .skip(skip)
        .limit(limit)
        .select('to subject kind status provider error attempts sentAt createdAt')
        .lean(),
      OutboundEmail.aggregate([
        { $group: { _id: '$status', count: { $sum: 1 } } },
      ]),
    ]);

    const statusSummary = { sent: 0, failed: 0, pending: 0 };
    summary.forEach((s) => {
      statusSummary[s._id] = s.count;
    });

    return res.json({
      Status: true,
      total,
      page,
      limit,
      Summary: statusSummary,
      Emails: rows,
    });
  } catch (err) {
    console.error('Admin emails error:', err.message || err);
    return res.status(500).json({ Status: false, Msg: err.message || 'Server error' });
  }
});

// ---------------------------------------------------------------------------
// AI usage (AiUsage)
// ---------------------------------------------------------------------------
router.get('/ai', async (req, res) => {
  try {
    const { page, limit, skip } = pagination(req, 25);
    const search = (req.query.search || '').toString().trim();
    const ok = req.query.ok;
    const allowedSort = ['createdAt', 'durationMs', 'promptTokens', 'completionTokens'];
    const sortBy = allowedSort.includes(req.query.sort) ? req.query.sort : 'createdAt';
    const dir = req.query.dir === 'asc' ? 'asc' : 'desc';

    const filter = {};
    if (ok === 'true') filter.ok = true;
    if (ok === 'false') filter.ok = false;
    if (search) {
      const rx = new RegExp(escapeRegex(search), 'i');
      filter.$or = [{ attemptId: rx }, { model: rx }, { error: rx }];
    }

    const [total, rows, summary] = await Promise.all([
      AiUsage.countDocuments(filter),
      AiUsage.find(filter)
        .sort(sortObject(sortBy, dir))
        .skip(skip)
        .limit(limit)
        .select('attemptId model reasoningEffort promptTokens cachedTokens cacheHitRatePct completionTokens reasoningTokens durationMs ok error status createdAt')
        .lean(),
      AiUsage.aggregate([
        {
          $group: {
            _id: null,
            calls: { $sum: 1 },
            ok: { $sum: { $cond: ['$ok', 1, 0] } },
            failed: { $sum: { $cond: ['$ok', 0, 1] } },
            promptTokens: { $sum: '$promptTokens' },
            cachedTokens: { $sum: '$cachedTokens' },
            completionTokens: { $sum: '$completionTokens' },
            totalDurationMs: { $sum: '$durationMs' },
          },
        },
      ]),
    ]);

    const agg = summary[0] || {
      calls: 0, ok: 0, failed: 0, promptTokens: 0, cachedTokens: 0, completionTokens: 0, totalDurationMs: 0,
    };

    return res.json({
      Status: true,
      total,
      page,
      limit,
      Summary: {
        calls: agg.calls,
        ok: agg.ok,
        failed: agg.failed,
        promptTokens: agg.promptTokens,
        cachedTokens: agg.cachedTokens,
        completionTokens: agg.completionTokens,
        avgDurationMs: agg.calls ? Math.round(agg.totalDurationMs / agg.calls) : 0,
      },
      Usage: rows,
    });
  } catch (err) {
    console.error('Admin AI usage error:', err.message || err);
    return res.status(500).json({ Status: false, Msg: err.message || 'Server error' });
  }
});

// ---------------------------------------------------------------------------
// Test creation (legacy) — kept behind admin auth
// ---------------------------------------------------------------------------
router.use('/new-test', require('./test-entry'));

module.exports = router;
