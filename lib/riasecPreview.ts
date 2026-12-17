export const RIASEC_SURVEY_ID = '2CF5A30';

export const RIASEC_TRAITS = [
  'Realistic',
  'Investigative',
  'Artistic',
  'Social',
  'Enterprising',
  'Conventional',
] as const;

export type RiasecTraitName = (typeof RIASEC_TRAITS)[number];

export const RIASEC_INITIALS: Record<RiasecTraitName, string> = {
  Realistic: 'R',
  Investigative: 'I',
  Artistic: 'A',
  Social: 'S',
  Enterprising: 'E',
  Conventional: 'C',
};

const RIASEC_TRAIT_QUALITIES: Record<RiasecTraitName, string> = {
  Realistic: 'hands-on',
  Investigative: 'analytical',
  Artistic: 'creative',
  Social: 'people-focused',
  Enterprising: 'leadership',
  Conventional: 'organized',
};

export interface RiasecTraitScore {
  trait: string;
  description: string;
  score: number;
  maxScore: number;
  percent: number;
}

export interface RiasecPreview {
  attemptId: string;
  surveyId: string;
  testName: string;
  testLevel: string | null;
  date: string;
  overallSummary: string;
  score: number;
  maxScore: number;
  percent: number;
  hollandCode: string;
  isFlatProfile: boolean;
  hasTieAtCutoff: boolean;
  traits: RiasecTraitScore[];
  strengths: string[];
  weaknesses: string[];
  endorsedStatementsByTopTrait: Record<string, string[]>;
}

interface PreviewQuestionLike {
  _id?: string;
  questionId?: string;
  text?: string;
  trait?: string | null;
  options?: unknown;
}

interface PreviewAnswerLike {
  _id?: string;
  questionId?: string;
  qid?: string;
  value?: unknown;
}

const TRAIT_BY_LOWER = new Map(
  RIASEC_TRAITS.map((trait) => [trait.toLowerCase(), trait])
);

function clampPercent(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(100, Math.max(0, Math.round(value)));
}

function optionMaxValue(question: PreviewQuestionLike): number {
  const options = Array.isArray(question.options) ? question.options : [];
  const values = options
    .map((option) => {
      if (option && typeof option === 'object') {
        return Number((option as { value?: unknown }).value);
      }
      return Number(option);
    })
    .filter((value) => Number.isFinite(value));
  if (!values.length) return 1;
  const max = Math.max(...values);
  return max > 0 ? max : 1;
}

function questionNumericId(question: PreviewQuestionLike): string {
  return String(question.questionId ?? question._id ?? '');
}

function traitInitial(trait: string): string {
  const canonical = TRAIT_BY_LOWER.get(String(trait || '').trim().toLowerCase());
  if (canonical) return RIASEC_INITIALS[canonical as RiasecTraitName];
  return String(trait || '').trim().charAt(0).toUpperCase();
}

/**
 * Mirrors the backend's deterministic RIASEC scoring pipeline so the results
 * page can render real Holland scores, trait bars, and the radar shape
 * immediately while the AI narrative is still being generated.
 */
export function buildRiasecPreview(input: {
  attemptId: string;
  surveyId: string;
  testName: string;
  testLevel?: string | null;
  questions: PreviewQuestionLike[];
  answers: PreviewAnswerLike[];
  date?: string;
}): RiasecPreview | null {
  const { attemptId, surveyId, testName, testLevel, questions, answers } = input;
  if (String(surveyId) !== RIASEC_SURVEY_ID) return null;
  if (!Array.isArray(questions) || !questions.length) return null;

  const raw: Record<RiasecTraitName, number> = {
    Realistic: 0,
    Investigative: 0,
    Artistic: 0,
    Social: 0,
    Enterprising: 0,
    Conventional: 0,
  };
  const maxPerTrait: Record<RiasecTraitName, number> = {
    Realistic: 0,
    Investigative: 0,
    Artistic: 0,
    Social: 0,
    Enterprising: 0,
    Conventional: 0,
  };
  const questionCount: Record<RiasecTraitName, number> = {
    Realistic: 0,
    Investigative: 0,
    Artistic: 0,
    Social: 0,
    Enterprising: 0,
    Conventional: 0,
  };

  const answerByQuestionId = new Map<string, number>();
  for (const answer of Array.isArray(answers) ? answers : []) {
    if (!answer) continue;
    const id = String(answer.questionId ?? answer.qid ?? answer._id ?? '');
    const value = Number(answer.value);
    if (!id || !Number.isFinite(value)) continue;
    answerByQuestionId.set(id, value);
  }

  for (const question of questions) {
    if (!question || !question.trait) continue;
    const trait = TRAIT_BY_LOWER.get(String(question.trait).trim().toLowerCase());
    if (!trait) continue;

    questionCount[trait as RiasecTraitName] += 1;
    maxPerTrait[trait as RiasecTraitName] += optionMaxValue(question);

    const id = questionNumericId(question);
    const value = id ? answerByQuestionId.get(id) : undefined;
    if (value !== undefined) raw[trait as RiasecTraitName] += value;
  }

  // Only produce RIASEC previews when all six traits can be scored.
  if (!RIASEC_TRAITS.every((trait) => questionCount[trait] > 0)) return null;

  const traits: RiasecTraitScore[] = RIASEC_TRAITS.map((trait) => {
    const score = raw[trait];
    const maxScore = maxPerTrait[trait] > 0 ? maxPerTrait[trait] : 100;
    return {
      trait,
      description: `Final score for ${trait}: ${score}`,
      score,
      maxScore,
      percent: clampPercent((score / maxScore) * 100),
    };
  });

  traits.sort((a, b) => {
    const percentDiff = b.percent - a.percent;
    if (percentDiff !== 0) return percentDiff;
    return b.score - a.score;
  });

  const hollandCode = traits
    .slice(0, 3)
    .map((item) => traitInitial(item.trait))
    .join('');
  const hasTieAtCutoff =
    traits.length > 3 && Number(traits[2].percent) === Number(traits[3].percent);
  const isFlatProfile =
    traits.length > 0 &&
    Number(traits[0].percent) - Number(traits[traits.length - 1].percent) <= 15;

  const strengthTraits = traits.slice(0, 3);
  const cutoffPercent = strengthTraits.length
    ? Number(strengthTraits[strengthTraits.length - 1].percent)
    : null;
  const strengths = strengthTraits.map((item) => item.trait);
  const weaknesses = traits
    .slice(3)
    .filter((item) => cutoffPercent === null || Number(item.percent) < cutoffPercent)
    .slice(-3)
    .reverse()
    .map((item) => item.trait);

  const totalRaw = traits.reduce((sum, item) => sum + item.score, 0);
  const totalMax = traits.reduce((sum, item) => sum + item.maxScore, 0);
  const score = Math.round(totalRaw);
  const maxScore = Math.round(totalMax * 100) / 100;
  const percent = totalMax > 0 ? clampPercent((totalRaw / totalMax) * 100) : 0;
  const overallSummary = RIASEC_TRAITS.map((trait) => `${trait}: ${raw[trait]}`).join(', ');

  const topTraits = strengthTraits.map((item) => item.trait);
  const topSet = new Set(topTraits);
  const endorsedStatementsByTopTrait: Record<string, string[]> = {};
  for (const trait of topTraits) endorsedStatementsByTopTrait[trait] = [];
  for (const question of questions) {
    if (!question || !question.trait) continue;
    const trait = TRAIT_BY_LOWER.get(String(question.trait).trim().toLowerCase());
    if (!trait || !topSet.has(trait)) continue;
    const id = questionNumericId(question);
    if (!id) continue;
    if (answerByQuestionId.get(id) === 1 && typeof question.text === 'string') {
      endorsedStatementsByTopTrait[trait].push(question.text);
    }
  }

  return {
    attemptId: String(attemptId),
    surveyId: String(surveyId),
    testName: testName || 'RIASEC Personality Test',
    testLevel: testLevel ?? null,
    date: input.date || new Date().toISOString(),
    overallSummary,
    score,
    maxScore,
    percent,
    hollandCode,
    isFlatProfile,
    hasTieAtCutoff,
    traits,
    strengths,
    weaknesses,
    endorsedStatementsByTopTrait,
  };
}

