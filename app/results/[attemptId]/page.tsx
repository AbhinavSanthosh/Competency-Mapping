'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { ArrowLeft, Brain, Download, Loader2, Mail } from 'lucide-react';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { BRAND, INK, MUTED } from '@/lib/config';
import { apiGet, clearSession, getToken, postJson } from '@/lib/auth/client';

interface Trait {
  trait: string;
  description: string;
  score: number;
  percent: number;
}

interface Report {
  attemptId: string;
  testName: string;
  testLevel: string | null;
  date: string;
  overallSummary: string;
  score: number;
  percent: number;
  traits: Trait[];
  strengths: string[];
  weaknesses: string[];
}

function ScoreRing({ percent, score }: { percent: number; score: number }) {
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
        <span className="text-xs" style={{ color: MUTED }}>score {score}</span>
      </div>
    </div>
  );
}

export default function ReportPage({ params }: { params: { attemptId: string } }) {
  const router = useRouter();
  const [report, setReport] = useState<Report | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);

  useEffect(() => {
    async function load() {
      if (!getToken()) {
        router.replace(`/auth/login?next=/results/${params.attemptId}`);
        return;
      }
      const { res, data } = await apiGet<{ Report: Report }>(`/api/users/attempts/${params.attemptId}`);
      if (res.status === 401) {
        clearSession();
        router.replace('/auth/login');
        return;
      }
      if (!res.ok || !data.Report) {
        toast.error((data as any)?.Msg || 'Report not found');
        setLoading(false);
        return;
      }
      setReport(data.Report);
      setLoading(false);
    }
    load();
  }, [params.attemptId, router]);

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
          <Link href="/dashboard" className="flex items-center gap-2">
            <Brain className="h-6 w-6" style={{ color: BRAND }} />
            <span className="font-semibold" style={{ color: INK }}>MindLMS</span>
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
                This report may have been removed or does not belong to your account.
              </p>
              <Button asChild className="mt-6 text-white" style={{ backgroundColor: BRAND }}>
                <Link href="/results">Back to My Results</Link>
              </Button>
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
                {report.testLevel && (
                  <p className="mt-1 text-sm" style={{ color: MUTED }}>{report.testLevel}</p>
                )}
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
                <ScoreRing percent={report.percent} score={report.score} />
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
                      <span style={{ color: MUTED }}>{trait.percent}%</span>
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

            <p className="text-center text-xs" style={{ color: MUTED }}>
              This report is for guidance only and is not a clinical diagnosis.
            </p>
          </div>
        )}
      </main>
    </div>
  );
}
