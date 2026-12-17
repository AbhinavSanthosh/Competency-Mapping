'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import {
  ArrowLeft,
  Download,
  Loader2,
  Mail,
  RefreshCw,
} from 'lucide-react';
import { toast } from 'sonner';

import { CapsIcon } from '@/components/brand/CapsBrand';
import { HollandHexagon } from '@/components/results/HollandHexagon';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { BRAND, INK, MUTED } from '@/lib/config';
import { apiGet, clearSession, getToken, postJson } from '@/lib/auth/client';
import {
  formatHollandAlignment,
  formatHollandCode,
  formatHollandNames,
} from '@/lib/holland';
import {
  clearRiasecPreview,
  loadRiasecPreview,
  RIASEC_SURVEY_ID,
  RIASEC_TRAITS,
  type RiasecPreview,
} from '@/lib/riasecPreview';
import { cn } from '@/lib/utils';

interface Trait {
  trait: string;
  score: number;
  maxScore?: number;
  percent: number;
}

interface TopTraitInsight {
  trait: string;
  percent: number;
  strengthNarrative: string;
  idealWorkEnvironment: string;
}

interface GrowthAndBlindSpot {
  trait: string;
  blindSpot: string;
  actionableAdvice: string;
}

interface CareerMatch {
  role: string;
  industry: string;
  hollandAlignment: string;
  whyItFits: string;
}

interface AiAnalysis {
  hollandCode: string;
  archetypeTitle: string;
  executiveSummary: string;
  profileShapeNote: string;
  topTraitInsights: TopTraitInsight[];
  growthAndBlindSpots: GrowthAndBlindSpot[];
  careerMatches: CareerMatch[];
  nextSteps: string[];
}

type AiStatus = 'pending' | 'completed' | 'failed' | 'not_applicable';

interface Report {
  attemptId: string;
  surveyId?: string;
  testName: string;
  testLevel: string | null;
  date: string;
  overallSummary: string;
  score: number;
  maxScore?: number;
  percent: number;
  hollandCode?: string;
  aiStatus?: AiStatus;
  aiAnalysis?: AiAnalysis | null;
  endorsedStatementsByTopTrait?: Record<string, string[]> | null;
  traits: Trait[];
  strengths: string[];
  weaknesses: string[];
}

interface ReportView {
  attemptId: string;
  surveyId: string;
  testName: string;
  testLevel: string | null;
  date: string;
  overallSummary: string;
  score: number;
  maxScore?: number;
  percent: number;
  hollandCode: string;
  aiStatus: AiStatus;
  aiAnalysis: AiAnalysis | null;
  endorsedStatementsByTopTrait: Record<string, string[]> | null;
  traits: Trait[];
  strengths: string[];
  weaknesses: string[];
}

const TRAIT_INITIALS: Record<string, string> = {
  Realistic: 'R',
  Investigative: 'I',
  Artistic: 'A',
  Social: 'S',
  Enterprising: 'E',
  Conventional: 'C',
};

const RIASEC_TRAIT_SET = new Set<string>(RIASEC_TRAITS);

function traitInitial(trait: string): string {
  return TRAIT_INITIALS[trait] || String(trait || '').trim().charAt(0).toUpperCase();
}

function hasRiasecTraits(traits: Trait[]): boolean {
  if (!Array.isArray(traits) || traits.length !== RIASEC_TRAITS.length) return false;
  return RIASEC_TRAITS.every((name) => traits.some((item) => item.trait === name));
}

function isRiasecReport(view: ReportView): boolean {
  return view.surveyId === RIASEC_SURVEY_ID || hasRiasecTraits(view.traits);
}