const PREVIEW_STORAGE_PREFIX = 'riasecResultPreview_';

function previewStorageKey(attemptId: string): string {
  return `${PREVIEW_STORAGE_PREFIX}${attemptId}`;
}

export function saveRiasecPreview(attemptId: string, preview: RiasecPreview): void {
  if (typeof window === 'undefined' || !attemptId) return;
  try {
    for (let i = sessionStorage.length - 1; i >= 0; i -= 1) {
      const key = sessionStorage.key(i);
      if (key && key.startsWith(PREVIEW_STORAGE_PREFIX) && key !== previewStorageKey(attemptId)) {
        sessionStorage.removeItem(key);
      }
    }
    sessionStorage.setItem(previewStorageKey(attemptId), JSON.stringify(preview));
  } catch {
    // Preview caching is an enhancement; ignore storage failures.
  }
}

export function loadRiasecPreview(attemptId: string): RiasecPreview | null {
  if (typeof window === 'undefined' || !attemptId) return null;
  try {
    const raw = sessionStorage.getItem(previewStorageKey(attemptId));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as RiasecPreview;
    if (!parsed || String(parsed.attemptId) !== String(attemptId)) return null;
    if (!Array.isArray(parsed.traits) || !parsed.traits.length) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function clearRiasecPreview(attemptId: string): void {
  if (typeof window === 'undefined' || !attemptId) return;
  try {
    sessionStorage.removeItem(previewStorageKey(attemptId));
  } catch {
    // ignore
  }
}

export function buildRiasecTeaser(input: {
  endorsedStatementsByTopTrait?: Record<string, string[]> | null;
  topTraits: string[];
  hollandCode?: string | null;
}): string {
  const ordered = (input.topTraits || []).slice(0, 3);
  const statements: string[] = [];
  for (const trait of ordered) {
    const list = input.endorsedStatementsByTopTrait?.[trait];
    if (!Array.isArray(list)) continue;
    const first = list.find((item) => typeof item === 'string' && item.trim());
    if (!first) continue;
    const cleaned = first.trim().replace(/[.!?]+$/, '');
    if (cleaned && !statements.includes(cleaned)) statements.push(cleaned);
    if (statements.length >= 2) break;
  }

  const qualities = ordered
    .slice(0, 2)
    .map((trait) => RIASEC_TRAIT_QUALITIES[trait as RiasecTraitName] || trait.toLowerCase())
    .filter(Boolean);
  const pathPhrase =
    qualities.length >= 2
      ? `${qualities[0]} + ${qualities[1]} paths`
      : qualities.length === 1
        ? `${qualities[0]} paths`
        : 'career paths';
  const code = String(input.hollandCode || '').replace(/[^RIASEC]/gi, '').toUpperCase();

  if (statements.length) {
    const quoted = statements.map((item) => `\u201c${item}\u201d`).join(' and ');
    return `Since you said yes to ${quoted}, we're checking ${pathPhrase} that fit your ${code || 'RIASEC'} profile.`;
  }
  return `Your ${code || 'RIASEC'} profile points toward ${pathPhrase}. We're matching roles and next steps to your scores.`;
}
