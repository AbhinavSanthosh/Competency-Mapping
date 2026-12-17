'use client';

import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { AnimatePresence, motion, Reorder } from 'framer-motion';
import { AlertCircle, ArrowLeft, ArrowRight, Brain, Check, CheckCircle, GripVertical, Loader2, X } from 'lucide-react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import { apiClient } from "@/lib/auth/apiClient";
import {
  buildRiasecPreview,
  RIASEC_SURVEY_ID,
  saveRiasecPreview,
  type RiasecPreview,
} from '@/lib/riasecPreview';
import { cn } from '@/lib/utils';

const API_BASE = '/backend/api';

/* ------------------------------------
   Types: separate MCQ vs Kolb option
   ------------------------------------ */

interface MCQOption {
  _id: string;
  label: string;
  value: number | string; // API might send number or numeric-string; we'll normalize
}

interface KolbOption {
  _id: string;
  label: string;
  mode: string; // AC | CE | RO | AE
}

/* Generic question type (options can be either) */
interface Question {
  _id: string;
  surveyId: string;
  questionId: string;
  text: string;
  options: Array<MCQOption | KolbOption>;
  // other optional props...
}

/* Test structure */
interface TestData {
  surveyId: string;
  name: string;
  description: string;
  level?: string | null;
  categories?: { name: string }[];
  totalQuestions?: number;
  scoringMethod?: string;
  questions: Question[];
  updatedAt?: string;
}

interface ApiResponse {
  status: boolean;
  error: boolean;
  count?: number;
  data: TestData[];
  message?: string;
}

/* ------------------------------------
   Canonical answers model in state
   ------------------------------------ */

type MCQAnswer = { kind: 'mcq'; value: number };
type KolbRankedItem = { optionId: string; label: string; mode?: string; rank: number };
type KolbAnswer = { kind: 'kolb'; ranked: KolbRankedItem[] };

type Answer = MCQAnswer | KolbAnswer;
type AnswersState = { [questionId: string]: Answer };

/** Whether a stored answer actually answers the given question. */
function isQuestionAnswered(question: Question, answer: Answer | undefined): boolean {
  if (!answer) return false;

  if (answer.kind === 'kolb') {
    const optionIds = (question.options as KolbOption[]).map((opt) => opt.mode ?? opt._id);
    if (optionIds.length === 0) return answer.ranked.length > 0;
    const rankedIds = new Set(answer.ranked.map((item) => item.optionId));
    return (
      answer.ranked.length === optionIds.length &&
      optionIds.every((id) => rankedIds.has(id))
    );
  }

  return (
    answer.kind === 'mcq' &&
    Number.isFinite(answer.value) &&
    answer.value >= 0
  );
}

/* ------------------------------------
   Helpers: normalize & migrations
   ------------------------------------ */

type NormalizedMCQOption = Omit<MCQOption, 'value'> & { value: number };
type YesNoPair = { yes: NormalizedMCQOption; no: NormalizedMCQOption };
type ReviewFilter = 'all' | 'yes' | 'no';

/** Ensure MCQ option has numeric value and Kolb option has mode */
function normalizeMCQOption(opt: MCQOption, index: number): NormalizedMCQOption {
  const v = typeof opt.value === 'number' ? opt.value : (typeof opt.value === 'string' && opt.value !== '' ? Number(opt.value) : index);
  return { ...opt, value: Number.isFinite(v) ? v : index };
}

function normalizeMcqOptions(question: Question): NormalizedMCQOption[] {
  return (question.options as MCQOption[]).map((option, index) => normalizeMCQOption(option, index));
}

function getYesNoOptions(options: NormalizedMCQOption[]): YesNoPair | null {
  if (options.length !== 2) return null;
  const yes = options.find((option) => ['yes', 'true'].includes(String(option.label).trim().toLowerCase()));
  const no = options.find((option) => ['no', 'false'].includes(String(option.label).trim().toLowerCase()));
  return yes && no ? { yes, no } : null;
}

function getMcqAnswerValue(answers: AnswersState, questionId: string): number | null {
  const answer = answers[questionId];
  return answer && answer.kind === 'mcq' ? answer.value : null;
}

function normalizeKolbOption(opt: KolbOption): KolbOption {
  return { ...opt, mode: opt.mode ?? opt._id };
}

/** Create default answers for question if you want prefill */
function defaultMCQAnswer(): MCQAnswer {
  return { kind: 'mcq', value: -1 };
}

function defaultKolbAnswer(question: Question): KolbAnswer {
  // use options order as default ranking
  const ranked = (question.options as KolbOption[]).map((o: any, i) => ({
    optionId: (o as KolbOption).mode ?? (o as KolbOption)._id,
    label: (o as KolbOption).label,
    mode: (o as KolbOption).mode ?? (o as KolbOption)._id,
    rank: i + 1,
  }));
  return { kind: 'kolb', ranked };
}

