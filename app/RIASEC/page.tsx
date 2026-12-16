'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowRight, BarChart3, Brain, Clock, FileText, Loader2 } from 'lucide-react';
import { toast } from 'sonner';

import { AppHeader } from '@/components/layout/app-header';
import { SecureAccountBanner } from '@/components/dashboard/secure-account-banner';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { BRAND, INK, MUTED } from '@/lib/config';
import {
  apiGet,
  clearSession,
  firstName,
  getMe,
  getToken,
  SessionUser,
} from '@/lib/auth/client';

const RIASEC_SURVEY_ID = '2CF5A30';

interface Attempt {
  attemptId: string;
  surveyId: string;
  name: string;
  level: string | null;
  dateAttempted: string;
  score: number;
  summary: string;
}

function formatDate(value: string) {
  return new Date(value).toLocaleDateString('en-US', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
}

export default function RiasecPage() {
  const router = useRouter();
  const [user, setUser] = useState<SessionUser | null>(null);
  const [attempts, setAttempts] = useState<Attempt[]>([]);
  const [loading, setLoading] = useState(true);
  const [resultsError, setResultsError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!getToken()) {
      router.replace('/auth/login?next=/riasec');
      return;
    }

    try {
      const me = await getMe();
      if (!me) {
        clearSession();
        router.replace('/auth/login?next=/riasec');
        return;
      }
      setUser(me);

      const { res, data } = await apiGet<{ Data: Attempt[]; Msg?: string }>('/api/users/attempts');
      if (res.status === 401) {
        clearSession();
        router.replace('/auth/login?next=/riasec');
        return;
      }
      if (!res.ok) {
        setResultsError(data?.Msg || 'Could not load your results');
        toast.error(data?.Msg || 'Could not load your results');
        return;
      }

      const riasecAttempts = (data.Data || []).filter(
        (attempt) => attempt.surveyId === RIASEC_SURVEY_ID
      );
      setAttempts(riasecAttempts);
    } catch (err: any) {
      setResultsError(err?.message || 'Could not load your results');
      toast.error('Could not load your results');
    } finally {
      setLoading(false);
    }
  }, [router]);

  useEffect(() => {
    load();
  }, [load]);

  if (loading) {
    return (
      <div className="min-h-screen" style={{ backgroundColor: '#F7F9FC' }}>
        <AppHeader user={user} />
        <main className="mx-auto flex max-w-5xl items-center justify-center px-5 py-24">
          <div className="flex flex-col items-center gap-3">
            <div
              className="flex h-11 w-11 items-center justify-center rounded-xl"
              style={{ backgroundColor: `${BRAND}14` }}
            >
              <Loader2 className="h-5 w-5 animate-spin" style={{ color: BRAND }} />
            </div>
            <p className="text-sm" style={{ color: MUTED }}>
              Loading your dashboard...
            </p>
          </div>
        </main>
      </div>
    );
  }

  const latest = attempts[0];

  return (
    <div className="min-h-screen" style={{ backgroundColor: '#F7F9FC' }}>
      <AppHeader user={user} />

      <main className="mx-auto max-w-5xl px-5 py-10">
        <div className="space-y-8">
          <SecureAccountBanner />

          <div>
            <h1 className="text-3xl font-semibold tracking-tight" style={{ color: INK }}>
              Welcome back, {firstName(user?.name)}
            </h1>
            <p className="mt-1.5 text-sm" style={{ color: MUTED }}>
              Your RIASEC assessment and reports, all in one place.
            </p>
          </div>

          <div className="grid gap-6 lg:grid-cols-[1.55fr_1fr]">
            <Card className="overflow-hidden rounded-2xl border border-slate-200/70 bg-white shadow-xl shadow-slate-200/50">
              <CardContent className="p-8">
                <div className="flex items-start justify-between gap-4">
                  <span
                    className="inline-block rounded-full px-3 py-1 text-xs font-medium"
                    style={{ backgroundColor: `${BRAND}14`, color: BRAND }}
                  >
                    RIASEC Assessment
                  </span>
                  <div
                    className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl"
                    style={{ backgroundColor: `${BRAND}12` }}
                  >
                    <Brain className="h-5 w-5" style={{ color: BRAND }} />
                  </div>
                </div>

                <h2 className="mt-5 text-2xl font-semibold" style={{ color: INK }}>
                  RIASEC Personality Test
                </h2>
                <p className="mt-2 max-w-xl text-sm leading-relaxed" style={{ color: MUTED }}>
                  Understand your interests across six personality types — Realistic,
                  Investigative, Artistic, Social, Enterprising, and Conventional.
                </p>

                <div className="mt-6 flex flex-wrap items-center gap-2.5">
                  <span
                    className="inline-flex items-center gap-1.5 rounded-full bg-slate-50 px-3 py-1.5 text-xs font-medium"
                    style={{ color: MUTED }}
                  >
                    <FileText className="h-3.5 w-3.5" />
                    42 questions
                  </span>
                  <span
                    className="inline-flex items-center gap-1.5 rounded-full bg-slate-50 px-3 py-1.5 text-xs font-medium"
                    style={{ color: MUTED }}
                  >
                    <Clock className="h-3.5 w-3.5" />
                    25 min
                  </span>
                </div>

                <Button
                  asChild
                  className="mt-7 h-11 rounded-lg px-5 text-white shadow-sm hover:opacity-90"
                  style={{ backgroundColor: BRAND }}
                >
                  <Link href={`/test?id=${RIASEC_SURVEY_ID}`}>
                    {attempts.length > 0 ? 'Take the test again' : 'Take the test'}
                    <ArrowRight className="ml-2 h-4 w-4" />
                  </Link>
                </Button>
              </CardContent>
            </Card>

            <Card className="rounded-2xl border border-slate-200/70 bg-white shadow-sm">
              <CardContent className="p-6">
                <div className="flex items-center gap-2.5">
                  <div
                    className="flex h-9 w-9 items-center justify-center rounded-lg"
                    style={{ backgroundColor: `${BRAND}12` }}
                  >
                    <BarChart3 className="h-5 w-5" style={{ color: BRAND }} />
                  </div>
                  <h2 className="text-sm font-semibold" style={{ color: INK }}>
                    Your snapshot
                  </h2>
                </div>

                <div className="mt-6 space-y-5">
                  <div className="flex items-center justify-between gap-4">
                    <span className="text-sm" style={{ color: MUTED }}>
                      Tests completed
                    </span>
                    <span className="text-xl font-semibold" style={{ color: INK }}>
                      {attempts.length}
                    </span>
                  </div>
                  <div className="h-px bg-slate-100" />
                  <div className="flex items-center justify-between gap-4">
                    <span className="text-sm" style={{ color: MUTED }}>
                      Latest score
                    </span>
                    <span className="text-xl font-semibold" style={{ color: INK }}>
                      {latest ? latest.score : '—'}
                    </span>
                  </div>
                  <div className="h-px bg-slate-100" />
                  <div className="flex items-center justify-between gap-4">
                    <span className="text-sm" style={{ color: MUTED }}>
                      Last attempt
                    </span>
                    <span className="text-right text-sm font-medium" style={{ color: INK }}>
                      {latest ? formatDate(latest.dateAttempted) : 'Not yet'}
                    </span>
                  </div>
                </div>
              </CardContent>
            </Card>
          </div>

          <section id="previous-results" className="space-y-4">
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div>
                <h2 className="text-xl font-semibold tracking-tight" style={{ color: INK }}>
                  Previous results
                </h2>
                <p className="mt-1 text-sm" style={{ color: MUTED }}>
                  Your completed RIASEC assessments.
                </p>
              </div>
              {attempts.length > 0 && (
                <span
                  className="rounded-full px-3 py-1 text-xs font-medium"
                  style={{ backgroundColor: `${BRAND}12`, color: BRAND }}
                >
                  {attempts.length} {attempts.length === 1 ? 'attempt' : 'attempts'}
                </span>
              )}
            </div>

            {resultsError ? (
              <Card className="rounded-2xl border border-slate-200/70 bg-white shadow-sm">
                <CardContent className="flex flex-col items-center gap-3 py-12 text-center">
                  <p className="text-sm" style={{ color: MUTED }}>
                    {resultsError}
                  </p>
                  <Button
                    variant="outline"
                    size="sm"
                    className="rounded-lg"
                    onClick={() => window.location.reload()}
                  >
                    Try again
                  </Button>
                </CardContent>
              </Card>
            ) : attempts.length === 0 ? (
              <Card className="rounded-2xl border border-slate-200/70 bg-white shadow-sm">
                <CardContent className="flex flex-col items-center px-6 py-12 text-center">
                  <div
                    className="flex h-12 w-12 items-center justify-center rounded-full"
                    style={{ backgroundColor: `${BRAND}12` }}
                  >
                    <FileText className="h-5 w-5" style={{ color: BRAND }} />
                  </div>
                  <h3 className="mt-4 text-base font-semibold" style={{ color: INK }}>
                    No previous results yet
                  </h3>
                  <p className="mt-1 max-w-sm text-sm" style={{ color: MUTED }}>
                    Take the test to see your report here.
                  </p>
                </CardContent>
              </Card>
            ) : (
              <Card className="overflow-hidden rounded-2xl border border-slate-200/70 bg-white shadow-sm">
                <div className="divide-y divide-slate-100">
                  {attempts.map((attempt, index) => (
                    <div
                      key={attempt.attemptId}
                      className="flex flex-col gap-3 p-5 transition-colors hover:bg-slate-50/70 sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div className="flex items-center gap-3.5">
                        <div
                          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl"
                          style={{ backgroundColor: `${BRAND}10` }}
                        >
                          <FileText className="h-5 w-5" style={{ color: BRAND }} />
                        </div>
                        <div>
                          <div className="flex items-center gap-2">
                            <p className="text-sm font-medium" style={{ color: INK }}>
                              {formatDate(attempt.dateAttempted)}
                            </p>
                            {index === 0 && (
                              <span
                                className="rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide"
                                style={{ backgroundColor: `${BRAND}12`, color: BRAND }}
                              >
                                Latest
                              </span>
                            )}
                          </div>
                          <p className="mt-0.5 text-xs" style={{ color: MUTED }}>
                            Score {attempt.score}
                            {attempt.level ? ` · ${attempt.level}` : ''}
                          </p>
                        </div>
                      </div>
                      <Button
                        asChild
                        variant="outline"
                        size="sm"
                        className="w-fit rounded-lg border-slate-200 hover:border-[#2E58A6] hover:text-[#2E58A6]"
                      >
                        <Link href={`/results/${attempt.attemptId}`}>
                          View report
                          <ArrowRight className="ml-2 h-4 w-4" />
                        </Link>
                      </Button>
                    </div>
                  ))}
                </div>
              </Card>
            )}
          </section>
        </div>
      </main>
    </div>
  );
}
