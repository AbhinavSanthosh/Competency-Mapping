'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { ArrowLeft, Download, Loader2, Mail } from 'lucide-react';
import { toast } from 'sonner';

import { CapsIcon } from '@/components/brand/CapsBrand';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { BRAND, INK, MUTED } from '@/lib/config';
import { apiGet, clearSession, getToken, postJson } from '@/lib/auth/client';

interface Trait {
  trait: string;
  description: string;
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

interface Report {
  attemptId: string;
  testName: string;
  testLevel: string | null;
  date: string;
  overallSummary: string;
  score: number;
  maxScore?: number;
  percent: number;
  hollandCode?: string;
  isFlatProfile?: boolean;
  hasTieAtCutoff?: boolean;
  aiStatus?: 'pending' | 'completed' | 'failed' | 'not_applicable';
  aiAnalysis?: AiAnalysis | null;
  traits: Trait[];
  strengths: string[];
  weaknesses: string[];
}

function ScoreRing({ percent, score, maxScore }: { percent: number; score: number; maxScore?: number }) {
  const radius = 52;
  const circumference = 2 * Math.PI * radius;
  const offset = circumference - (Math.max(0, Math.min(100, percent)) / 100) * circumference;

  return (
    <div className="relative h-36 w-36">
      <svg className="h-36 w-36 -rotate-90" viewBox="0 0 120 120">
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
        <span className="text-3xl font-semibold" style={{ color: INK }}>{percent}%</span>
        <span className="text-xs" style={{ color: MUTED }}>
          {maxScore ? `score ${score}/${maxScore}` : `score ${score}`}
        </span>
      </div>
    </div>
  );
}

export default function ReportPage({ params }: { params: { attemptId: string } }) {
  const router = useRouter();
  const [report, setReport] = useState<Report | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [busy, setBusy] = useState<string | null>(null);
  const pendingPolls = useRef(0);

  const loadReport = useCallback(async () => {
    if (!getToken()) {
      router.replace(`/auth/login?next=/results/${params.attemptId}`);
      return;
    }

    setLoading(true);
    setLoadError(null);
    const maxAttempts = 15;

    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      try {
        const { res, data } = await apiGet<{ Report: Report; Msg?: string }>(
          `/api/users/attempts/${params.attemptId}`
        );
        if (res.status === 401) {
          clearSession();
          router.replace(`/auth/login?next=/results/${params.attemptId}`);
          return;
        }
        if (res.ok && data.Report) {
          setReport(data.Report);
          setLoading(false);
          return;
        }

        // Result generation is asynchronous; retry briefly while it completes.
        if (attempt < maxAttempts - 1) {
          await new Promise((resolve) => setTimeout(resolve, 1500));
          continue;
        }
        setLoadError(data?.Msg || 'Report not found');
      } catch (err: any) {
        if (attempt < maxAttempts - 1) {
          await new Promise((resolve) => setTimeout(resolve, 1500));
          continue;
        }
        setLoadError(err?.message || 'Could not load your report');
      }
    }

    setLoading(false);
  }, [params.attemptId, router]);

  useEffect(() => {
    loadReport();
  }, [loadReport, reloadKey]);