/** Migrate older saved answers (buffer) into our canonical state */
function migrateSavedAnswers(raw: any): AnswersState {
  if (!raw || typeof raw !== 'object') return {};
  const out: AnswersState = {};
  for (const qid of Object.keys(raw)) {
    const v = raw[qid];
    // case 1: old MCQ numeric
    if (typeof v === 'number') {
      out[qid] = { kind: 'mcq', value: v };
      continue;
    }
    // case 2: old Kolb as JSON-string
    if (typeof v === "string") {
      try {
        const arr = JSON.parse(v);

        if (Array.isArray(arr)) {
          const ranked: KolbRankedItem[] = arr
            .filter(Boolean) // remove null/undefined before mapping
            .map((it: any, i: number) => {
              const optionId =
                it.optionId ?? it.mode ?? it._id ?? `opt_${i}`;

              return {
                optionId,
                label: it.label ?? "",
                mode: it.mode ?? it.optionId ?? undefined,
                rank: Number(it.rank ?? i + 1)
              } as KolbRankedItem;
            });

          out[qid] = { kind: "kolb", ranked };
          continue;
        }
      } catch { }
    }

    // case 3: already structured (maybe from a previous canonical save)
    if (v && typeof v === 'object') {
      if (v.kind === 'mcq' && typeof v.value === 'number') {
        out[qid] = { kind: 'mcq', value: v.value };
        continue;
      }
      if (v.kind === 'kolb' && Array.isArray(v.ranked)) {
        out[qid] = { kind: 'kolb', ranked: v.ranked.map((it: any, i: number) => ({ optionId: it.optionId ?? `opt${i}`, label: it.label ?? '', mode: it.mode ?? undefined, rank: Number(it.rank ?? (i + 1)) })) };
        continue;
      }
    }
  }
  return out;
}

/** Serialize answers to exactly the payload format you requested */
function serializeAnswersForSubmit(answers: AnswersState, surveyId: string) {
  const ans = Object.entries(answers).map(([questionId, answer]) => {
    if (answer.kind === 'mcq') return { questionId, value: answer.value };
    // kolb: backend expects a JSON-string of array
    return { questionId, value: JSON.stringify(answer.ranked) };
  });
  return { surveyId, ans };
}

/* ------------------------------------
   KolbRanker component (uses structured ranked array)
   ------------------------------------ */

function KolbRanker({
  question,
  savedValue,
  onChange,
}: {
  question: Question;
  savedValue?: KolbAnswer | undefined;
  onChange: (updated: KolbAnswer) => void;
}) {
  // Build items with stable id/mode
  const initial = useMemo(() => {
    return (question.options as KolbOption[]).map((opt) => ({
      id: opt.mode ?? opt._id,
      mode: opt.mode ?? opt._id,
      label: opt.label,
      _raw: opt,
    }));
  }, [question.options]);

  // If there's a saved ranking (savedValue.ranked), sort initial accordingly
  const sortedInitial = useMemo(() => {
    if (!savedValue || !Array.isArray(savedValue.ranked) || savedValue.ranked.length === 0) return initial;
    const map: Record<string, number> = {};
    savedValue.ranked.forEach((r) => (map[r.optionId] = r.rank));
    return [...initial].sort((a, b) => (map[a.mode] ?? 999) - (map[b.mode] ?? 999));
  }, [initial, savedValue]);

  const [items, setItems] = useState(sortedInitial);

  useEffect(() => {
    if (savedValue && Array.isArray(savedValue.ranked) && savedValue.ranked.length > 0) {
      const map: Record<string, number> = {};
      savedValue.ranked.forEach((r) => (map[r.optionId] = r.rank));
      const sorted = [...initial].sort((a, b) => (map[a.mode] ?? 999) - (map[b.mode] ?? 999));
      setItems(sorted);
    } else {
      setItems(initial);
    }
  }, [savedValue, initial]);

  const handleReorder = (newOrder: typeof items) => {
    setItems(newOrder);

    const ranked = newOrder.map((opt, i) => ({
      optionId: opt.mode,
      label: opt.label,
      mode: opt.mode,
      rank: i + 1,
    }));

    onChange({ kind: 'kolb', ranked });
  };

  return (
    <div>
      <p className="text-gray-600 mb-4 text-sm">Drag to rank (1 = most like you, 4 = least like you)</p>

      <Reorder.Group axis="y" values={items} onReorder={handleReorder} className="space-y-4">
        {items.map((item, index) => (
          <Reorder.Item
            key={item.id}
            value={item}
            className="bg-white p-4 rounded-xl shadow flex items-center gap-4 cursor-grab active:cursor-grabbing border hover:border-[#2E58A6] transition-colors"
          >
            <GripVertical className="text-gray-400" />
            <span className="text-lg font-medium flex-1 text-[#032B61]">{item.label}</span>
            <span className="w-8 h-8 bg-[#2E58A6] text-white rounded-full flex items-center justify-center font-semibold">{index + 1}</span>
          </Reorder.Item>
        ))}
      </Reorder.Group>
    </div>
  );
}

/* ------------------------------------
   Yes/No answer cards & review screen
   ------------------------------------ */

const questionSlideVariants = {
  enter: (direction: number) => ({ opacity: 0, x: direction >= 0 ? 36 : -36 }),
  center: { opacity: 1, x: 0 },
  exit: (direction: number) => ({ opacity: 0, x: direction >= 0 ? -36 : 36 }),
};

