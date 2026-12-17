const {
  computeTraitPercent,
  clampPercent,
  sortTraitsByPercent,
  deriveProfileMetadata,
  selectStrengthsAndWeaknesses,
} = require('./riasecProfile');
const { formatHollandCode } = require('./holland');

function toNumber(value) {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  const parsed = parseFloat(String(value));
  return Number.isFinite(parsed) ? parsed : null;
}

function resolveTraitMax(result, trait, score, explicitMax) {
  const directMax = toNumber(explicitMax);
  if (directMax !== null && directMax > 0) return directMax;
  const maxPerTrait = result?.advanced?.maxPerTrait;
  if (maxPerTrait && typeof maxPerTrait === 'object') {
    const configuredMax = toNumber(maxPerTrait[trait]);
    if (configuredMax !== null && configuredMax > 0) return configuredMax;
  }
  // Backward-compatible fallback for legacy documents without a stored max.
  return Math.max(100, Number.isFinite(score) ? score : 0);
}

function scoreTraits(result) {
  const breakdown = Array.isArray(result.traitBreakdown) ? result.traitBreakdown : [];
  const traits = breakdown
    .map((item) => ({
      trait: item.trait || 'Score',
      description: item.description || '',
      score: toNumber(item.score),
      maxScore: toNumber(item.max),
    }))
    .filter((item) => item.score !== null)
    .map((item) => {
      const maxScore = resolveTraitMax(result, item.trait, item.score, item.maxScore);
      return {
        ...item,
        maxScore,
        percent: computeTraitPercent(item.score, maxScore),
      };
    });

  return sortTraitsByPercent(traits);
}

function maxScoreOf(result, test) {
  const candidates = [
    result.maxScore,
    result.totalPossible,
    result.max,
    result.advanced && result.advanced.maxScore,
    test && test.maxScore,
    test && test.totalPossible,
  ];
  for (const candidate of candidates) {
    const value = toNumber(candidate);
    if (value !== null && value > 0) return value;
  }
  return null;
}

function buildReport({ result, test, user, attemptId }) {
  const traits = scoreTraits(result);
  const rawScoreTotal = traits.reduce((sum, item) => sum + item.score, 0);
  const rawMaxTotal = traits.reduce((sum, item) => sum + item.maxScore, 0);
  const score = Math.round(rawScoreTotal);
  const explicitMax = maxScoreOf(result, test);
  const maxScore = explicitMax || (rawMaxTotal > 0 ? Math.round(rawMaxTotal * 100) / 100 : null);
  const percent = maxScore
    ? clampPercent(((explicitMax ? score : rawScoreTotal) / maxScore) * 100)
    : 0;

  const { hollandCode, hasTieAtCutoff, isFlatProfile } = deriveProfileMetadata(traits);
  const { strengths, weaknesses } = selectStrengthsAndWeaknesses(traits);

  const name = (user && user.name) || (result.userId ? String(result.userId) : 'Student');
  const firstName = String(name).trim().split(/\s+/)[0] || 'there';

  return {
    attemptId: String(attemptId),
    surveyId: result.surveyId,
    testName: (test && test.name) || 'Test',
    testLevel: (test && test.level) || null,
    date: result.generatedAt || result.createdAt || new Date(),
    user: {
      id: user ? String(user._id) : null,
      name,
      firstName,
      email: user ? user.email : null,
    },
    overallSummary: result.overallSummary || '',
    score,
    maxScore,
    percent,
    hollandCode,
    isFlatProfile,
    hasTieAtCutoff,
    aiStatus: result.aiStatus || 'not_applicable',
    aiAnalysis: result.aiAnalysis || null,
    endorsedStatementsByTopTrait: result.endorsedStatementsByTopTrait || null,
    traits,
    strengths,
    weaknesses,
  };
}

function scoreLine(report) {
  if (!report.traits.length) return 'Your report is ready.';
  const top = report.traits[0];
  const scorePart = report.maxScore ? `${report.score}/${report.maxScore}` : String(report.score);
  const codePart = report.hollandCode ? ` · Holland Code ${formatHollandCode(report.hollandCode)}` : '';
  return `Overall score ${scorePart} (${report.percent}%)${codePart} · Top result: ${top.trait} (${top.percent}%)`;
}

module.exports = { buildReport, scoreTraits, scoreLine, toNumber };