function toReportView(report: Report | null, preview: RiasecPreview | null): ReportView | null {
  if (report) {
    return {
      attemptId: report.attemptId,
      surveyId:
        report.surveyId ||
        preview?.surveyId ||
        (hasRiasecTraits(report.traits || []) ? RIASEC_SURVEY_ID : ''),
      testName: report.testName,
      testLevel: report.testLevel ?? null,
      date: report.date,
      overallSummary: report.overallSummary || '',
      score: report.score,
      maxScore: report.maxScore,
      percent: report.percent,
      hollandCode: report.hollandCode || '',
      aiStatus: report.aiStatus || 'not_applicable',
      aiAnalysis: report.aiAnalysis || null,
      endorsedStatementsByTopTrait:
        report.endorsedStatementsByTopTrait ||
        preview?.endorsedStatementsByTopTrait ||
        null,
      traits: Array.isArray(report.traits) ? report.traits : [],
      strengths: Array.isArray(report.strengths) ? report.strengths : [],
      weaknesses: Array.isArray(report.weaknesses) ? report.weaknesses : [],
    };
  }

  if (preview) {
    return {
      attemptId: preview.attemptId,
      surveyId: preview.surveyId,
      testName: preview.testName,
      testLevel: preview.testLevel ?? null,
      date: preview.date,
      overallSummary: preview.overallSummary,
      score: preview.score,
      maxScore: preview.maxScore,
      percent: preview.percent,
      hollandCode: preview.hollandCode,
      aiStatus: 'pending',
      aiAnalysis: null,
      endorsedStatementsByTopTrait: preview.endorsedStatementsByTopTrait,
      traits: preview.traits,
      strengths: preview.strengths,
      weaknesses: preview.weaknesses,
    };
  }

  return null;
}

function formatReportDate(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleDateString('en-US', {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  });
}

function ScoreRing({
  percent,
  score,
  maxScore,
}: {
  percent: number;
  score: number;
  maxScore?: number;
}) {
  const radius = 52;
  const circumference = 2 * Math.PI * radius;
  const safePercent = Math.max(0, Math.min(100, Number.isFinite(percent) ? percent : 0));
  const offset = circumference - (safePercent / 100) * circumference;

  return (
    <div className="relative h-36 w-36 shrink-0">
      <svg className="h-36 w-36 -rotate-90" viewBox="0 0 120 120" aria-hidden="true">
        <circle cx="60" cy="60" r={radius} fill="none" stroke="#E2E8F0" strokeWidth="10" />
        <circle
          cx="60"
          cy="60"
          r={radius}
          fill="none"
          stroke={BRAND}
          strokeWidth="10"
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={offset}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <span className="text-3xl font-semibold" style={{ color: INK }}>
          {Math.round(safePercent)}%
        </span>
        <span className="text-xs" style={{ color: MUTED }}>
          {maxScore ? `score ${score}/${maxScore}` : `score ${score}`}
        </span>
      </div>
    </div>
  );
}

function TraitScoreBars({
  traits,
  isRiasec,
}: {
  traits: Trait[];
  isRiasec: boolean;
}) {
  return (
    <div className="space-y-5">
      {traits.map((trait, index) => {
        const percent = Math.max(0, Math.min(100, Number(trait.percent) || 0));
        const isTop = isRiasec && index < 3;
        const showRawScore =
          isRiasec && typeof trait.maxScore === 'number' && trait.maxScore > 0;
        return (
          <div key={trait.trait} className="space-y-2">
            <div className="flex items-center justify-between gap-3 text-sm">
              <div className="flex min-w-0 items-center gap-2.5">
                <span
                  className={cn(
                    'flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-xs font-bold',
                    isTop
                      ? 'bg-[#032B61] text-white'
                      : isRiasec
                        ? 'bg-slate-100 text-slate-500'
                        : 'bg-[#EEF4FF] text-[#2E58A6]'
                  )}
                  aria-hidden="true"
                >
                  {traitInitial(trait.trait)}
                </span>
                <span className="truncate font-semibold" style={{ color: INK }}>
                  {trait.trait}
                </span>
              </div>
              <div className="flex shrink-0 items-baseline gap-2">
                {showRawScore && (
                  <span className="text-xs tabular-nums" style={{ color: MUTED }}>
                    {Math.round(Number(trait.score) || 0)}/{Math.round(Number(trait.maxScore) || 0)}
                  </span>
                )}
                <span
                  className="w-10 text-right text-sm font-bold tabular-nums"
                  style={{ color: INK }}
                >
                  {Math.round(percent)}%
                </span>
              </div>
            </div>
            <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-100">
              <div
                className="h-full rounded-full transition-[width] duration-700 ease-out"
                style={{
                  width: `${percent}%`,
                  background: 'linear-gradient(90deg, #032B61 0%, #2E58A6 100%)',
                }}
              />
            </div>
          </div>
        );
      })}
    </div>
  );
}