function YesNoChoiceButton({
  tone,
  selected,
  disabled,
  onSelect,
}: {
  tone: 'yes' | 'no';
  selected: boolean;
  disabled: boolean;
  onSelect: () => void;
}) {
  const isYes = tone === 'yes';
  const label = isYes ? 'Yes' : 'No';
  const shortcut = isYes ? 'Y' : 'N';

  return (
    <button
      type="button"
      onClick={onSelect}
      disabled={disabled}
      aria-pressed={selected}
      aria-keyshortcuts={shortcut}
      className={cn(
        'group relative flex min-h-[68px] w-full items-center justify-center gap-1.5 rounded-2xl border-2 px-2.5 py-4 text-base font-semibold transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 disabled:cursor-not-allowed sm:min-h-[76px] sm:gap-3 sm:px-5 sm:text-lg',
        selected
          ? isYes
            ? 'scale-[1.02] border-[#2E58A6] bg-[#2E58A6] text-white shadow-[0_12px_28px_rgba(46,88,166,0.28)] focus-visible:ring-[#2E58A6]'
            : 'scale-[1.02] border-[#475569] bg-[#475569] text-white shadow-[0_12px_28px_rgba(71,85,105,0.22)] focus-visible:ring-slate-500'
          : isYes
            ? 'border-slate-200 bg-white text-[#032B61] hover:border-[#2E58A6]/50 hover:bg-[#EEF4FF] focus-visible:ring-[#2E58A6]'
            : 'border-slate-200 bg-white text-[#032B61] hover:border-slate-300 hover:bg-slate-50 focus-visible:ring-slate-400'
      )}
    >
      <span
        className={cn(
          'flex h-7 w-7 shrink-0 items-center justify-center rounded-full transition-colors sm:h-8 sm:w-8',
          selected
            ? 'bg-white/15 text-white'
            : isYes
              ? 'bg-[#EEF4FF] text-[#2E58A6]'
              : 'bg-slate-100 text-slate-500'
        )}
      >
        {isYes ? (
          <Check className="h-3.5 w-3.5 sm:h-4 sm:w-4" strokeWidth={2.75} />
        ) : (
          <X className="h-3.5 w-3.5 sm:h-4 sm:w-4" strokeWidth={2.75} />
        )}
      </span>
      <span className="tracking-[-0.01em]">{label}</span>
      <kbd
        className={cn(
          'ml-0.5 inline-flex h-5 min-w-[20px] items-center justify-center rounded-md border px-1 text-[10px] font-semibold leading-none sm:h-6 sm:min-w-[24px] sm:px-1.5 sm:text-[11px]',
          selected
            ? 'border-white/25 bg-white/10 text-white/85'
            : 'border-slate-200 bg-slate-50 text-slate-400'
        )}
      >
        {shortcut}
      </kbd>
    </button>
  );
}

function ReviewChoiceButton({
  label,
  selected,
  tone,
  disabled,
  ariaLabel,
  onClick,
}: {
  label: string;
  selected: boolean;
  tone?: 'yes' | 'no';
  disabled?: boolean;
  ariaLabel: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-pressed={selected}
      aria-label={ariaLabel}
      className={cn(
        'inline-flex min-h-[34px] min-w-[56px] items-center justify-center rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2E58A6]/40 focus-visible:ring-offset-1 disabled:cursor-not-allowed disabled:opacity-60',
        selected
          ? tone === 'no'
            ? 'border-[#475569] bg-[#475569] text-white shadow-sm'
            : 'border-[#2E58A6] bg-[#2E58A6] text-white shadow-sm'
          : 'border-slate-200 bg-white text-slate-500 hover:border-slate-300 hover:bg-slate-50 hover:text-[#032B61]'
      )}
    >
      {label}
    </button>
  );
}

