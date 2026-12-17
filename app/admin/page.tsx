'use client';

import { useCallback, useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { MainLayout } from '@/components/layout/main-layout';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { cn } from '@/lib/utils';
import { getToken, getMe, logout } from '@/lib/auth/client';
import {
  Users,
  FileText,
  Brain,
  Mail,
  Activity,
  Search,
  ChevronUp,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Loader2,
  Download,
  RefreshCw,
  ShieldAlert,
  Inbox,
} from 'lucide-react';

const API_BASE = '/backend/api/admin';

type TabKey = 'overview' | 'users' | 'results' | 'emails' | 'ai';

const AI_STATUS_COLORS: Record<string, string> = {
  pending: 'bg-amber-100 text-amber-700',
  completed: 'bg-emerald-100 text-emerald-700',
  failed: 'bg-red-100 text-red-700',
  not_applicable: 'bg-slate-100 text-slate-600',
};

const MAIL_STATUS_COLORS: Record<string, string> = {
  sent: 'bg-emerald-100 text-emerald-700',
  failed: 'bg-red-100 text-red-700',
  pending: 'bg-amber-100 text-amber-700',
};

function useDebouncedValue<T>(value: T, delay = 350): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const id = setTimeout(() => setDebounced(value), delay);
    return () => clearTimeout(id);
  }, [value, delay]);
  return debounced;
}

async function adminFetch<T = any>(path: string): Promise<{ res: Response; data: T }> {
  const token = getToken();
  const res = await fetch(`${API_BASE}${path}`, {
    credentials: 'include',
    headers: token ? { Authorization: `Bearer ${token}` } : undefined,
  });
  const data = (await res.json().catch(() => ({}))) as T;
  return { res, data };
}