function InsightsPending({
  insightsSlow,
  onRefresh,
}: {
  insightsSlow: boolean;
  onRefresh: () => void;
}) {
  return (
    <Card className="rounded-2xl border-0 shadow-sm">
      <CardContent
        className="flex flex-col items-center justify-center gap-4 px-6 py-14 text-center"
        aria-live="polite"
        aria-busy="true"
      >
        <div
          className="h-14 w-14 rounded-full border-4 border-[#EEF4FF] border-t-[#2E58A6] animate-spin motion-reduce:animate-none"
          role="status"
          aria-label="Loading your AI career insights"
        />
        <div>
          <p className="text-sm font-semibold" style={{ color: INK }}>
            Loading your AI career insights…
          </p>
          <p className="mx-auto mt-1 max-w-sm text-xs leading-relaxed" style={{ color: MUTED }}>
            Your scores are ready. We&apos;re matching your archetype, career ideas, and next
            steps.
          </p>
        </div>
        {insightsSlow && (
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={onRefresh}
            className="border-slate-200"
          >
            <RefreshCw className="mr-2 h-3.5 w-3.5" />
            Refresh
          </Button>
        )}
      </CardContent>
    </Card>
  );
}

export default function ReportPage({ params }: { params: { attemptId: string } }) {
  const router = useRouter();
  const attemptId = params.attemptId;
  const [report, setReport] = useState<Report | null>(null);
  const [preview, setPreview] = useState<RiasecPreview | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [pollKey, setPollKey] = useState(0);
  const [busy, setBusy] = useState<string | null>(null);
  const [insightsSlow, setInsightsSlow] = useState(false);
  const requestSeq = useRef(0);
  const reportAiStatus = report?.aiStatus;

  // Read the deterministic submit-time preview synchronously after hydration
  // so real scores appear before any network round-trip completes.
  useEffect(() => {
    const stored = loadRiasecPreview(attemptId);
    if (stored) setPreview(stored);
  }, [attemptId]);

  const loadReport = useCallback(async () => {
    if (!getToken()) {
      router.replace(`/auth/login?next=/results/${attemptId}`);
      return;
    }

    const sequence = requestSeq.current + 1;
    requestSeq.current = sequence;
    setLoading(true);
    setLoadError(null);
    setInsightsSlow(false);

    let lastMessage = 'Report not found';
    const maxAttempts = 4;

    for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
      if (sequence !== requestSeq.current) return;
      try {
        const { res, data } = await apiGet<{ Report: Report; Msg?: string }>(
          `/api/users/attempts/${attemptId}`
        );
        if (sequence !== requestSeq.current) return;

        if (res.status === 401) {
          clearSession();
          router.replace(`/auth/login?next=/results/${attemptId}`);
          return;
        }
        if (res.ok && data.Report) {
          setReport(data.Report);
          setLoadError(null);
          setLoading(false);
          clearRiasecPreview(attemptId);
          return;
        }
        lastMessage = data?.Msg || 'Report not found';
      } catch (err: any) {
        if (sequence !== requestSeq.current) return;
        lastMessage = err?.message || 'Could not load your report';
      }

      if (attempt < maxAttempts - 1) {
        await new Promise((resolve) => setTimeout(resolve, 700 * (attempt + 1)));
      }
    }

    if (sequence !== requestSeq.current) return;
    setLoadError(lastMessage);
    setLoading(false);
  }, [attemptId, router]);

  useEffect(() => {
    loadReport();
  }, [loadReport, reloadKey]);

  // Poll gently while the AI narrative is still generating. Deterministic
  // scores are already on screen from the preview or the pending report.
  useEffect(() => {
    if (reportAiStatus !== 'pending') return;

    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let polls = 0;
    const maxPolls = 22;

    const schedule = (delay: number) => {
      timer = setTimeout(async () => {
        if (cancelled) return;
        polls += 1;
        try {
          const { res, data } = await apiGet<{ Report: Report }>(
            `/api/users/attempts/${attemptId}`
          );
          if (cancelled) return;
          if (res.ok && data.Report) {
            setReport(data.Report);
            if (data.Report.aiStatus !== 'pending') {
              setInsightsSlow(false);
              return;
            }
          }
        } catch {
          // Keep the scores visible and retry below.
        }
        if (cancelled) return;
        if (polls >= maxPolls) {
          setInsightsSlow(true);
          return;
        }
        schedule(Math.min(3200, 1600 + polls * 220));
      }, delay);
    };

    schedule(1500);
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [reportAiStatus, attemptId, pollKey]);

  const downloadPdf = async () => {
    if (!report) return;
    setBusy('pdf');
    try {
      const token = getToken();
      const res = await fetch(`/backend/api/users/attempts/${report.attemptId}/pdf`, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
        credentials: 'include',
      });
      if (!res.ok) throw new Error('Could not download the report');
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `${report.testName.replace(/\s+/g, '-').toLowerCase()}-report.pdf`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
    } catch (err: any) {
      toast.error(err?.message || 'Could not download the report');
    } finally {
      setBusy(null);
    }
  };

  const emailReport = async () => {
    if (!report) return;
    setBusy('mail');
    try {
      const { res, data } = await postJson<any>(`/api/users/attempts/${report.attemptId}/email`, {});
      if (!res.ok) throw new Error(data?.Msg || 'Could not send the email');
      toast.success(data?.Msg || 'Report sent to your email');
    } catch (err: any) {
      toast.error(err?.message || 'Could not send the email');
    } finally {
      setBusy(null);
    }
  };

  const retryInsights = async () => {
    if (!report) return;
    setBusy('retry');
    try {
      const { res, data } = await postJson<{ Report: Report; Msg?: string }>(
        `/api/users/attempts/${report.attemptId}/retry-insights`,
        {}
      );
      if (!res.ok || !data?.Report) {
        throw new Error(data?.Msg || 'Could not retry your insights');
      }
      setReport(data.Report);
      setInsightsSlow(false);
      setPollKey((key) => key + 1);
      if (data.Report.aiStatus === 'pending') {
        toast.success('Generating your personalized insights…');
      } else if (data.Report.aiStatus === 'failed') {
        toast.error('Personalized insights are still unavailable. Please try again shortly.');
      }
    } catch (err: any) {
      toast.error(err?.message || 'Could not retry your insights');
    } finally {
      setBusy(null);
    }
  };

  const view = toReportView(report, preview);
  const isRiasec = view ? isRiasecReport(view) : false;
  const topTraits = view ? view.traits.slice(0, 3).map((item) => item.trait) : [];
  const hollandLetters = view
    ? String(view.hollandCode || '')
        .replace(/[^RIASEC]/gi, '')
        .toUpperCase()
        .split('')
        .slice(0, 3)
    : [];
  const aiPending = Boolean(view && view.aiStatus === 'pending');
  const aiFailed = view?.aiStatus === 'failed';
  const aiCompleted = view?.aiStatus === 'completed' && Boolean(view?.aiAnalysis);

  return (
    <div className="min-h-screen bg-slate-50">
      <header className="border-b bg-white">
        <div className="mx-auto flex h-16 max-w-5xl items-center justify-between px-5">
          <Link href="/riasec" className="flex items-center gap-2">
            <CapsIcon className="h-8 w-8" priority />
            <span className="font-semibold" style={{ color: INK }}>
              CAPS
            </span>
          </Link>
          <Button asChild variant="ghost" size="sm">
            <Link href="/results">
              <ArrowLeft className="mr-2 h-4 w-4" />
              My Results
            </Link>
          </Button>
        </div>
      </header>

      <main className="mx-auto max-w-5xl px-5 py-8 sm:py-10">
        {!view ? (
          loading ? (
            <div
              className="flex flex-col items-center justify-center py-24 text-center"
              aria-busy="true"
            >
              <div
                className="h-14 w-14 rounded-full border-4 border-[#EEF4FF] border-t-[#2E58A6] animate-spin motion-reduce:animate-none"
                role="status"
                aria-label="Loading your results"
              />
              <p className="mt-4 text-sm font-medium" style={{ color: MUTED }}>
                Loading your results…
              </p>
            </div>
          ) : (
            <Card className="rounded-2xl border-0 shadow-sm">
              <CardContent className="flex flex-col items-center py-16 text-center">
                <div
                  className="flex h-14 w-14 items-center justify-center rounded-full"
                  style={{ backgroundColor: '#EEF4FF' }}
                >
                  <RefreshCw className="h-6 w-6" style={{ color: BRAND }} />
                </div>
                <h1 className="mt-4 text-xl font-semibold" style={{ color: INK }}>
                  Report not available
                </h1>
                <p className="mt-2 max-w-md text-sm" style={{ color: MUTED }}>
                  {loadError === 'Report not found' || !loadError
                    ? 'This report is still being prepared or does not belong to your account. Try again in a moment.'
                    : loadError}
                </p>
                <div className="mt-6 flex flex-wrap justify-center gap-2">
                  <Button
                    className="text-white"
                    style={{ backgroundColor: BRAND }}
                    onClick={() => setReloadKey((key) => key + 1)}
                  >
                    Try again
                  </Button>
                  <Button asChild variant="outline">
                    <Link href="/results">Back to My Results</Link>
                  </Button>
                </div>
              </CardContent>
            </Card>
          )
        ) : (
          <div className="space-y-6">
            <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
              <div>
                <p className="text-sm" style={{ color: MUTED }}>
                  {formatReportDate(view.date)}
                </p>
                <h1 className="mt-1 text-3xl font-semibold tracking-[-0.01em]" style={{ color: INK }}>
                  {view.testName}
                </h1>
                <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
                  {view.testLevel && <span style={{ color: MUTED }}>{view.testLevel}</span>}
                  {isRiasec && view.hollandCode && (
                    <span
                      className="rounded-full px-3 py-1 font-semibold"
                      style={{ backgroundColor: '#EEF4FF', color: BRAND }}
                      title="Holland Code"
                    >
                      {formatHollandCode(view.hollandCode)}
                    </span>
                  )}
                  {view.strengths[0] && !isRiasec && (
                    <span
                      className="rounded-full px-3 py-1 font-semibold"
                      style={{ backgroundColor: '#EEF4FF', color: BRAND }}
                    >
                      Top section: {view.strengths[0]}
                    </span>
                  )}
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button
                  variant="outline"
                  disabled={!report || busy === 'mail'}
                  title={!report ? 'Available as soon as your report syncs' : undefined}
                  onClick={emailReport}
                  className="border-slate-200"
                >
                  {busy === 'mail' ? (
                    <Loader2 className="mr-2 h-4 w-4 animate-spin motion-reduce:animate-none" />
                  ) : (
                    <Mail className="mr-2 h-4 w-4" />
                  )}
                  Email report
                </Button>
                <Button
                  className="text-white"
                  disabled={!report || busy === 'pdf'}
                  title={!report ? 'Available as soon as your report syncs' : undefined}
                  onClick={downloadPdf}
                  style={{ backgroundColor: BRAND }}
                >
                  {busy === 'pdf' ? (
                    <Loader2 className="mr-2 h-4 w-4 animate-spin motion-reduce:animate-none" />
                  ) : (
                    <Download className="mr-2 h-4 w-4" />
                  )}
                  Download PDF
                </Button>
              </div>
            </div>

            {loadError && (
              <div className="flex flex-col gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900 sm:flex-row sm:items-center sm:justify-between">
                <span>
                  Showing your instant score preview. We couldn&apos;t sync the full report
                  yet — your scores are safe.
                </span>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => setReloadKey((key) => key + 1)}
                  className="border-amber-300 bg-white text-amber-900 hover:bg-amber-100"
                >
                  <RefreshCw className="mr-2 h-3.5 w-3.5" />
                  Retry
                </Button>
              </div>
            )}

            <Card className="overflow-hidden rounded-2xl border-0 shadow-sm">
              <CardContent
                className={cn(
                  'p-6 sm:p-8',
                  isRiasec &&
                    'grid gap-8 lg:grid-cols-[minmax(0,1.05fr)_minmax(0,0.95fr)] lg:items-center'
                )}
              >
                <div className="space-y-6">
                  {isRiasec ? (
                    <>
                      <div>
                        <p
                          className="text-[11px] font-semibold uppercase tracking-[0.18em]"
                          style={{ color: BRAND }}
                        >
                          Your Holland Code
                        </p>
                        <div className="mt-3 flex flex-wrap items-center gap-4">
                          <div
                            className="flex items-center gap-2"
                            role="img"
                            aria-label={`Holland Code ${hollandLetters.join('')}`}
                          >
                            {hollandLetters.map((letter, index) => (
                              <span
                                key={`${letter}-${index}`}
                                className={cn(
                                  'flex h-14 w-14 items-center justify-center rounded-2xl text-2xl font-bold sm:h-16 sm:w-16 sm:text-3xl',
                                  index === 0
                                    ? 'bg-[#032B61] text-white shadow-[0_10px_24px_rgba(3,43,97,0.22)]'
                                    : index === 1
                                      ? 'bg-[#2E58A6] text-white shadow-[0_10px_24px_rgba(46,88,166,0.2)]'
                                      : 'bg-[#FBF5E8] text-[#8A6218] ring-1 ring-[#EBD6A6]'
                                )}
                              >
                                {letter}
                              </span>
                            ))}
                          </div>
                        </div>
                        <p className="mt-3 text-sm font-medium" style={{ color: INK }}>
                          {formatHollandNames(view.hollandCode)}
                        </p>
                        <p className="mt-1 text-sm leading-relaxed" style={{ color: MUTED }}>
                          Your strongest interest themes, based on your answers.
                        </p>
                      </div>

                      <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
                        <ScoreRing
                          percent={view.percent}
                          score={view.score}
                          maxScore={view.maxScore}
                        />
                        <div className="space-y-1.5">
                          <p
                            className="text-xs font-semibold uppercase tracking-wide"
                            style={{ color: BRAND }}
                          >
                            Overall score
                          </p>
                          <p className="text-sm leading-relaxed" style={{ color: MUTED }}>
                            Your top themes are{' '}
                            <span className="font-semibold" style={{ color: INK }}>
                              {topTraits.join(', ')}
                            </span>
                            . See the six trait scores below for the full picture.
                          </p>
                        </div>
                      </div>
                    </>
                  ) : (
                    <>
                      <div>
                        <p
                          className="text-[11px] font-semibold uppercase tracking-[0.18em]"
                          style={{ color: BRAND }}
                        >
                          Overall result
                        </p>
                        <h2
                          className="mt-2 text-2xl font-semibold"
                          style={{ color: INK }}
                        >
                          {view.testName}
                        </h2>
                      </div>
                      <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
                        <ScoreRing
                          percent={view.percent}
                          score={view.score}
                          maxScore={view.maxScore}
                        />
                        <p className="text-sm leading-relaxed" style={{ color: MUTED }}>
                          {view.overallSummary ||
                            'Here is how you scored across the sections of this assessment.'}
                        </p>
                      </div>
                    </>
                  )}
                </div>

                {isRiasec && (
                  <div className="mx-auto w-full max-w-[350px]">
                    <div className="rounded-2xl border border-[#E6EEF9] bg-[#F8FBFF] p-2 sm:p-3">
                      <HollandHexagon traits={view.traits} />
                    </div>
                  </div>
                )}
              </CardContent>
            </Card>

            <Card className="rounded-2xl border-0 shadow-sm">
              <CardContent className="space-y-6 p-6 sm:p-8">
                <div>
                  <h2 className="text-xl font-semibold" style={{ color: INK }}>
                    {isRiasec ? 'Trait scores' : 'Section scores'}
                  </h2>
                  <p className="mt-1 text-sm" style={{ color: MUTED }}>
                    {isRiasec
                      ? 'Your percentage match across the six Holland themes.'
                      : 'How you scored across each section.'}
                  </p>
                </div>
                <TraitScoreBars traits={view.traits} isRiasec={isRiasec} />
              </CardContent>
            </Card>

            <div className="grid gap-4 sm:grid-cols-2">
              <Card className="rounded-2xl border-0 shadow-sm">
                <CardContent className="space-y-3 p-6">
                  <h2 className="text-lg font-semibold" style={{ color: INK }}>
                    Strengths
                  </h2>
                  <div className="flex flex-wrap gap-2">
                    {view.strengths.length ? (
                      view.strengths.map((item) => (
                        <span
                          key={item}
                          className="rounded-full bg-emerald-50 px-3 py-1 text-xs font-medium text-emerald-700"
                        >
                          {item}
                        </span>
                      ))
                    ) : (
                      <p className="text-sm" style={{ color: MUTED }}>
                        Take the test to see your strengths.
                      </p>
                    )}
                  </div>
                </CardContent>
              </Card>

              <Card className="rounded-2xl border-0 shadow-sm">
                <CardContent className="space-y-3 p-6">
                  <h2 className="text-lg font-semibold" style={{ color: INK }}>
                    Areas to improve
                  </h2>
                  <div className="flex flex-wrap gap-2">
                    {view.weaknesses.length ? (
                      view.weaknesses.map((item) => (
                        <span
                          key={item}
                          className="rounded-full bg-amber-50 px-3 py-1 text-xs font-medium text-amber-700"
                        >
                          {item}
                        </span>
                      ))
                    ) : (
                      <p className="text-sm" style={{ color: MUTED }}>
                        Nothing flagged yet.
                      </p>
                    )}
                  </div>
                </CardContent>
              </Card>
            </div>

            {isRiasec && aiPending && (
              <InsightsPending
                insightsSlow={insightsSlow}
                onRefresh={() => {
                  setInsightsSlow(false);
                  setPollKey((key) => key + 1);
                }}
              />
            )}

            {aiFailed && (
              <Card className="rounded-2xl border-0 shadow-sm">
                <CardContent className="space-y-3 p-6 sm:p-8">
                  <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
                    <div className="min-w-0 space-y-2">
                      <p
                        className="text-xs font-semibold uppercase tracking-wide"
                        style={{ color: MUTED }}
                      >
                        AI career insights
                      </p>
                      <p className="text-sm leading-relaxed" style={{ color: MUTED }}>
                        Personalized insights are unavailable right now. Your score breakdown
                        above is complete.
                      </p>
                    </div>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={retryInsights}
                      disabled={busy === 'retry'}
                      className="shrink-0 border-slate-200"
                    >
                      {busy === 'retry' ? (
                        <Loader2 className="mr-2 h-3.5 w-3.5 animate-spin motion-reduce:animate-none" />
                      ) : (
                        <RefreshCw className="mr-2 h-3.5 w-3.5" />
                      )}
                      {busy === 'retry' ? 'Retrying…' : 'Try again'}
                    </Button>
                  </div>
                </CardContent>
              </Card>
            )}

            {aiCompleted && view.aiAnalysis && (
              <div className="space-y-4">
                <Card className="rounded-2xl border-0 shadow-sm">
                  <CardContent className="space-y-3 p-6 sm:p-8">
                    <p
                      className="text-xs font-semibold uppercase tracking-[0.16em]"
                      style={{ color: BRAND }}
                    >
                      AI career insight
                    </p>
                    <h2 className="text-2xl font-semibold" style={{ color: INK }}>
                      {view.aiAnalysis.archetypeTitle}
                    </h2>
                    <p className="text-sm leading-relaxed" style={{ color: MUTED }}>
                      {view.aiAnalysis.executiveSummary}
                    </p>
                    {view.aiAnalysis.profileShapeNote && (
                      <p
                        className="rounded-xl p-4 text-sm leading-relaxed"
                        style={{ backgroundColor: '#F7F9FC', color: INK }}
                      >
                        {view.aiAnalysis.profileShapeNote}
                      </p>
                    )}
                  </CardContent>
                </Card>

                {view.aiAnalysis.topTraitInsights?.length > 0 && (
                  <Card className="rounded-2xl border-0 shadow-sm">
                    <CardContent className="space-y-5 p-6 sm:p-8">
                      <h2 className="text-xl font-semibold" style={{ color: INK }}>
                        Top trait insights
                      </h2>
                      <div className="grid gap-4 sm:grid-cols-2">
                        {view.aiAnalysis.topTraitInsights.map((insight) => (
                          <div
                            key={insight.trait}
                            className="rounded-xl p-4"
                            style={{ backgroundColor: '#F7F9FC' }}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <h3 className="font-semibold" style={{ color: INK }}>
                                {insight.trait}
                              </h3>
                              <span
                                className="text-xs font-semibold"
                                style={{ color: BRAND }}
                              >
                                {insight.percent}%
                              </span>
                            </div>
                            <p
                              className="mt-2 text-sm leading-relaxed"
                              style={{ color: MUTED }}
                            >
                              {insight.strengthNarrative}
                            </p>
                            <p
                              className="mt-3 text-xs leading-relaxed"
                              style={{ color: INK }}
                            >
                              <span className="font-semibold">Ideal environment:</span>{' '}
                              {insight.idealWorkEnvironment}
                            </p>
                          </div>
                        ))}
                      </div>
                    </CardContent>
                  </Card>
                )}

                {view.aiAnalysis.growthAndBlindSpots?.length > 0 && (
                  <Card className="rounded-2xl border-0 shadow-sm">
                    <CardContent className="space-y-4 p-6 sm:p-8">
                      <h2 className="text-xl font-semibold" style={{ color: INK }}>
                        Watch-Outs &amp; Tips
                      </h2>
                      {view.aiAnalysis.growthAndBlindSpots.map((item) => (
                        <div
                          key={`${item.trait}-${item.blindSpot}`}
                          className="rounded-xl border border-slate-100 p-4"
                        >
                          <p className="text-sm font-semibold" style={{ color: INK }}>
                            {item.trait}
                          </p>
                          <p className="mt-1 text-sm leading-relaxed" style={{ color: MUTED }}>
                            {item.blindSpot}
                          </p>
                          <p className="mt-2 text-sm leading-relaxed" style={{ color: INK }}>
                            <span className="font-semibold">Try this:</span>{' '}
                            {item.actionableAdvice}
                          </p>
                        </div>
                      ))}
                    </CardContent>
                  </Card>
                )}

                {view.aiAnalysis.careerMatches?.length > 0 && (
                  <Card className="rounded-2xl border-0 shadow-sm">
                    <CardContent className="space-y-4 p-6 sm:p-8">
                      <h2 className="text-xl font-semibold" style={{ color: INK }}>
                        Career matches
                      </h2>
                      <div className="grid gap-4 sm:grid-cols-2">
                        {view.aiAnalysis.careerMatches.map((match) => (
                          <div
                            key={`${match.role}-${match.industry}`}
                            className="rounded-xl p-4"
                            style={{ backgroundColor: '#F7F9FC' }}
                          >
                            <div className="flex flex-wrap items-center gap-2">
                              <h3 className="font-semibold" style={{ color: INK }}>
                                {match.role}
                              </h3>
                              {match.hollandAlignment && (
                                <span
                                  className="rounded-full px-2 py-0.5 text-[11px] font-semibold"
                                  style={{ backgroundColor: '#EEF4FF', color: BRAND }}
                                  title="Trait fit"
                                >
                                  {formatHollandAlignment(match.hollandAlignment)}
                                </span>
                              )}
                            </div>
                            <p
                              className="mt-1 text-xs font-medium"
                              style={{ color: BRAND }}
                            >
                              {match.industry}
                            </p>
                            <p
                              className="mt-2 text-sm leading-relaxed"
                              style={{ color: MUTED }}
                            >
                              {match.whyItFits}
                            </p>
                          </div>
                        ))}
                      </div>
                    </CardContent>
                  </Card>
                )}

                {view.aiAnalysis.nextSteps?.length > 0 && (
                  <Card className="rounded-2xl border-0 shadow-sm">
                    <CardContent className="space-y-4 p-6 sm:p-8">
                      <h2 className="text-xl font-semibold" style={{ color: INK }}>
                        Next steps
                      </h2>
                      <ol
                        className="list-decimal space-y-2 pl-5 text-sm leading-relaxed"
                        style={{ color: MUTED }}
                      >
                        {view.aiAnalysis.nextSteps.map((step, index) => (
                          <li key={`${index}-${step}`}>{step}</li>
                        ))}
                      </ol>
                    </CardContent>
                  </Card>
                )}
              </div>
            )}

            <p className="text-center text-xs" style={{ color: MUTED }}>
              This report is for guidance only and is not a clinical diagnosis.
            </p>
          </div>
        )}
      </main>
    </div>
  );
}