  useEffect(() => {
    if (!report || report.aiStatus !== 'pending') {
      pendingPolls.current = 0;
      return;
    }
    if (pendingPolls.current >= 10) return;

    let cancelled = false;
    const timer = setTimeout(async () => {
      pendingPolls.current += 1;
      try {
        const { res, data } = await apiGet<{ Report: Report }>(
          `/api/users/attempts/${params.attemptId}`
        );
        if (!cancelled && res.ok && data.Report) {
          setReport(data.Report);
        }
      } catch {
        // Keep showing the deterministic report while the AI job finishes.
      }
    }, 4000);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [report, params.attemptId]);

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

  return (
    <div className="min-h-screen bg-slate-50">
      <header className="border-b bg-white">
        <div className="mx-auto flex h-16 max-w-4xl items-center justify-between px-5">
          <Link href="/riasec" className="flex items-center gap-2">
            <CapsIcon className="h-8 w-8" priority />
            <span className="font-semibold" style={{ color: INK }}>CAPS</span>
          </Link>
          <Button asChild variant="ghost" size="sm">
            <Link href="/results">
              <ArrowLeft className="mr-2 h-4 w-4" />
              My Results
            </Link>
          </Button>
        </div>
      </header>

      <main className="mx-auto max-w-4xl px-5 py-10">
        {loading ? (
          <div className="space-y-4">
            <Skeleton className="h-10 w-1/2" />
            <Skeleton className="h-64 w-full rounded-lg" />
            <Skeleton className="h-40 w-full rounded-lg" />
          </div>
        ) : !report ? (
          <Card className="border-0 shadow-sm">
            <CardContent className="py-16 text-center">
              <h1 className="text-xl font-semibold" style={{ color: INK }}>Report not available</h1>
              <p className="mt-2 text-sm" style={{ color: MUTED }}>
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
        ) : (
          <div className="space-y-6">
            <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
              <div>
                <p className="text-sm" style={{ color: MUTED }}>
                  {new Date(report.date).toLocaleDateString('en-US', {
                    year: 'numeric',
                    month: 'long',
                    day: 'numeric',
                  })}
                </p>
                <h1 className="mt-1 text-3xl font-semibold" style={{ color: INK }}>{report.testName}</h1>
                <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
                  {report.testLevel && (
                    <span style={{ color: MUTED }}>{report.testLevel}</span>
                  )}
                  {report.hollandCode && (
                    <span
                      className="rounded-full px-2.5 py-1 font-semibold"
                      style={{ backgroundColor: '#EEF4FF', color: BRAND }}
                    >
                      Holland Code {report.hollandCode}
                    </span>
                  )}
                  {report.isFlatProfile && (
                    <span className="rounded-full bg-slate-100 px-2.5 py-1 font-medium" style={{ color: MUTED }}>
                      Flat profile
                    </span>
                  )}
                  {report.hasTieAtCutoff && (
                    <span className="rounded-full bg-slate-100 px-2.5 py-1 font-medium" style={{ color: MUTED }}>
                      Tie at cutoff
                    </span>
                  )}
                </div>
              </div>
              <div className="flex gap-2">
                <Button
                  variant="outline"
                  disabled={busy === 'mail'}
                  onClick={emailReport}
                >
                  {busy === 'mail' ? (
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  ) : (
                    <Mail className="mr-2 h-4 w-4" />
                  )}
                  Email report
                </Button>
                <Button
                  className="text-white"
                  disabled={busy === 'pdf'}
                  onClick={downloadPdf}
                  style={{ backgroundColor: BRAND }}
                >
                  {busy === 'pdf' ? (
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  ) : (
                    <Download className="mr-2 h-4 w-4" />
                  )}
                  Download PDF
                </Button>
              </div>
            </div>

            <Card className="border-0 shadow-sm">
              <CardContent className="flex flex-col items-center gap-6 p-8 sm:flex-row sm:items-center">
                <ScoreRing percent={report.percent} score={report.score} maxScore={report.maxScore} />
                <div className="space-y-2 text-center sm:text-left">
                  <h2 className="text-xl font-semibold" style={{ color: INK }}>Overall result</h2>
                  <p className="text-sm leading-relaxed" style={{ color: MUTED }}>
                    {report.overallSummary ||
                      'Here is how you scored across the sections of this assessment.'}
                  </p>
                </div>
              </CardContent>
            </Card>

            <Card className="border-0 shadow-sm">
              <CardContent className="space-y-5 p-8">
                <h2 className="text-xl font-semibold" style={{ color: INK }}>Section scores</h2>
                {report.traits.map((trait) => (
                  <div key={trait.trait} className="space-y-1.5">
                    <div className="flex items-center justify-between text-sm">
                      <span className="font-medium" style={{ color: INK }}>{trait.trait}</span>
                      <span style={{ color: MUTED }}>
                        {trait.percent}%
                        {trait.maxScore ? ` · ${trait.score}/${trait.maxScore}` : ''}
                      </span>
                    </div>
                    <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100">
                      <div
                        className="h-full rounded-full"
                        style={{ width: `${trait.percent}%`, backgroundColor: BRAND }}
                      />
                    </div>
                    {trait.description && (
                      <p className="text-xs" style={{ color: MUTED }}>{trait.description}</p>
                    )}
                  </div>
                ))}
              </CardContent>
            </Card>

            <div className="grid gap-4 sm:grid-cols-2">
              <Card className="border-0 shadow-sm">
                <CardContent className="space-y-3 p-6">
                  <h2 className="text-lg font-semibold" style={{ color: INK }}>Strengths</h2>
                  <div className="flex flex-wrap gap-2">
                    {report.strengths.length ? (
                      report.strengths.map((item) => (
                        <span
                          key={item}
                          className="rounded-full bg-emerald-50 px-3 py-1 text-xs font-medium text-emerald-700"
                        >
                          {item}
                        </span>
                      ))
                    ) : (
                      <p className="text-sm" style={{ color: MUTED }}>Take the test to see your strengths.</p>
                    )}
                  </div>
                </CardContent>
              </Card>

              <Card className="border-0 shadow-sm">
                <CardContent className="space-y-3 p-6">
                  <h2 className="text-lg font-semibold" style={{ color: INK }}>Areas to improve</h2>
                  <div className="flex flex-wrap gap-2">
                    {report.weaknesses.length ? (
                      report.weaknesses.map((item) => (
                        <span
                          key={item}
                          className="rounded-full bg-amber-50 px-3 py-1 text-xs font-medium text-amber-700"
                        >
                          {item}
                        </span>
                      ))
                    ) : (
                      <p className="text-sm" style={{ color: MUTED }}>Nothing flagged yet.</p>
                    )}
                  </div>
                </CardContent>
              </Card>
            </div>

            {report.aiStatus === 'pending' && (
              <Card className="border-0 shadow-sm">
                <CardContent className="space-y-2 p-8">
                  <p className="text-xs font-semibold uppercase tracking-wide" style={{ color: BRAND }}>
                    AI career insights
                  </p>
                  <h2 className="text-xl font-semibold" style={{ color: INK }}>
                    Personalizing your report
                  </h2>
                  <p className="text-sm leading-relaxed" style={{ color: MUTED }}>
                    Your score breakdown is ready. Your personalized career insights are still being generated—check back in a moment.
                  </p>
                </CardContent>
              </Card>
            )}

            {report.aiStatus === 'failed' && (
              <Card className="border-0 shadow-sm">
                <CardContent className="space-y-2 p-8">
                  <p className="text-xs font-semibold uppercase tracking-wide" style={{ color: MUTED }}>
                    AI career insights
                  </p>
                  <p className="text-sm leading-relaxed" style={{ color: MUTED }}>
                    Personalized insights are unavailable right now. Your score breakdown above is complete.
                  </p>
                </CardContent>
              </Card>
            )}

            {report.aiStatus === 'completed' && report.aiAnalysis && (
              <>
                <Card className="border-0 shadow-sm">
                  <CardContent className="space-y-3 p-8">
                    <p className="text-xs font-semibold uppercase tracking-wide" style={{ color: BRAND }}>
                      AI career insight
                    </p>
                    <h2 className="text-2xl font-semibold" style={{ color: INK }}>
                      {report.aiAnalysis.archetypeTitle}
                    </h2>
                    <p className="text-sm leading-relaxed" style={{ color: MUTED }}>
                      {report.aiAnalysis.executiveSummary}
                    </p>
                    {report.aiAnalysis.profileShapeNote && (
                      <p
                        className="rounded-lg p-4 text-sm leading-relaxed"
                        style={{ backgroundColor: '#F7F9FC', color: INK }}
                      >
                        {report.aiAnalysis.profileShapeNote}
                      </p>
                    )}
                  </CardContent>
                </Card>

                {report.aiAnalysis.topTraitInsights?.length > 0 && (
                  <Card className="border-0 shadow-sm">
                    <CardContent className="space-y-5 p-8">
                      <h2 className="text-xl font-semibold" style={{ color: INK }}>Top trait insights</h2>
                      <div className="grid gap-4 sm:grid-cols-2">
                        {report.aiAnalysis.topTraitInsights.map((insight) => (
                          <div key={insight.trait} className="rounded-lg p-4" style={{ backgroundColor: '#F7F9FC' }}>
                            <div className="flex items-center justify-between gap-2">
                              <h3 className="font-semibold" style={{ color: INK }}>{insight.trait}</h3>
                              <span className="text-xs font-semibold" style={{ color: BRAND }}>{insight.percent}%</span>
                            </div>
                            <p className="mt-2 text-sm leading-relaxed" style={{ color: MUTED }}>
                              {insight.strengthNarrative}
                            </p>
                            <p className="mt-3 text-xs leading-relaxed" style={{ color: INK }}>
                              <span className="font-semibold">Ideal environment:</span> {insight.idealWorkEnvironment}
                            </p>
                          </div>
                        ))}
                      </div>
                    </CardContent>
                  </Card>
                )}

                {report.aiAnalysis.growthAndBlindSpots?.length > 0 && (
                  <Card className="border-0 shadow-sm">
                    <CardContent className="space-y-4 p-8">
                      <h2 className="text-xl font-semibold" style={{ color: INK }}>Growth and blind spots</h2>
                      {report.aiAnalysis.growthAndBlindSpots.map((item) => (
                        <div key={`${item.trait}-${item.blindSpot}`} className="rounded-lg border p-4">
                          <p className="text-sm font-semibold" style={{ color: INK }}>{item.trait}</p>
                          <p className="mt-1 text-sm leading-relaxed" style={{ color: MUTED }}>{item.blindSpot}</p>
                          <p className="mt-2 text-sm leading-relaxed" style={{ color: INK }}>
                            <span className="font-semibold">Try this:</span> {item.actionableAdvice}
                          </p>
                        </div>
                      ))}
                    </CardContent>
                  </Card>
                )}

                {report.aiAnalysis.careerMatches?.length > 0 && (
                  <Card className="border-0 shadow-sm">
                    <CardContent className="space-y-4 p-8">
                      <h2 className="text-xl font-semibold" style={{ color: INK }}>Career matches</h2>
                      <div className="grid gap-4 sm:grid-cols-2">
                        {report.aiAnalysis.careerMatches.map((match) => (
                          <div key={`${match.role}-${match.industry}`} className="rounded-lg p-4" style={{ backgroundColor: '#F7F9FC' }}>
                            <div className="flex flex-wrap items-center gap-2">
                              <h3 className="font-semibold" style={{ color: INK }}>{match.role}</h3>
                              <span
                                className="rounded-full px-2 py-0.5 text-[11px] font-semibold"
                                style={{ backgroundColor: '#EEF4FF', color: BRAND }}
                              >
                                {match.hollandAlignment}
                              </span>
                            </div>
                            <p className="mt-1 text-xs font-medium" style={{ color: BRAND }}>{match.industry}</p>
                            <p className="mt-2 text-sm leading-relaxed" style={{ color: MUTED }}>{match.whyItFits}</p>
                          </div>
                        ))}
                      </div>
                    </CardContent>
                  </Card>
                )}

                {report.aiAnalysis.nextSteps?.length > 0 && (
                  <Card className="border-0 shadow-sm">
                    <CardContent className="space-y-4 p-8">
                      <h2 className="text-xl font-semibold" style={{ color: INK }}>Next steps</h2>
                      <ol className="list-decimal space-y-2 pl-5 text-sm leading-relaxed" style={{ color: MUTED }}>
                        {report.aiAnalysis.nextSteps.map((step, index) => (
                          <li key={`${index}-${step}`}>{step}</li>
                        ))}
                      </ol>
                    </CardContent>
                  </Card>
                )}
              </>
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
