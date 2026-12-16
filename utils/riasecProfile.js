const RIASEC_SURVEY_ID = '2CF5A30';

const RIASEC_TRAIT_INITIALS = Object.freeze({
  Realistic: 'R',
  Investigative: 'I',
  Artistic: 'A',
  Social: 'S',
  Enterprising: 'E',
  Conventional: 'C',
});

function clampPercent(value) {
  const num = Number(value);
  if (!Number.isFinite(num)) return 0;
  return Math.min(100, Math.max(0, Math.round(num)));
}

function computeTraitPercent(score, maxScore) {
  const raw = Number(score);
  const max = Number(maxScore);
  if (!Number.isFinite(raw) || !Number.isFinite(max) || max <= 0) return 0;
  return clampPercent((raw / max) * 100);
}

function traitInitial(trait) {
  if (!trait) return '';
  const name = String(trait).trim();
  if (RIASEC_TRAIT_INITIALS[name]) return RIASEC_TRAIT_INITIALS[name];
  return name.charAt(0).toUpperCase();
}

function sortTraitsByPercent(traits) {
  return [...(Array.isArray(traits) ? traits : [])].sort((a, b) => {
    const percentDiff = (Number(b.percent) || 0) - (Number(a.percent) || 0);
    if (percentDiff !== 0) return percentDiff;
    const scoreA = Number(a.score ?? a.rawScore) || 0;
    const scoreB = Number(b.score ?? b.rawScore) || 0;
    return scoreB - scoreA;
  });
}

function deriveProfileMetadata(sortedTraits) {
  const traits = Array.isArray(sortedTraits) ? sortedTraits : [];
  const hollandCode = traits
    .slice(0, 3)
    .map((item) => traitInitial(item.trait))
    .join('');
  const hasTieAtCutoff =
    traits.length > 3 &&
    Number(traits[2].percent) === Number(traits[3].percent);
  const isFlatProfile =
    traits.length > 0 &&
    Number(traits[0].percent) - Number(traits[traits.length - 1].percent) <= 15;

  return { hollandCode, hasTieAtCutoff, isFlatProfile };
}

function selectStrengthsAndWeaknesses(sortedTraits) {
  const traits = Array.isArray(sortedTraits) ? sortedTraits : [];
  const strengths = traits.slice(0, 3);
  const cutoffPercent = strengths.length
    ? Number(strengths[strengths.length - 1].percent)
    : null;

  const weaknesses = traits
    .slice(strengths.length)
    // Do not place a trait tied with the 3rd-place strength into weaknesses.
    .filter((item) => cutoffPercent === null || Number(item.percent) < cutoffPercent)
    .slice(-3)
    .reverse();

  return {
    strengths: strengths.map((item) => item.trait),
    weaknesses: weaknesses.map((item) => item.trait),
  };
}

function buildEndorsedStatementsByTopTrait(answers, questions, topTraits) {
  const normalizedAnswers = Array.isArray(answers)
    ? answers
    : answers && typeof answers === 'object'
      ? Object.values(answers)
      : [];

  const answerByQuestionId = new Map();
  for (const answer of normalizedAnswers) {
    if (!answer) continue;
    const id = String(answer.questionId ?? answer.qid ?? answer._id ?? '');
    if (!id) continue;
    answerByQuestionId.set(id, Number(answer.value));
  }

  const top = (Array.isArray(topTraits) ? topTraits : []).slice(0, 3);
  const endorsed = {};
  for (const trait of top) endorsed[trait] = [];
  const topSet = new Set(top);

  for (const question of Array.isArray(questions) ? questions : []) {
    if (!question || !question.trait || !topSet.has(question.trait)) continue;
    const id = String(question.questionId ?? question._id ?? '');
    if (!id) continue;
    if (answerByQuestionId.get(id) === 1 && typeof question.text === 'string') {
      endorsed[question.trait].push(question.text);
    }
  }

  return endorsed;
}

module.exports = {
  RIASEC_SURVEY_ID,
  RIASEC_TRAIT_INITIALS,
  clampPercent,
  computeTraitPercent,
  traitInitial,
  sortTraitsByPercent,
  deriveProfileMetadata,
  selectStrengthsAndWeaknesses,
  buildEndorsedStatementsByTopTrait,
};
