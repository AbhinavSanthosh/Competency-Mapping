function toNumber(value) {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  const parsed = parseFloat(String(value));
  return Number.isFinite(parsed) ? parsed : null;
}

function scoreTraits(result) {
  const breakdown = Array.isArray(result.traitBreakdown) ? result.traitBreakdown : [];
  const traits = breakdown
    .map((item) => ({
      trait: item.trait || 'Score',
      description: item.description || '',
      score: toNumber(item.score),
      max: toNumber(item.max),
    }))
    .filter((item) => item.score !== null);

  return traits
    .map((item) => ({
      ...item,
      // Only show a percentage when the test defines a real maximum for the
      // trait. Inventing one (e.g. relative to the best trait) is misleading.
      percent:
        item.max && item.max > 0
          ? Math.max(0, Math.min(100, Math.round((Math.abs(item.score) / item.max) * 100)))
          : null,
    }))
    .sort((a, b) => b.score - a.score);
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
  const score = Math.round(traits.reduce((sum, item) => sum + item.score, 0));
  const maxScore = maxScoreOf(result, test);
  const percent = maxScore
    ? Math.min(100, Math.round((score / maxScore) * 100))
    : null;

  const strengths = traits.slice(0, 3).map((item) => item.trait);
  const weaknesses = traits
    .slice(-3)
    .reverse()
    .filter((item) => !strengths.includes(item.trait))
    .map((item) => item.trait);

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
    percent,
    traits,
    strengths,
    weaknesses,
  };
}

function scoreLine(report) {
  if (!report.traits.length) return 'Your report is ready.';
  const top = report.traits[0];
  return `Overall score ${report.score} · Top result: ${top.trait} (${top.score})`;
}

module.exports = { buildReport, scoreTraits, scoreLine, toNumber };
