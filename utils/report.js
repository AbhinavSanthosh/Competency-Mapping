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
    }))
    .filter((item) => item.score !== null);

  const maxTrait = traits.reduce((max, item) => Math.max(max, Math.abs(item.score)), 0) || 1;

  return traits
    .map((item) => ({
      ...item,
      percent: Math.max(0, Math.min(100, Math.round((Math.abs(item.score) / maxTrait) * 100))),
    }))
    .sort((a, b) => b.score - a.score);
}

function buildReport({ result, test, user, attemptId }) {
  const traits = scoreTraits(result);
  const score = Math.round(traits.reduce((sum, item) => sum + item.score, 0));
  const maxPossible = traits.length
    ? traits.length * Math.max(100, traits[0].score)
    : 100;
  const percent = maxPossible > 0 ? Math.min(100, Math.round((score / maxPossible) * 100)) : 0;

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