function ReviewAnswersScreen({
  testData,
  answers,
  answeredQuestions,
  submitting,
  submitError,
  filter,
  onFilterChange,
  onBack,
  onSubmit,
  onAnswerChange,
}: {
  testData: TestData;
  answers: AnswersState;
  answeredQuestions: number;
  submitting: boolean;
  submitError: string | null;
  filter: ReviewFilter;
  onFilterChange: (filter: ReviewFilter) => void;
  onBack: () => void;
  onSubmit: () => void;
  onAnswerChange: (question: Question, value: number) => void;
}) {
  const totalQuestions = testData.questions.length;
  const isYesNoTest =
    totalQuestions > 0 &&
    testData.questions.every((question) => Boolean(getYesNoOptions(normalizeMcqOptions(question))));

  const indexedQuestions = testData.questions.map((question, index) => ({
    question,
    number: index + 1,
  }));

  const visibleQuestions = indexedQuestions.filter(({ question }) => {
    if (!isYesNoTest || filter === 'all') return true;
    const pair = getYesNoOptions(normalizeMcqOptions(question));
    if (!pair) return true;
    const value = getMcqAnswerValue(answers, question.questionId);
    if (value === null) return false;
    return filter === 'yes' ? value === pair.yes.value : value === pair.no.value;
  });

  const canSubmit = totalQuestions > 0 && answeredQuestions >= totalQuestions;
  const filters: { value: ReviewFilter; label: string }[] = [
    { value: 'all', label: 'All' },
    { value: 'yes', label: 'Yes' },
    { value: 'no', label: 'No' },
  ];

  return (
    <div className="flex min-h-screen w-full items-center justify-center bg-[#F4F7FB] p-3 sm:p-6">
      <div className="mx-auto flex h-[calc(100dvh-1.5rem)] max-h-[900px] w-full max-w-3xl flex-col overflow-hidden rounded-3xl border border-slate-200/80 bg-white shadow-[0_22px_60px_rgba(3,43,97,0.10)] sm:h-[calc(100dvh-3rem)]">
        <div className="shrink-0 border-b border-slate-100 px-4 py-4 sm:px-7 sm:py-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h1 className="text-lg font-bold tracking-[-0.01em] text-[#032B61] sm:text-xl">
                Review Your Answers
              </h1>
              <p className="mt-1 text-xs text-slate-500 sm:text-[13px]">
                {answeredQuestions} of {totalQuestions} answered
              </p>
            </div>
            {isYesNoTest && (
              <div
                role="group"
                aria-label="Filter answers"
                className="inline-flex items-center rounded-xl bg-slate-100 p-1"
              >
                {filters.map((item) => (
                  <button
                    key={item.value}
                    type="button"
                    onClick={() => onFilterChange(item.value)}
                    aria-pressed={filter === item.value}
                    className={cn(
                      'min-h-[34px] min-w-[52px] rounded-lg px-3 text-xs font-semibold transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2E58A6]/40',
                      filter === item.value
                        ? 'bg-white text-[#032B61] shadow-sm'
                        : 'text-slate-500 hover:text-[#032B61]'
                    )}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
          {visibleQuestions.length === 0 ? (
            <div className="flex h-full min-h-[220px] items-center justify-center px-6 text-center text-sm text-slate-400">
              No answers match this filter yet.
            </div>
          ) : (
            <ul className="divide-y divide-slate-100">
              {visibleQuestions.map(({ question, number }) => {
                const options = normalizeMcqOptions(question);
                const pair = getYesNoOptions(options);
                const value = getMcqAnswerValue(answers, question.questionId);

                return (
                  <li
                    key={question.questionId}
                    className="flex flex-col gap-3 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between sm:gap-6 sm:px-7"
                  >
                    <div className="flex min-w-0 flex-1 items-start gap-2.5">
                      <span className="w-6 shrink-0 pt-0.5 text-right text-xs font-semibold tabular-nums text-slate-400">
                        {number}.
                      </span>
                      <p className="text-sm leading-relaxed text-[#032B61]">{question.text}</p>
                    </div>
                    <div className="flex shrink-0 flex-wrap items-center gap-2 pl-[34px] sm:justify-end sm:pl-0">
                      {pair ? (
                        <>
                          <ReviewChoiceButton
                            label="No"
                            tone="no"
                            selected={value === pair.no.value}
                            disabled={submitting}
                            ariaLabel={`No for question ${number}`}
                            onClick={() => onAnswerChange(question, pair.no.value)}
                          />
                          <ReviewChoiceButton
                            label="Yes"
                            tone="yes"
                            selected={value === pair.yes.value}
                            disabled={submitting}
                            ariaLabel={`Yes for question ${number}`}
                            onClick={() => onAnswerChange(question, pair.yes.value)}
                          />
                        </>
                      ) : (
                        options.map((option) => (
                          <ReviewChoiceButton
                            key={`${question.questionId}-${option._id ?? option.value}`}
                            label={String(option.label)}
                            selected={value === option.value}
                            disabled={submitting}
                            ariaLabel={`${option.label} for question ${number}`}
                            onClick={() => onAnswerChange(question, option.value)}
                          />
                        ))
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        <div className="sticky bottom-0 z-10 shrink-0 border-t border-slate-200 bg-white/95 px-4 py-3 backdrop-blur sm:px-7 sm:py-4">
          {!canSubmit && !submitting && (
            <p className="mb-2 text-xs font-medium text-amber-700">
              Answer all {totalQuestions} questions before submitting.
            </p>
          )}
          {submitError && (
            <p
              role="alert"
              className="mb-2 rounded-lg border border-red-100 bg-red-50 px-3 py-2 text-xs font-medium text-red-600"
            >
              {submitError}
            </p>
          )}
          <div className="flex items-center justify-between gap-3">
            <Button
              type="button"
              variant="outline"
              onClick={onBack}
              disabled={submitting}
              className="min-h-[44px] rounded-xl border-slate-200 px-4 text-sm font-semibold text-slate-600 hover:border-slate-300 hover:bg-slate-50 hover:text-[#032B61] disabled:opacity-50"
            >
              <ArrowLeft className="mr-2 h-4 w-4" /> Back to Summary
            </Button>
            <Button
              type="button"
              onClick={onSubmit}
              disabled={submitting || !canSubmit}
              className="min-h-[44px] rounded-xl bg-[#2E58A6] px-5 text-sm font-semibold text-white hover:bg-[#032B61] disabled:opacity-50"
            >
              {submitting ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" /> Submitting...
                </>
              ) : (
                <>
                  Submit Test <ArrowRight className="ml-2 h-4 w-4" />
                </>
              )}
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}

/* ------------------------------------
   Main TestPage component
   ------------------------------------ */

function ResultsLoadingBuffer() {
  return (
    <div className="min-h-screen bg-slate-50">
      <main
        className="flex min-h-[70vh] flex-col items-center justify-center px-5 py-16 text-center"
        aria-live="polite"
        aria-busy="true"
      >
        <div
          className="h-16 w-16 rounded-full border-4 border-[#EEF4FF] border-t-[#2E58A6] animate-spin motion-reduce:animate-none"
          role="status"
          aria-label="Loading your results"
        />
        <h1 className="mt-6 text-xl font-semibold tracking-[-0.01em] text-[#032B61]">
          Loading your results…
        </h1>
        <p className="mt-2 text-sm text-slate-500">
          We&apos;re preparing your scores and report.
        </p>
      </main>
    </div>
  );
}

export default function TestPage() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const surveyId = searchParams.get('id') ?? '';

  const [testData, setTestData] = useState<TestData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [currentQuestion, setCurrentQuestion] = useState(0);
  const [answers, setAnswers] = useState<AnswersState>({});
  const [isComplete, setIsComplete] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitPreview, setSubmitPreview] = useState<RiasecPreview | null>(null);

  const [isAdvancing, setIsAdvancing] = useState(false);
  const [showReview, setShowReview] = useState(false);
  const [reviewFilter, setReviewFilter] = useState<ReviewFilter>('all');
  const [navDirection, setNavDirection] = useState(1);

  const advanceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const advanceLockRef = useRef(false);

  const BUFFER_KEY = `testAnswersBuffer_${surveyId}`;

  // Shared Yes/No + MCQ selection handler: highlight the answer for ~200ms, then advance.
  const selectMcqAnswer = useCallback(
    (question: Question | undefined, numericValue: number) => {
      if (!question || !testData || advanceLockRef.current || submitting) return;

      const questionIndex = testData.questions.findIndex(
        (item) => item.questionId === question.questionId
      );
      if (questionIndex === -1) return;

      advanceLockRef.current = true;
      setIsAdvancing(true);
      setSubmitError(null);
      setAnswers((prev) => ({
        ...prev,
        [question.questionId]: { kind: 'mcq', value: numericValue },
      }));

      advanceTimerRef.current = setTimeout(() => {
        advanceTimerRef.current = null;
        advanceLockRef.current = false;
        setIsAdvancing(false);
        setNavDirection(1);

        if (questionIndex < testData.questions.length - 1) {
          setCurrentQuestion(questionIndex + 1);
        } else {
          setIsComplete(true);
        }
      }, 200);
    },
    [testData, submitting]
  );

  // Clear any pending advance timer on unmount.
  useEffect(() => {
    return () => {
      if (advanceTimerRef.current !== null) {
        clearTimeout(advanceTimerRef.current);
        advanceTimerRef.current = null;
      }
      advanceLockRef.current = false;
    };
  }, []);

  // Fetch test data
  useEffect(() => {
    if (!surveyId) {
      setError('No test ID provided');
      setLoading(false);
      return;
    }

    const fetchTestData = async () => {
      try {
        setLoading(true);
        setError(null);

        const response = await apiClient(`${API_BASE}/users/fetch-tests/${surveyId}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
        });

        if (!response.ok) throw new Error(`Server error: ${response.status}`);

        const result: ApiResponse = await response.json();
        if (result.status && !result.error && result.data && result.data.length > 0) {
          setTestData(result.data[0]);
        } else {
          throw new Error(result.message || 'Test not found');
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to load test');
        console.error('Error fetching test:', err);
      } finally {
        setLoading(false);
      }
    };

    fetchTestData();
  }, [surveyId]);

  // Load answers from buffer on mount (after testData is loaded)
  useEffect(() => {
    if (!testData || !surveyId) return;

    const saved = localStorage.getItem(BUFFER_KEY);
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        const migrated = migrateSavedAnswers(parsed);
        setAnswers(migrated);
      } catch (e) {
        console.error('Failed to parse saved buffer:', e);
      }
    }
  }, [testData, BUFFER_KEY, surveyId]);

  // Save buffer whenever answers change
  useEffect(() => {
    if (!surveyId) return;
    try {
      localStorage.setItem(BUFFER_KEY, JSON.stringify(answers));
    } catch (e) {
      console.error('Failed to save answers buffer:', e);
    }
  }, [answers, BUFFER_KEY, surveyId]);

  // Keyboard shortcuts for Yes/No questions: Y = Yes, N = No.
  useEffect(() => {
    if (loading || error || !testData || isComplete || showReview) return;
    if (testData.surveyId === '9423E14') return;

    const question = testData.questions[currentQuestion];
    if (!question) return;

    const pair = getYesNoOptions(normalizeMcqOptions(question));
    if (!pair) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.repeat || event.ctrlKey || event.metaKey || event.altKey) {
        return;
      }

      const target = event.target as HTMLElement | null;
      if (target) {
        const tagName = target.tagName;
        if (
          tagName === 'INPUT' ||
          tagName === 'TEXTAREA' ||
          tagName === 'SELECT' ||
          target.isContentEditable
        ) {
          return;
        }
      }

      const key = event.key.toLowerCase();
      if (key !== 'y' && key !== 'n') return;

      event.preventDefault();
      selectMcqAnswer(question, key === 'y' ? pair.yes.value : pair.no.value);
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [loading, error, testData, currentQuestion, isComplete, showReview, selectMcqAnswer]);

  const handleSubmit = async () => {
    if (!answers || Object.keys(answers).length === 0 || submitting) {
      return;
    }
    if (
      !testData ||
      testData.questions.length === 0 ||
      !testData.questions.every((question) =>
        isQuestionAnswered(question, answers[question.questionId])
      )
    ) {
      toast.error('Please answer all questions before submitting.');
      return;
    }

    setSubmitting(true);
    setSubmitError(null);

    const payload = serializeAnswersForSubmit(answers, surveyId || 'unknown');

    // Show the loading-results buffer immediately on click instead of making
    // the user wait on the submit request. The deterministic RIASEC preview
    // (Holland Code, traits, radar shape, personalized teaser) is computed
    // locally from the same answers.
    let optimisticPreview: RiasecPreview | null = null;
    if (testData && String(surveyId) === RIASEC_SURVEY_ID) {
      try {
        optimisticPreview = buildRiasecPreview({
          attemptId: 'pending',
          surveyId,
          testName: testData.name,
          testLevel: testData.level ?? null,
          questions: testData.questions,
          answers: payload.ans,
        });
      } catch (previewError) {
        console.error('Could not build instant result preview:', previewError);
      }
    }
    setSubmitPreview(optimisticPreview);
    if (optimisticPreview) {
      try {
        window.scrollTo({ top: 0, behavior: 'auto' });
      } catch {
        // ignore
      }
    }

    let navigated = false;
    try {
      const response = await apiClient(`${API_BASE}/users/entry`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      if (response.status === 401) return;

      const result = await response.json().catch(() => ({}));
      console.log('✅ Response:', result);

      if (response.ok && ((result.Status && !result.Error) || (result.status && !result.error))) {
        const attemptId = result.attemptId || result.AttemptId || result.Id;

        // Save the deterministic score preview under the real attempt id so
        // the results page can render the real Holland Code, trait bars, and
        // radar shape on arrival while AI continues generating.
        if (attemptId && testData && String(surveyId) === RIASEC_SURVEY_ID) {
          try {
            const preview =
              optimisticPreview
                ? {
                    ...optimisticPreview,
                    attemptId: String(attemptId),
                    date: new Date().toISOString(),
                  }
                : buildRiasecPreview({
                    attemptId: String(attemptId),
                    surveyId,
                    testName: testData.name,
                    testLevel: testData.level ?? null,
                    questions: testData.questions,
                    answers: payload.ans,
                  });
            if (preview) saveRiasecPreview(String(attemptId), preview);
          } catch (previewError) {
            console.error('Could not build instant result preview:', previewError);
          }
        }

        localStorage.removeItem(BUFFER_KEY);
        navigated = true;
        router.push(attemptId ? `/results/${attemptId}` : '/results');
      } else {
        const message =
          result.ErrMsg || result.Msg || result.message || 'Could not submit your answers. Please try again.';
        console.error('❌ Server error:', message, result);
        setSubmitError(message);
        toast.error(message);
      }
    } catch (err: any) {
      console.error('❌ Request failed:', err);
      const message = err?.message || 'Network error. Please try again.';
      setSubmitError(message);
      toast.error(message);
    } finally {
      if (!navigated) {
        setSubmitting(false);
        setSubmitPreview(null);
      }
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <div className="text-center space-y-4">
          <Loader2 className="h-8 w-8 animate-spin text-[#2E58A6] mx-auto" />
          <p className="text-[#6B86B4]">Loading test...</p>
        </div>
      </div>
    );
  }

  if (error || !testData) {
    return (
      <div className="min-h-screen flex items-center justify-center p-4">
        <Card className="max-w-md w-full border-red-200">
          <CardContent className="pt-6">
            <div className="text-center space-y-4">
              <AlertCircle className="h-12 w-12 text-red-500 mx-auto" />
              <div>
                <h3 className="text-lg font-semibold text-[#032B61]">Error Loading Test</h3>
                <p className="text-[#6B86B4] mt-2">{error || 'Test not found'}</p>
              </div>
              <div className="flex gap-2 justify-center">
                <Button onClick={() => router.push('/riasec')} variant="outline" className="border-[#6B86B4]">
                  Back to RIASEC
                </Button>
                <Button onClick={() => window.location.reload()} className="bg-[#2E58A6] hover:bg-[#032B61]">
                  Try Again
                </Button>
              </div>
            </div>
          </CardContent>
        </Card>
      </div>
    );
  }

  if (submitting && submitPreview) {
    return <ResultsLoadingBuffer />;
  }

  const totalQuestions = testData.questions.length;
  const answeredQuestions = testData.questions.filter((q) =>
    isQuestionAnswered(q, answers[q.questionId])
  ).length;
  const progress = totalQuestions > 0 ? (answeredQuestions / totalQuestions) * 100 : 0;
  const progressPercent = Math.round(progress);
  const remainingMinutes = Math.max(
    1,
    Math.ceil(((totalQuestions - answeredQuestions) * 2) / 60)
  );
  const currentQ = testData.questions[currentQuestion];
  const isKolb = testData.surveyId === '9423E14'; // your indicator
  const currentAnswered = isQuestionAnswered(currentQ, answers[currentQ.questionId]);

  const goToNextQuestion = () => {
    if (isAdvancing || submitting) return;
    if (!currentAnswered) {
      toast.error('Please answer this question before moving on.');
      return;
    }
    if (currentQuestion < testData.questions.length - 1) {
      setNavDirection(1);
      setCurrentQuestion((p) => (p as number) + 1);
    } else {
      setIsComplete(true);
    }
  };

  // Scrollable review checklist (replaces sending users back through the carousel)
  if (showReview) {
    return (
      <ReviewAnswersScreen
        testData={testData}
        answers={answers}
        answeredQuestions={answeredQuestions}
        submitting={submitting}
        submitError={submitError}
        filter={reviewFilter}
        onFilterChange={setReviewFilter}
        onBack={() => {
          setSubmitError(null);
          setShowReview(false);
        }}
        onSubmit={handleSubmit}
        onAnswerChange={(question, value) => {
          setSubmitError(null);
          setAnswers((prev) => ({
            ...prev,
            [question.questionId]: { kind: 'mcq', value },
          }));
        }}
      />
    );
  }

  // Completion screen
  if (isComplete) {
    return (
      <div className="min-h-screen flex items-center justify-center p-4">
        <div className="max-w-2xl w-full">
          <Card className="shadow-xl border-0">
            <CardContent className="p-8 text-center">
              <div className="mb-6">
                <div className="p-4 bg-green-100 rounded-full w-fit mx-auto mb-4">
                  <CheckCircle className="h-8 w-8 text-green-600" />
                </div>
                <h2 className="text-2xl font-bold text-[#032B61] mb-2">Assessment Complete!</h2>
                <p className="text-[#6B86B4]">Thank you for completing {testData.name}.</p>
              </div>
              <div className="bg-slate-50 border border-slate-100 p-4 rounded-xl mb-6 space-y-2">
                <p className="text-sm text-[#032B61]"><strong>Test:</strong> {testData.name}</p>
                <p className="text-sm text-[#032B61]"><strong>Questions Answered:</strong> {answeredQuestions} of {totalQuestions}</p>
                <p className="text-sm text-[#6B86B4] mt-2">{testData.description}</p>
              </div>
              <div className="flex flex-col gap-3 sm:flex-row">
                <Button
                  variant="outline"
                  disabled={submitting}
                  onClick={() => {
                    setSubmitError(null);
                    if (isKolb) {
                      setIsComplete(false);
                    } else {
                      setReviewFilter('all');
                      setShowReview(true);
                    }
                  }}
                  className="flex-1 border-[#6B86B4] text-[#6B86B4] hover:bg-[#6B86B4] hover:text-white"
                >
                  <ArrowLeft className="h-4 w-4 mr-2" /> Review Answers
                </Button>
                <Button onClick={handleSubmit} className="flex-1 bg-[#2E58A6] hover:bg-[#032B61] text-white" disabled={submitting || answeredQuestions < totalQuestions}>
                  {submitting ? (
                    <>
                      <Loader2 className="h-4 w-4 mr-2 animate-spin" /> Submitting...
                    </>
                  ) : (
                    <>
                      Submit Test <ArrowRight className="h-4 w-4 ml-2" />
                    </>
                  )}
                </Button>
              </div>
              {answeredQuestions < totalQuestions && (
                <p className="text-xs text-red-500 mt-2">
                  Please answer all questions before submitting
                </p>
              )}
              {submitError && (
                <p className="text-sm text-red-600 mt-3">{submitError}</p>
              )}
            </CardContent>
          </Card>
        </div>
      </div>
    );
  }

  // KOLB UI
  if (isKolb) {
    // ensure options are treated as KolbOption[]
    const kolbOptions = currentQ.options as KolbOption[];

    return (
      <div className="min-h-screen w-full bg-[#F8F4EF] flex justify-center p-6">
        <div className="max-w-3xl w-full">
          <div className="bg-[#2457A6] text-white p-6 rounded-2xl shadow-lg mb-8">
            <h1 className="text-2xl font-bold">{testData.name}</h1>
            <p className="text-white/90 mt-1">Question {currentQuestion + 1} of {testData.questions.length}</p>
            <div className="mt-4 bg-white/10 p-4 rounded-lg">
              <p className="text-white text-lg">Rank these statements from most like you (1) to least like you (4)</p>
            </div>
          </div>

          <KolbRanker
            question={currentQ}
            savedValue={(answers[currentQ.questionId] as KolbAnswer) ?? undefined}
            onChange={(val) => setAnswers((prev) => ({ ...prev, [currentQ.questionId]: val }))}
          />

          <div className="flex justify-between pt-6 border-t border-gray-200">
            <Button variant="outline" onClick={() => setCurrentQuestion((p) => Math.max(0, (p as number) - 1))} disabled={currentQuestion === 0} className="border-[#6B86B4] text-[#6B86B4] hover:bg-[#6B86B4] hover:text-white disabled:opacity-50">
              <ArrowLeft className="h-4 w-4 mr-2" /> Previous
            </Button>

            <div className="flex gap-2">
              <Button onClick={goToNextQuestion} disabled={!currentAnswered || isAdvancing || submitting} className="bg-[#2E58A6] hover:bg-[#032B61] text-white disabled:opacity-50">
                {currentQuestion === testData.questions.length - 1 ? 'Finish' : 'Next'} <ArrowRight className="h-4 w-4 ml-2" />
              </Button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // Yes/No question UI (RIASEC-style binary questions)
  const mcqOptions = normalizeMcqOptions(currentQ);
  const currentYesNo = getYesNoOptions(mcqOptions);

  if (currentYesNo) {
    const selectedValue = getMcqAnswerValue(answers, currentQ.questionId);
    const selectedNo = selectedValue === currentYesNo.no.value;
    const selectedYes = selectedValue === currentYesNo.yes.value;
    const isBusy = isAdvancing || submitting;

    return (
      <div className="flex min-h-screen w-full items-center justify-center bg-[#F4F7FB] p-3 sm:p-6">
        <div className="w-full max-w-2xl overflow-hidden rounded-3xl border border-slate-200/80 bg-white shadow-[0_22px_60px_rgba(3,43,97,0.10)]">
          <div
            className="relative h-1.5 w-full overflow-hidden bg-[#032B61]"
            role="progressbar"
            aria-label="Test progress"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={progressPercent}
          >
            <motion.div
              className="absolute inset-y-0 left-0 rounded-r-full bg-white shadow-[0_0_10px_rgba(255,255,255,0.45)]"
              initial={false}
              animate={{ width: `${progress}%` }}
              transition={{ duration: 0.25, ease: 'easeOut' }}
            />
          </div>

          <div className="px-5 pb-5 pt-4 sm:px-10 sm:pb-8 sm:pt-6">
            <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5 text-xs font-medium text-slate-500 sm:text-[13px]">
              <span className="min-w-0 truncate">{testData.name}</span>
              <span className="flex shrink-0 items-center gap-1.5 tabular-nums text-slate-400">
                <span className="text-slate-500">
                  {answeredQuestions} / {totalQuestions}
                </span>
                <span aria-hidden="true">·</span>
                <span>~{remainingMinutes} min</span>
                <span
                  aria-live="polite"
                  className="ml-1 inline-flex min-w-[42px] items-center justify-center rounded-full bg-[#EEF4FF] px-2 py-0.5 text-[11px] font-bold text-[#2E58A6]"
                >
                  {progressPercent}%
                </span>
              </span>
            </div>

            <div className="flex min-h-[330px] w-full items-center justify-center overflow-hidden py-6 sm:min-h-[380px] sm:py-8">
              <div className="grid w-full items-center">
                <AnimatePresence custom={navDirection} initial={false}>
                  <motion.div
                    key={currentQ.questionId}
                    custom={navDirection}
                    variants={questionSlideVariants}
                    initial="enter"
                    animate="center"
                    exit="exit"
                    transition={{ duration: 0.2, ease: 'easeInOut' }}
                    className="col-start-1 row-start-1 flex w-full flex-col items-center"
                  >
                    <p className="text-center text-[13px] font-medium tracking-[0.01em] text-slate-400">
                      Does this sound like you?
                    </p>
                    <h1 className="mt-3 max-w-xl text-center text-[25px] font-bold leading-[1.25] tracking-[-0.02em] text-[#032B61] sm:text-[28px]">
                      {currentQ.text}
                    </h1>

                    <div className="mt-8 grid w-full max-w-xl grid-cols-2 gap-3 sm:mt-10 sm:gap-4">
                      <YesNoChoiceButton
                        tone="no"
                        selected={selectedNo}
                        disabled={isBusy}
                        onSelect={() => selectMcqAnswer(currentQ, currentYesNo.no.value)}
                      />
                      <YesNoChoiceButton
                        tone="yes"
                        selected={selectedYes}
                        disabled={isBusy}
                        onSelect={() => selectMcqAnswer(currentQ, currentYesNo.yes.value)}
                      />
                    </div>
                    <span className="sr-only">Press Y for Yes or N for No.</span>
                  </motion.div>
                </AnimatePresence>
              </div>
            </div>

            <div className="flex items-center justify-between gap-4 border-t border-slate-100 pt-4 sm:pt-5">
              <button
                type="button"
                onClick={() => {
                  if (advanceLockRef.current) return;
                  setNavDirection(-1);
                  setCurrentQuestion((prev) => Math.max(0, prev - 1));
                }}
                disabled={currentQuestion === 0 || isBusy}
                aria-label="Previous question"
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl px-2.5 text-sm font-semibold text-slate-500 transition-colors hover:bg-slate-50 hover:text-[#032B61] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2E58A6]/35 disabled:cursor-not-allowed disabled:opacity-35 sm:px-3"
              >
                <ArrowLeft className="h-4 w-4" /> Back
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // Non-Kolb UI (generic MCQ fallback)
  // normalize options and use safe values

  return (
    <div className="min-h-screen flex items-center justify-center p-4 bg-gray-50">
      <div className="max-w-3xl w-full">
        <Card className="shadow-xl border-0">
          <CardHeader className="pb-4 bg-gradient-to-r from-[#2E58A6] to-[#032B61] text-white rounded-t-lg">
            <div className="flex items-center justify-between mb-4">
              <div className="flex items-center space-x-3">
                <div className="p-2 bg-white/20 rounded-full"><Brain className="h-6 w-6" /></div>
                <div>
                  <CardTitle className="text-white text-xl">{testData.name}</CardTitle>
                  <CardDescription className="text-white/80">Question {currentQuestion + 1} of {testData.questions.length}</CardDescription>
                </div>
              </div>
              <div className="text-sm bg-white/20 px-3 py-1 rounded-full">{progressPercent}%</div>
            </div>
            <div
              className="relative h-2 w-full overflow-hidden rounded-full bg-white/30"
              role="progressbar"
              aria-label="Test progress"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={progressPercent}
            >
              <div
                className="h-full rounded-full bg-white transition-all duration-300"
                style={{ width: `${progress}%` }}
              />
            </div>
          </CardHeader>

          <CardContent className="space-y-6 p-6">
            <AnimatePresence mode="wait">
              <motion.div key={currentQ.questionId} initial={{ opacity: 0, x: 50 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -50 }} transition={{ duration: 0.3, ease: 'easeInOut' }} className="space-y-6">
                <div className="p-5 bg-gradient-to-br from-[#F2E5D8] to-[#E8D5C4] rounded-lg border-l-4 border-[#C6902A]">
                  <h3 className="text-lg font-semibold text-[#032B61] mb-3 leading-relaxed">{currentQ.text}</h3>
                </div>

                <RadioGroup
                  value={(answers[currentQ.questionId] && (answers[currentQ.questionId] as MCQAnswer).kind === 'mcq' ? String((answers[currentQ.questionId] as MCQAnswer).value) : '')}
                  disabled={isAdvancing || submitting}
                  onValueChange={(value) => {
                    const numericValue = Number(value);
                    if (Number.isFinite(numericValue)) {
                      selectMcqAnswer(currentQ, numericValue);
                    }
                  }}
                  className="space-y-3"
                >
                  {mcqOptions.map((option, index) => {
                    const optValue = Number(option.value);
                    const selected = answers[currentQ.questionId] && (answers[currentQ.questionId] as MCQAnswer).kind === 'mcq' && (answers[currentQ.questionId] as MCQAnswer).value === optValue;
                    return (
                      <label key={option._id ?? index} htmlFor={`option-${index}`} className={`flex items-center space-x-3 p-4 rounded-lg border-2 transition-all cursor-pointer ${selected ? 'border-[#2E58A6] bg-[#2E58A6]/5' : 'border-gray-200 hover:border-[#6B86B4] hover:bg-[#F2E5D8]/30'}`}>
                        <RadioGroupItem value={String(optValue)} id={`option-${index}`} className="border-[#2E58A6]" />
                        <span className="text-[#032B61] font-medium flex-1">{String(option.label)}</span>
                      </label>
                    );
                  })}
                </RadioGroup>

                <div className="flex justify-between pt-6 border-t border-gray-200">
                  <Button variant="outline" onClick={() => setCurrentQuestion((p) => Math.max(0, (p as number) - 1))} disabled={currentQuestion === 0 || isAdvancing || submitting} className="border-[#6B86B4] text-[#6B86B4] hover:bg-[#6B86B4] hover:text-white disabled:opacity-50">
                    <ArrowLeft className="h-4 w-4 mr-2" /> Previous
                  </Button>

                  <div className="flex gap-2">
                    <Button onClick={goToNextQuestion} disabled={!currentAnswered || isAdvancing || submitting} className="bg-[#2E58A6] hover:bg-[#032B61] text-white disabled:opacity-50">
                      {currentQuestion === testData.questions.length - 1 ? 'Finish' : 'Next'} <ArrowRight className="h-4 w-4 ml-2" />
                    </Button>
                  </div>
                </div>
              </motion.div>
            </AnimatePresence>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}