function downloadCsv(filename: string, header: string[], rows: (string | number)[][]) {
  const escape = (value: string | number) => {
    const s = String(value ?? '');
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const csv = [header, ...rows].map((row) => row.map(escape).join(',')).join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

function fmtDate(value?: string | null) {
  if (!value) return '—';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function SortableHeader({
  label,
  active,
  dir,
  onClick,
}: {
  label: string;
  active: boolean;
  dir: 'asc' | 'desc';
  onClick: () => void;
}) {
  return (
    <button type="button" onClick={onClick} className="inline-flex items-center gap-1 font-semibold hover:text-[#2E58A6]">
      {label}
      {active ? (
        dir === 'asc' ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />
      ) : (
        <ChevronUp className="h-3.5 w-3.5 opacity-30" />
      )}
    </button>
  );
}

function Pagination({
  page,
  total,
  limit,
  onPage,
}: {
  page: number;
  total: number;
  limit: number;
  onPage: (page: number) => void;
}) {
  const pages = Math.max(1, Math.ceil(total / limit));
  return (
    <div className="flex items-center justify-between gap-2 px-1 py-2">
      <p className="text-xs text-[#6B86B4]">
        {total} record{total === 1 ? '' : 's'} · page {page} of {pages}
      </p>
      <div className="flex items-center gap-1">
        <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => onPage(page - 1)}>
          <ChevronLeft className="h-4 w-4" />
        </Button>
        <Button variant="outline" size="sm" disabled={page >= pages} onClick={() => onPage(page + 1)}>
          <ChevronRight className="h-4 w-4" />
        </Button>
      </div>
    </div>
  );
}

function EmptyState({ message }: { message: string }) {
  return (
    <div className="flex flex-col items-center justify-center gap-2 py-14 text-center">
      <Inbox className="h-8 w-8 text-[#C9D6E8]" />
      <p className="text-sm text-[#6B86B4]">{message}</p>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string | number }) {
  return (
    <div className="rounded-xl bg-[#F8FBFF] p-3">
      <p className="text-xs text-[#6B86B4]">{label}</p>
      <p className="text-sm font-semibold text-[#032B61]">{value}</p>
    </div>
  );
}

export default function AdminPage() {
  const router = useRouter();
  const searchParams = useSearchParams();

  const [authState, setAuthState] = useState<'loading' | 'ready' | 'forbidden'>('loading');
  const [tab, setTab] = useState<TabKey>(() => {
    const t = searchParams.get('tab');
    return t === 'users' || t === 'results' || t === 'emails' || t === 'ai' ? t : 'overview';
  });

  const changeTab = useCallback(
    (next: TabKey) => {
      setTab(next);
      router.replace(next === 'overview' ? '/admin' : `/admin?tab=${next}`, { scroll: false });
    },
    [router]
  );

  // Guard: only admins may enter.
  useEffect(() => {
    (async () => {
      if (authState !== 'loading') return;
      const token = getToken();
      if (!token) {
        setAuthState('forbidden');
        router.replace('/auth/login?next=/admin');
        return;
      }
      const me = await getMe();
      if (!me || !Array.isArray(me.roles) || !me.roles.includes('admin')) {
        setAuthState('forbidden');
        return;
      }
      setAuthState('ready');
    })();
  }, [authState, router]);

  return (
    <MainLayout userRole="admin">
      {authState === 'loading' && (
        <div className="flex items-center justify-center py-32">
          <Loader2 className="h-6 w-6 animate-spin text-[#2E58A6]" />
        </div>
      )}
      {authState === 'forbidden' && <ForbiddenView />}
      {authState === 'ready' && (
        <div className="space-y-6">
          <Header tab={tab} onChange={changeTab} />
          {tab === 'overview' && <OverviewTab />}
          {tab === 'users' && <UsersTab />}
          {tab === 'results' && <ResultsTab />}
          {tab === 'emails' && <EmailsTab />}
          {tab === 'ai' && <AiTab />}
        </div>
      )}
    </MainLayout>
  );
}

function ForbiddenView() {
  const router = useRouter();
  return (
    <div className="mx-auto max-w-md py-20 text-center">
      <Card className="border-0 shadow-sm">
        <CardContent className="flex flex-col items-center gap-4 p-8">
          <div className="flex h-14 w-14 items-center justify-center rounded-full bg-red-100">
            <ShieldAlert className="h-7 w-7 text-red-600" />
          </div>
          <h1 className="text-xl font-semibold text-[#032B61]">Admin access required</h1>
          <p className="text-sm text-[#6B86B4]">
            This area is restricted to administrators. Log in with an admin account to continue.
          </p>
          <Button className="bg-[#2E58A6] text-white hover:bg-[#032B61]" onClick={() => router.replace('/auth/login?next=/admin')}>
            Log in as admin
          </Button>
        </CardContent>
      </Card>
    </div>
  );
}

function Header({ tab, onChange }: { tab: TabKey; onChange: (t: TabKey) => void }) {
  const router = useRouter();
  const tabs: { key: TabKey; label: string }[] = [
    { key: 'overview', label: 'Overview' },
    { key: 'users', label: 'Users' },
    { key: 'results', label: 'Results' },
    { key: 'emails', label: 'Emails' },
    { key: 'ai', label: 'AI Usage' },
  ];
  return (
    <div className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
      <div>
        <h1 className="text-3xl font-bold text-[#032B61]">Admin</h1>
        <p className="mt-1 text-[#6B86B4]">Manage users, results, and monitor email &amp; AI usage.</p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex flex-wrap gap-1 rounded-xl bg-white p-1 shadow-sm">
          {tabs.map((t) => (
            <button
              key={t.key}
              type="button"
              onClick={() => onChange(t.key)}
              className={cn(
                'rounded-lg px-3 py-1.5 text-sm font-medium transition-colors',
                tab === t.key ? 'bg-[#2E58A6] text-white' : 'text-[#6B86B4] hover:bg-[#F2E5D8]'
              )}
            >
              {t.label}
            </button>
          ))}
        </div>
        <Button
          variant="outline"
          size="sm"
          onClick={async () => {
            await logout();
            router.replace('/auth/login');
          }}
        >
          Log out
        </Button>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Overview
// ---------------------------------------------------------------------------
function OverviewTab() {
  const [stats, setStats] = useState<any>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    const { res, data } = await adminFetch('/stats');
    setLoading(false);
    if (res.ok && data.Status) setStats(data);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const s = stats?.Stats;
  const cards = s
    ? [
        { label: 'Users', value: s.users, icon: Users, tint: 'bg-[#2E58A6]/10 text-[#2E58A6]' },
        { label: 'Responses', value: s.responses, icon: FileText, tint: 'bg-[#032B61]/10 text-[#032B61]' },
        { label: 'Results', value: s.results, icon: Activity, tint: 'bg-[#C6902A]/10 text-[#C6902A]' },
        { label: 'Emails', value: `${s.emails?.sent ?? 0}/${s.emails?.total ?? 0}`, icon: Mail, tint: 'bg-emerald-100 text-emerald-600' },
        { label: 'AI calls', value: s.ai?.calls ?? 0, icon: Brain, tint: 'bg-violet-100 text-violet-600' },
        { label: 'Prompt tokens', value: (s.ai?.promptTokens ?? 0).toLocaleString(), icon: Search, tint: 'bg-sky-100 text-sky-600' },
      ]
    : [];

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <h2 className="text-lg font-semibold text-[#032B61]">Platform snapshot</h2>
        <Button variant="outline" size="sm" onClick={load} disabled={loading}>
          {loading ? <Loader2 className="mr-2 h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="mr-2 h-3.5 w-3.5" />}
          Refresh
        </Button>
      </div>

      {loading && !stats ? (
        <div className="flex items-center justify-center py-20">
          <Loader2 className="h-6 w-6 animate-spin text-[#2E58A6]" />
        </div>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-4 md:grid-cols-3 lg:grid-cols-6">
            {cards.map((c) => {
              const Icon = c.icon;
              return (
                <Card key={c.label} className="border-0 shadow-sm">
                  <CardContent className="flex items-center gap-3 p-4">
                    <div className={cn('flex h-10 w-10 shrink-0 items-center justify-center rounded-full', c.tint)}>
                      <Icon className="h-5 w-5" />
                    </div>
                    <div className="min-w-0">
                      <p className="truncate text-xs text-[#6B86B4]">{c.label}</p>
                      <p className="text-lg font-bold text-[#032B61]">{c.value}</p>
                    </div>
                  </CardContent>
                </Card>
              );
            })}
          </div>

          {stats?.RecentUsers && (
            <Card className="border-0 shadow-sm">
              <CardHeader>
                <CardTitle className="text-[#032B61]">Recently joined</CardTitle>
              </CardHeader>
              <CardContent>
                <ul className="divide-y divide-slate-100">
                  {stats.RecentUsers.map((u: any) => (
                    <li key={u._id} className="flex items-center justify-between py-2 text-sm">
                      <div>
                        <span className="font-medium text-[#032B61]">{u.name || u.username}</span>
                        <span className="ml-2 text-[#6B86B4]">{u.email}</span>
                      </div>
                      <Badge variant="secondary" className={u.roles?.includes('admin') ? 'bg-[#C6902A]/15 text-[#8A6218]' : 'bg-slate-100 text-slate-600'}>
                        {u.roles?.[0] || 'student'}
                      </Badge>
                    </li>
                  ))}
                </ul>
              </CardContent>
            </Card>
          )}
        </>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Users
// ---------------------------------------------------------------------------
function UsersTab() {
  const [users, setUsers] = useState<any[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [limit] = useState(25);
  const [loading, setLoading] = useState(false);
  const [search, setSearch] = useState('');
  const [role, setRole] = useState('');
  const [sort, setSort] = useState('createdAt');
  const [dir, setDir] = useState<'asc' | 'desc'>('desc');
  const [detail, setDetail] = useState<any>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const debouncedSearch = useDebouncedValue(search, 400);

  const load = useCallback(async () => {
    setLoading(true);
    const q = new URLSearchParams({
      page: String(page),
      limit: String(limit),
      sort,
      dir,
      ...(debouncedSearch ? { search: debouncedSearch } : {}),
      ...(role ? { role } : {}),
    });
    const { res, data } = await adminFetch(`/users?${q.toString()}`);
    setLoading(false);
    if (res.status === 403 || res.status === 401) return;
    setUsers(data.Users || []);
    setTotal(data.total || 0);
  }, [page, limit, sort, dir, role, debouncedSearch]);

  useEffect(() => {
    load();
  }, [load]);

  const sortBy = (field: string) => {
    if (sort === field) setDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    else {
      setSort(field);
      setDir(field === 'name' ? 'asc' : 'desc');
    }
  };

  const openDetail = async (id: string) => {
    setDetailLoading(true);
    setDetail(null);
    const { res, data } = await adminFetch(`/users/${id}`);
    setDetailLoading(false);
    if (res.ok) setDetail(data);
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-[220px] flex-1">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
          <input
            value={search}
            onChange={(e) => {
              setPage(1);
              setSearch(e.target.value);
            }}
            placeholder="Search name, email or username…"
            className="w-full rounded-lg border border-slate-200 bg-white py-2 pl-9 pr-3 text-sm outline-none focus:border-[#2E58A6]"
          />
        </div>
        <select
          value={role}
          onChange={(e) => {
            setPage(1);
            setRole(e.target.value);
          }}
          className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm outline-none focus:border-[#2E58A6]"
        >
          <option value="">All roles</option>
          <option value="student">student</option>
          <option value="admin">admin</option>
        </select>
        <Button
          variant="outline"
          size="sm"
          onClick={() =>
            downloadCsv(
              'users.csv',
              ['Name', 'Email', 'Username', 'Class', 'Roles', 'Attempts', 'Results', 'Last attempt', 'Created'],
              users.map((u) => [
                u.name,
                u.email,
                u.username,
                u.class,
                (u.roles || []).join('|'),
                u.attemptsCount,
                u.resultsCount,
                fmtDate(u.lastAttemptAt),
                fmtDate(u.createdAt),
              ])
            )
          }
        >
          <Download className="mr-2 h-3.5 w-3.5" />
          Export CSV
        </Button>
        <Button variant="outline" size="sm" onClick={load}>
          <RefreshCw className="mr-2 h-3.5 w-3.5" />
          Refresh
        </Button>
      </div>

      <Card className="border-0 shadow-sm">
        <CardContent className="p-0">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] text-sm">
              <thead>
                <tr className="border-b border-slate-100 text-left text-xs text-[#6B86B4]">
                  <th className="px-4 py-3">
                    <SortableHeader label="Name" active={sort === 'name'} dir={dir} onClick={() => sortBy('name')} />
                  </th>
                  <th className="px-4 py-3">Class</th>
                  <th className="px-4 py-3">Role</th>
                  <th className="px-4 py-3 text-right">Answers</th>
                  <th className="px-4 py-3 text-right">Results</th>
                  <th className="px-4 py-3">
                    <SortableHeader label="Last active" active={sort === 'createdAt'} dir={dir} onClick={() => sortBy('createdAt')} />
                  </th>
                </tr>
              </thead>
              <tbody>
                {loading ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-12 text-center">
                      <Loader2 className="mx-auto h-5 w-5 animate-spin text-[#2E58A6]" />
                    </td>
                  </tr>
                ) : users.length === 0 ? (
                  <tr>
                    <td colSpan={6}>
                      <EmptyState message="No users match your search." />
                    </td>
                  </tr>
                ) : (
                  users.map((u) => (
                    <tr key={u.id} onClick={() => openDetail(u.id)} className="cursor-pointer border-b border-slate-50 hover:bg-[#F8FBFF]">
                      <td className="px-4 py-3">
                        <div className="font-medium text-[#032B61]">{u.name || u.username}</div>
                        <div className="text-xs text-[#6B86B4]">{u.email}</div>
                      </td>
                      <td className="px-4 py-3 text-[#6B86B4]">{u.class || '—'}</td>
                      <td className="px-4 py-3">
                        <Badge variant="secondary" className={u.roles?.includes('admin') ? 'bg-[#C6902A]/15 text-[#8A6218]' : 'bg-slate-100 text-slate-600'}>
                          {u.roles?.[0] || 'student'}
                        </Badge>
                      </td>
                      <td className="px-4 py-3 text-right">{u.attemptsCount}</td>
                      <td className="px-4 py-3 text-right">{u.resultsCount}</td>
                      <td className="px-4 py-3 text-[#6B86B4]">{fmtDate(u.lastAttemptAt || u.createdAt)}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
          <div className="border-t border-slate-100 px-4">
            <Pagination page={page} total={total} limit={limit} onPage={setPage} />
          </div>
        </CardContent>
      </Card>

      {detailLoading && (
        <Card className="border-0 shadow-sm">
          <CardContent className="py-8 text-center">
            <Loader2 className="mx-auto h-5 w-5 animate-spin text-[#2E58A6]" />
          </CardContent>
        </Card>
      )}
      {detail && <UserDetail detail={detail} onClose={() => setDetail(null)} />}
    </div>
  );
}

function UserDetail({ detail, onClose }: { detail: any; onClose: () => void }) {
  const u = detail.User;
  return (
    <Card className="border-0 shadow-sm">
      <CardHeader className="flex flex-row items-start justify-between">
        <div>
          <CardTitle className="text-[#032B61]">{u.name || u.username}</CardTitle>
          <CardDescription className="text-[#6B86B4]">
            {u.email} · {u.username}
          </CardDescription>
        </div>
        <Button variant="outline" size="sm" onClick={onClose}>
          Close
        </Button>
      </CardHeader>
      <CardContent className="space-y-6">
        <div className="grid gap-3 sm:grid-cols-3">
          <Stat label="Class" value={u.class || '—'} />
          <Stat label="Phone" value={u.phone || '—'} />
          <Stat label="Email verified" value={u.emailVerified ? 'Yes' : 'No'} />
        </div>

        <div>
          <h3 className="mb-2 text-sm font-semibold text-[#032B61]">Results ({detail.Results?.length ?? 0})</h3>
          {detail.Results?.length ? (
            <div className="space-y-2">
              {detail.Results.map((r: any) => (
                <div key={r.attemptId} className="rounded-xl border border-slate-100 p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-medium text-[#032B61]">{r.testName}</span>
                    <Badge variant="secondary" className={AI_STATUS_COLORS[r.aiStatus] || 'bg-slate-100 text-slate-600'}>
                      {r.aiStatus}
                    </Badge>
                  </div>
                  {r.hollandCode && <p className="mt-1 text-xs font-semibold text-[#2E58A6]">Holland Code: {r.hollandCode}</p>}
                  {r.overallSummary && <p className="mt-1 text-xs text-[#6B86B4]">{r.overallSummary}</p>}
                </div>
              ))}
            </div>
          ) : (
            <EmptyState message="No results yet." />
          )}
        </div>

        <div>
          <h3 className="mb-2 text-sm font-semibold text-[#032B61]">Attempts &amp; answers ({detail.Attempts?.length ?? 0})</h3>
          {detail.Attempts?.length ? (
            <div className="space-y-3">
              {detail.Attempts.map((a: any) => (
                <details key={a.attemptId} className="rounded-xl border border-slate-100">
                  <summary className="flex cursor-pointer list-none items-center justify-between gap-2 p-3">
                    <span className="font-medium text-[#032B61]">{a.testName}</span>
                    <span className="text-xs text-[#6B86B4]">
                      {a.answeredCount} answers · {fmtDate(a.completedAt)}
                    </span>
                  </summary>
                  <div className="border-t border-slate-100 p-3">
                    <ol className="space-y-2">
                      {a.answers.map((ans: any, i: number) => (
                        <li key={`${ans.questionId}-${i}`} className="text-sm">
                          <div className="text-[#032B61]">{ans.text || ans.questionId}</div>
                          <div className="text-xs text-[#6B86B4]">
                            Answer: <span className="font-medium text-[#2E58A6]">{ans.label}</span>
                            {ans.trait ? <span className="ml-2">· {ans.trait}</span> : null}
                          </div>
                        </li>
                      ))}
                    </ol>
                  </div>
                </details>
              ))}
            </div>
          ) : (
            <EmptyState message="No attempts yet." />
          )}
        </div>
      </CardContent>
    </Card>
  );
}

// ---------------------------------------------------------------------------
// Results
// ---------------------------------------------------------------------------
function ResultsTab() {
  const [rows, setRows] = useState<any[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [limit] = useState(25);
  const [loading, setLoading] = useState(false);
  const [search, setSearch] = useState('');
  const [aiStatus, setAiStatus] = useState('');
  const debouncedSearch = useDebouncedValue(search, 400);

  const load = useCallback(async () => {
    setLoading(true);
    const q = new URLSearchParams({
      page: String(page),
      limit: String(limit),
      sort: 'createdAt',
      dir: 'desc',
      ...(debouncedSearch ? { search: debouncedSearch } : {}),
      ...(aiStatus ? { aiStatus } : {}),
    });
    const { res, data } = await adminFetch(`/results?${q.toString()}`);
    setLoading(false);
    if (res.ok) {
      setRows(data.Results || []);
      setTotal(data.total || 0);
    }
  }, [page, limit, debouncedSearch, aiStatus]);

  useEffect(() => {
    load();
  }, [load]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-[220px] flex-1">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
          <input
            value={search}
            onChange={(e) => {
              setPage(1);
              setSearch(e.target.value);
            }}
            placeholder="Search by user, attempt id or summary…"
            className="w-full rounded-lg border border-slate-200 bg-white py-2 pl-9 pr-3 text-sm outline-none focus:border-[#2E58A6]"
          />
        </div>
        <select
          value={aiStatus}
          onChange={(e) => {
            setPage(1);
            setAiStatus(e.target.value);
          }}
          className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm outline-none focus:border-[#2E58A6]"
        >
          <option value="">All AI states</option>
          <option value="completed">completed</option>
          <option value="pending">pending</option>
          <option value="failed">failed</option>
          <option value="not_applicable">not_applicable</option>
        </select>
        <Button variant="outline" size="sm" onClick={load}>
          <RefreshCw className="mr-2 h-3.5 w-3.5" />
          Refresh
        </Button>
      </div>

      <Card className="border-0 shadow-sm">
        <CardContent className="p-0">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[820px] text-sm">
              <thead>
                <tr className="border-b border-slate-100 text-left text-xs text-[#6B86B4]">
                  <th className="px-4 py-3">User</th>
                  <th className="px-4 py-3">Test</th>
                  <th className="px-4 py-3">Holland</th>
                  <th className="px-4 py-3">AI</th>
                  <th className="px-4 py-3">Summary</th>
                  <th className="px-4 py-3">Date</th>
                </tr>
              </thead>
              <tbody>
                {loading ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-12 text-center">
                      <Loader2 className="mx-auto h-5 w-5 animate-spin text-[#2E58A6]" />
                    </td>
                  </tr>
                ) : rows.length === 0 ? (
                  <tr>
                    <td colSpan={6}>
                      <EmptyState message="No results match." />
                    </td>
                  </tr>
                ) : (
                  rows.map((r) => (
                    <tr key={r.attemptId} className="border-b border-slate-50">
                      <td className="px-4 py-3">
                        <div className="font-medium text-[#032B61]">{r.userName}</div>
                        <div className="text-xs text-[#6B86B4]">{r.userEmail}</div>
                      </td>
                      <td className="px-4 py-3 text-[#6B86B4]">{r.testName}</td>
                      <td className="px-4 py-3 font-semibold text-[#2E58A6]">{r.hollandCode || '—'}</td>
                      <td className="px-4 py-3">
                        <Badge variant="secondary" className={AI_STATUS_COLORS[r.aiStatus] || 'bg-slate-100 text-slate-600'}>
                          {r.aiStatus}
                        </Badge>
                      </td>
                      <td className="max-w-xs px-4 py-3 text-xs text-[#6B86B4]">{r.overallSummary || '—'}</td>
                      <td className="px-4 py-3 text-[#6B86B4]">{fmtDate(r.createdAt)}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
          <div className="border-t border-slate-100 px-4">
            <Pagination page={page} total={total} limit={limit} onPage={setPage} />
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Emails (SMTP usage)
// ---------------------------------------------------------------------------
function EmailsTab() {
  const [rows, setRows] = useState<any[]>([]);
  const [total, setTotal] = useState(0);
  const [summary, setSummary] = useState<any>(null);
  const [page, setPage] = useState(1);
  const [limit] = useState(25);
  const [loading, setLoading] = useState(false);
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const debouncedSearch = useDebouncedValue(search, 400);

  const load = useCallback(async () => {
    setLoading(true);
    const q = new URLSearchParams({
      page: String(page),
      limit: String(limit),
      sort: 'createdAt',
      dir: 'desc',
      ...(debouncedSearch ? { search: debouncedSearch } : {}),
      ...(status ? { status } : {}),
    });
    const { res, data } = await adminFetch(`/emails?${q.toString()}`);
    setLoading(false);
    if (res.ok) {
      setRows(data.Emails || []);
      setTotal(data.total || 0);
      setSummary(data.Summary || null);
    }
  }, [page, limit, debouncedSearch, status]);

  useEffect(() => {
    load();
  }, [load]);

  return (
    <div className="space-y-4">
      {summary && (
        <div className="flex flex-wrap gap-2 text-xs">
          <Badge variant="secondary" className="bg-emerald-100 text-emerald-700">sent {summary.sent ?? 0}</Badge>
          <Badge variant="secondary" className="bg-red-100 text-red-700">failed {summary.failed ?? 0}</Badge>
          <Badge variant="secondary" className="bg-amber-100 text-amber-700">pending {summary.pending ?? 0}</Badge>
        </div>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-[220px] flex-1">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
          <input
            value={search}
            onChange={(e) => {
              setPage(1);
              setSearch(e.target.value);
            }}
            placeholder="Search recipient, kind or subject…"
            className="w-full rounded-lg border border-slate-200 bg-white py-2 pl-9 pr-3 text-sm outline-none focus:border-[#2E58A6]"
          />
        </div>
        <select
          value={status}
          onChange={(e) => {
            setPage(1);
            setStatus(e.target.value);
          }}
          className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm outline-none focus:border-[#2E58A6]"
        >
          <option value="">All statuses</option>
          <option value="sent">sent</option>
          <option value="failed">failed</option>
          <option value="pending">pending</option>
        </select>
        <Button variant="outline" size="sm" onClick={load}>
          <RefreshCw className="mr-2 h-3.5 w-3.5" />
          Refresh
        </Button>
      </div>

      <Card className="border-0 shadow-sm">
        <CardContent className="p-0">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] text-sm">
              <thead>
                <tr className="border-b border-slate-100 text-left text-xs text-[#6B86B4]">
                  <th className="px-4 py-3">To</th>
                  <th className="px-4 py-3">Kind</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Provider</th>
                  <th className="px-4 py-3">Error</th>
                  <th className="px-4 py-3">Sent at</th>
                </tr>
              </thead>
              <tbody>
                {loading ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-12 text-center">
                      <Loader2 className="mx-auto h-5 w-5 animate-spin text-[#2E58A6]" />
                    </td>
                  </tr>
                ) : rows.length === 0 ? (
                  <tr>
                    <td colSpan={6}>
                      <EmptyState message="No emails match." />
                    </td>
                  </tr>
                ) : (
                  rows.map((e) => (
                    <tr key={e._id} className="border-b border-slate-50">
                      <td className="px-4 py-3 text-[#032B61]">{e.to}</td>
                      <td className="px-4 py-3 text-xs text-[#6B86B4]">{e.kind}</td>
                      <td className="px-4 py-3">
                        <Badge variant="secondary" className={MAIL_STATUS_COLORS[e.status] || 'bg-slate-100 text-slate-600'}>
                          {e.status}
                        </Badge>
                      </td>
                      <td className="px-4 py-3 text-[#6B86B4]">{e.provider || '—'}</td>
                      <td className="max-w-xs px-4 py-3 text-xs text-red-500">{e.error || '—'}</td>
                      <td className="px-4 py-3 text-[#6B86B4]">{e.sentAt ? fmtDate(e.sentAt) : '—'}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
          <div className="border-t border-slate-100 px-4">
            <Pagination page={page} total={total} limit={limit} onPage={setPage} />
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

// ---------------------------------------------------------------------------
// AI usage
// ---------------------------------------------------------------------------
function AiTab() {
  const [rows, setRows] = useState<any[]>([]);
  const [total, setTotal] = useState(0);
  const [summary, setSummary] = useState<any>(null);
  const [page, setPage] = useState(1);
  const [limit] = useState(25);
  const [loading, setLoading] = useState(false);
  const [search, setSearch] = useState('');
  const [ok, setOk] = useState('');
  const debouncedSearch = useDebouncedValue(search, 400);

  const load = useCallback(async () => {
    setLoading(true);
    const q = new URLSearchParams({
      page: String(page),
      limit: String(limit),
      sort: 'createdAt',
      dir: 'desc',
      ...(debouncedSearch ? { search: debouncedSearch } : {}),
      ...(ok ? { ok } : {}),
    });
    const { res, data } = await adminFetch(`/ai?${q.toString()}`);
    setLoading(false);
    if (res.ok) {
      setRows(data.Usage || []);
      setTotal(data.total || 0);
      setSummary(data.Summary || null);
    }
  }, [page, limit, debouncedSearch, ok]);

  useEffect(() => {
    load();
  }, [load]);

  return (
    <div className="space-y-4">
      {summary && (
        <div className="grid grid-cols-2 gap-3 md:grid-cols-6">
          <Stat label="Calls" value={summary.calls ?? 0} />
          <Stat label="Succeeded" value={summary.ok ?? 0} />
          <Stat label="Failed" value={summary.failed ?? 0} />
          <Stat label="Prompt tokens" value={(summary.promptTokens ?? 0).toLocaleString()} />
          <Stat label="Completion tokens" value={(summary.completionTokens ?? 0).toLocaleString()} />
          <Stat label="Avg duration" value={`${summary.avgDurationMs ?? 0}ms`} />
        </div>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-[220px] flex-1">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
          <input
            value={search}
            onChange={(e) => {
              setPage(1);
              setSearch(e.target.value);
            }}
            placeholder="Search attempt, model or error…"
            className="w-full rounded-lg border border-slate-200 bg-white py-2 pl-9 pr-3 text-sm outline-none focus:border-[#2E58A6]"
          />
        </div>
        <select
          value={ok}
          onChange={(e) => {
            setPage(1);
            setOk(e.target.value);
          }}
          className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm outline-none focus:border-[#2E58A6]"
        >
          <option value="">All calls</option>
          <option value="true">succeeded</option>
          <option value="false">failed</option>
        </select>
        <Button variant="outline" size="sm" onClick={load}>
          <RefreshCw className="mr-2 h-3.5 w-3.5" />
          Refresh
        </Button>
      </div>

      <Card className="border-0 shadow-sm">
        <CardContent className="p-0">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[880px] text-sm">
              <thead>
                <tr className="border-b border-slate-100 text-left text-xs text-[#6B86B4]">
                  <th className="px-4 py-3">Attempt</th>
                  <th className="px-4 py-3">Model</th>
                  <th className="px-4 py-3 text-right">Prompt</th>
                  <th className="px-4 py-3 text-right">Cached</th>
                  <th className="px-4 py-3 text-right">Completion</th>
                  <th className="px-4 py-3 text-right">Cache hit</th>
                  <th className="px-4 py-3 text-right">Duration</th>
                  <th className="px-4 py-3">Result</th>
                  <th className="px-4 py-3">At</th>
                </tr>
              </thead>
              <tbody>
                {loading ? (
                  <tr>
                    <td colSpan={9} className="px-4 py-12 text-center">
                      <Loader2 className="mx-auto h-5 w-5 animate-spin text-[#2E58A6]" />
                    </td>
                  </tr>
                ) : rows.length === 0 ? (
                  <tr>
                    <td colSpan={9}>
                      <EmptyState message="No AI calls recorded yet. Reports using AI will show up here." />
                    </td>
                  </tr>
                ) : (
                  rows.map((a) => (
                    <tr key={a._id} className="border-b border-slate-50">
                      <td className="px-4 py-3 text-[#6B86B4]">{a.attemptId || '—'}</td>
                      <td className="px-4 py-3">{a.model}</td>
                      <td className="px-4 py-3 text-right">{a.promptTokens}</td>
                      <td className="px-4 py-3 text-right">{a.cachedTokens}</td>
                      <td className="px-4 py-3 text-right">{a.completionTokens}</td>
                      <td className="px-4 py-3 text-right">{a.cacheHitRatePct}%</td>
                      <td className="px-4 py-3 text-right">{a.durationMs}ms</td>
                      <td className="px-4 py-3">
                        {a.ok ? (
                          <Badge variant="secondary" className="bg-emerald-100 text-emerald-700">ok</Badge>
                        ) : (
                          <Badge variant="secondary" className="bg-red-100 text-red-700" title={a.error}>
                            failed{a.status ? ` · ${a.status}` : ''}
                          </Badge>
                        )}
                      </td>
                      <td className="px-4 py-3 text-[#6B86B4]">{fmtDate(a.createdAt)}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
          <div className="border-t border-slate-100 px-4">
            <Pagination page={page} total={total} limit={limit} onPage={setPage} />
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
