'use client';

import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { Download, FileText, Loader2, LogOut, Mail, Plus } from 'lucide-react';
import { toast } from 'sonner';

import { CapsIcon } from '@/components/brand/CapsBrand';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { BRAND, INK, MUTED } from '@/lib/config';
import { apiGet, clearSession, firstName, getMe, getToken, logout, postJson, SessionUser } from '@/lib/auth/client';

interface Attempt {
  attemptId: string;
  surveyId: string;
  name: string;
  level: string | null;
  dateAttempted: string;
  score: number;
  summary: string;
}

export default function MyResultsPage() {
  const router = useRouter();
  const [user, setUser] = useState<SessionUser | null>(null);
  const [attempts, setAttempts] = useState<Attempt[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!getToken()) {
      router.replace('/auth/login?next=/results');
      return;
    }
    const me = await getMe();
    if (!me) {
      clearSession();
      router.replace('/auth/login?next=/results');
      return;
    }
    setUser(me);

    const { res, data } = await apiGet<{ Data: Attempt[] }>('/api/users/attempts');
    if (res.status === 401) {
      clearSession();
      router.replace('/auth/login?next=/results');
      return;
    }
    if (!res.ok) {
      toast.error((data as any)?.Msg || 'Could not load your results');
      return;
    }
    setAttempts(data.Data || []);
    setLoading(false);
  }, [router]);

  useEffect(() => {
    load();
  }, [load]);

  const downloadPdf = async (attempt: Attempt) => {
    setBusy(`pdf-${attempt.attemptId}`);
    try {
      const token = getToken();
      const res = await fetch(`/backend/api/users/attempts/${attempt.attemptId}/pdf`, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
        credentials: 'include',
      });
      if (!res.ok) throw new Error('Could not download the report');
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `${attempt.name.replace(/\s+/g, '-').toLowerCase()}-report.pdf`;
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

  const emailReport = async (attempt: Attempt) => {
    setBusy(`mail-${attempt.attemptId}`);
    try {
      const { res, data } = await postJson<any>(`/api/users/attempts/${attempt.attemptId}/email`, {});
      if (!res.ok) throw new Error(data?.Msg || 'Could not send the email');
      toast.success(data?.Msg || 'Report sent to your email');
    } catch (err: any) {
      toast.error(err?.message || 'Could not send the email');
    } finally {
      setBusy(null);
    }
  };

  const handleLogout = async () => {
    await logout();
    router.replace('/auth/login');
  };

  const formatDate = (value: string) =>
    new Date(value).toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' });

  const best = attempts.reduce((max, item) => Math.max(max, item.score), 0);
  const latest = attempts[0];

  return (
    <div className="min-h-screen bg-slate-50">
      <header className="border-b bg-white">
        <div className="mx-auto flex h-16 max-w-5xl items-center justify-between px-5">
          <Link href="/riasec" className="flex items-center gap-2">
            <CapsIcon className="h-8 w-8" priority />
            <span className="font-semibold" style={{ color: INK }}>CAPS</span>
          </Link>
          <div className="flex items-center gap-3">
            <span className="hidden text-sm sm:block" style={{ color: MUTED }}>
              {user ? firstName(user.name) : ''}
            </span>
            <Button variant="outline" size="sm" onClick={handleLogout}>
              <LogOut className="mr-2 h-4 w-4" />
              Log out
            </Button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-5xl px-5 py-10">
        <div className="mb-8 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h1 className="text-3xl font-semibold" style={{ color: INK }}>My Results</h1>
            <p className="mt-1 text-sm" style={{ color: MUTED }}>
              Every assessment you have completed, in one place.
            </p>
          </div>
          <Button asChild className="w-fit text-white" style={{ backgroundColor: BRAND }}>
            <Link href="/riasec">
              <Plus className="mr-2 h-4 w-4" />
              Take a test
            </Link>
          </Button>
        </div>

        <div className="mb-8 grid gap-4 sm:grid-cols-3">
          <Card className="border-0 shadow-sm">
            <CardContent className="p-5">
              <p className="text-sm" style={{ color: MUTED }}>Tests taken</p>
              <p className="mt-1 text-3xl font-semibold" style={{ color: INK }}>
                {loading ? '—' : attempts.length}
              </p>
            </CardContent>
          </Card>
          <Card className="border-0 shadow-sm">
            <CardContent className="p-5">
              <p className="text-sm" style={{ color: MUTED }}>Best score</p>
              <p className="mt-1 text-3xl font-semibold" style={{ color: INK }}>
                {loading ? '—' : attempts.length ? best : '—'}
              </p>
            </CardContent>
          </Card>
          <Card className="border-0 shadow-sm">
            <CardContent className="p-5">
              <p className="text-sm" style={{ color: MUTED }}>Latest score</p>
              <p className="mt-1 text-3xl font-semibold" style={{ color: INK }}>
                {loading ? '—' : latest ? latest.score : '—'}
              </p>
            </CardContent>
          </Card>
        </div>

        {loading ? (
          <div className="space-y-3">
            {[0, 1, 2].map((row) => (
              <Skeleton key={row} className="h-16 w-full rounded-lg" />
            ))}
          </div>
        ) : attempts.length === 0 ? (
          <Card className="border-0 shadow-sm">
            <CardContent className="flex flex-col items-center gap-4 py-16 text-center">
              <div className="flex h-14 w-14 items-center justify-center rounded-full" style={{ backgroundColor: `${BRAND}14` }}>
                <FileText className="h-7 w-7" style={{ color: BRAND }} />
              </div>
              <div className="space-y-1">
                <h2 className="text-lg font-semibold" style={{ color: INK }}>No results yet</h2>
                <p className="text-sm" style={{ color: MUTED }}>
                  Finish your first assessment and it will appear here.
                </p>
              </div>
              <Button asChild className="mt-2 text-white" style={{ backgroundColor: BRAND }}>
                <Link href="/riasec">Start a test</Link>
              </Button>
            </CardContent>
          </Card>
        ) : (
          <>
            <div className="hidden overflow-hidden rounded-lg border bg-white md:block">
              <table className="w-full text-left text-sm">
                <thead className="border-b bg-slate-50 text-xs uppercase tracking-wide" style={{ color: MUTED }}>
                  <tr>
                    <th className="px-5 py-3 font-medium">Test</th>
                    <th className="px-5 py-3 font-medium">Date</th>
                    <th className="px-5 py-3 font-medium">Score</th>
                    <th className="px-5 py-3 text-right font-medium">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {attempts.map((attempt) => (
                    <tr key={attempt.attemptId} className="border-b last:border-0">
                      <td className="px-5 py-4">
                        <div className="font-medium" style={{ color: INK }}>{attempt.name}</div>
                        {attempt.level && (
                          <div className="text-xs" style={{ color: MUTED }}>{attempt.level}</div>
                        )}
                      </td>
                      <td className="px-5 py-4" style={{ color: MUTED }}>{formatDate(attempt.dateAttempted)}</td>
                      <td className="px-5 py-4 font-semibold" style={{ color: INK }}>{attempt.score}</td>
                      <td className="px-5 py-4">
                        <div className="flex items-center justify-end gap-2">
                          <Button asChild size="sm" variant="outline">
                            <Link href={`/results/${attempt.attemptId}`}>View</Link>
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            disabled={busy === `pdf-${attempt.attemptId}`}
                            onClick={() => downloadPdf(attempt)}
                          >
                            {busy === `pdf-${attempt.attemptId}` ? (
                              <Loader2 className="h-4 w-4 animate-spin" />
                            ) : (
                              <Download className="h-4 w-4" />
                            )}
                            <span className="sr-only">Download PDF</span>
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            disabled={busy === `mail-${attempt.attemptId}`}
                            onClick={() => emailReport(attempt)}
                          >
                            {busy === `mail-${attempt.attemptId}` ? (
                              <Loader2 className="h-4 w-4 animate-spin" />
                            ) : (
                              <Mail className="h-4 w-4" />
                            )}
                            <span className="sr-only">Email report</span>
                          </Button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="space-y-3 md:hidden">
              {attempts.map((attempt) => (
                <Card key={attempt.attemptId} className="border-0 shadow-sm">
                  <CardContent className="space-y-3 p-5">
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <div className="font-medium" style={{ color: INK }}>{attempt.name}</div>
                        <div className="text-xs" style={{ color: MUTED }}>{formatDate(attempt.dateAttempted)}</div>
                      </div>
                      <div className="text-right">
                        <div className="text-xl font-semibold" style={{ color: INK }}>{attempt.score}</div>
                        <div className="text-xs" style={{ color: MUTED }}>score</div>
                      </div>
                    </div>
                    <div className="flex gap-2">
                      <Button asChild size="sm" className="flex-1 text-white" style={{ backgroundColor: BRAND }}>
                        <Link href={`/results/${attempt.attemptId}`}>View report</Link>
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={busy === `pdf-${attempt.attemptId}`}
                        onClick={() => downloadPdf(attempt)}
                      >
                        <Download className="h-4 w-4" />
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={busy === `mail-${attempt.attemptId}`}
                        onClick={() => emailReport(attempt)}
                      >
                        <Mail className="h-4 w-4" />
                      </Button>
                    </div>
                  </CardContent>
                </Card>
              ))}
            </div>
          </>
        )}
      </main>
    </div>
  );
}
