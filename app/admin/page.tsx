'use client';

import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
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
  X,
  Eye,
  Sparkles,
} from 'lucide-react';

const API_BASE = '/backend/api/admin';

type TabKey = 'overview' | 'users' | 'results' | 'emails' | 'ai';

const BRAND = '#2E58A6';
const INK = '#032B61';
const MUTED = '#6B86B4';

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

function SortableHeader({ label, active, dir, onClick }: { label: string; active: boolean; dir: 'asc' | 'desc'; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className="inline-flex items-center gap-1 font-semibold uppercase tracking-wide hover:text-[#2E58A6]">
      {label}
      {active ? (
        dir === 'asc' ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />
      ) : (
        <ChevronUp className="h-3.5 w-3.5 opacity-30" />
      )}
    </button>
  );
}

function Pagination({ page, total, limit, onPage }: { page: number; total: number; limit: number; onPage: (page: number) => void }) {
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

function Stat({ label, value, icon: Icon, tint }: { label: string; value: string | number; icon?: any; tint?: string }) {
  return (
    <Card className="overflow-hidden rounded-2xl border-0 shadow-sm">
      <CardContent className="flex items-center gap-3 p-4">
        {Icon && (
          <div className={cn('flex h-11 w-11 shrink-0 items-center justify-center rounded-xl', tint || 'bg-[#2E58A6]/10 text-[#2E58A6]')}>
            <Icon className="h-5 w-5" />
          </div>
        )}
        <div className="min-w-0">
          <p className="truncate text-xs font-medium text-[#6B86B4]">{label}</p>
          <p className="text-xl font-bold text-[#032B61]">{value}</p>
        </div>
      </CardContent>
    </Card>
  );
}

function tabFromHash(): TabKey {
  if (typeof window === 'undefined') return 'overview';
  const h = window.location.hash.replace('#', '');
  return h === 'users' || h === 'results' || h === 'emails' || h === 'ai' ? (h as TabKey) : 'overview';
}

export default function AdminPage() {
  const router = useRouter();

  const [authState, setAuthState] = useState<'loading' | 'ready' | 'forbidden'>('loading');
  const [tab, setTab] = useState<TabKey>('overview');

  // Keep the active tab in sync with the URL hash so sidebar links (e.g.
  // /admin#users) switch tabs on navigation.
  useEffect(() => {
    setTab(tabFromHash());
    const onHash = () => setTab(tabFromHash());
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  const changeTab = useCallback((next: TabKey) => {
    setTab(next);
    if (next === 'overview') {
      if (window.location.hash) {
        history.replaceState(null, '', window.location.pathname + window.location.search);
        window.dispatchEvent(new Event('hashchange'));
      }
    } else if (window.location.hash !== `#${next}`) {
      window.location.hash = next;
    }
  }, []);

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
      <Card className="rounded-2xl border-0 shadow-sm">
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
        <p className="text-xs font-semibold uppercase tracking-[0.16em]" style={{ color: BRAND }}>
          Administrator
        </p>
        <h1 className="text-3xl font-bold" style={{ color: INK }}>
          Admin Console
        </h1>
        <p className="mt-1" style={{ color: MUTED }}>
          Manage users and results, and monitor email &amp; AI usage.
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex flex-wrap gap-1 rounded-xl bg-white p-1 shadow-sm ring-1 ring-black/5">
          {tabs.map((t) => (
            <button
              key={t.key}
              type="button"
              onClick={() => onChange(t.key)}
              className={cn(
                'rounded-lg px-3 py-1.5 text-sm font-medium transition-colors',
                tab === t.key
                  ? 'bg-gradient-to-r from-[#2E58A6] to-[#032B61] text-white shadow-sm'
                  : 'text-[#6B86B4] hover:bg-[#F2E5D8]'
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

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <h2 className="text-lg font-semibold" style={{ color: INK }}>
          Platform snapshot
        </h2>
        <Button variant="outline" size="sm" onClick={load} disabled={loading}>
          {loading ? <Loader2 className="mr-2 h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="mr-2 h-3.5 w-3.5" />}
          Refresh
        </Button>
      </div>

      {loading && !stats ? (
        <div className="flex items-center justify-center py-20">
          <Loader2 className="h-6 w-6 animate-spin text-[#2E58A6]" />
        </div>
      ) : s ? (
        <>
          <div className="grid grid-cols-2 gap-4 md:grid-cols-3 lg:grid-cols-6">
            <Stat label="Users" value={s.users} icon={Users} tint="bg-[#2E58A6]/10 text-[#2E58A6]" />
            <Stat label="Responses" value={s.responses} icon={FileText} tint="bg-[#032B61]/10 text-[#032B61]" />
            <Stat label="Results" value={s.results} icon={Activity} tint="bg-[#C6902A]/10 text-[#C6902A]" />
            <Stat label="Emails sent" value={`${s.emails?.sent ?? 0}/${s.emails?.total ?? 0}`} icon={Mail} tint="bg-emerald-100 text-emerald-600" />
            <Stat label="AI calls" value={s.ai?.calls ?? 0} icon={Brain} tint="bg-violet-100 text-violet-600" />
            <Stat label="Prompt tokens" value={(s.ai?.promptTokens ?? 0).toLocaleString()} icon={Search} tint="bg-sky-100 text-sky-600" />
          </div>

          {stats?.RecentUsers && (
            <Card className="rounded-2xl border-0 shadow-sm">
              <CardHeader>
                <CardTitle style={{ color: INK }}>Recently joined</CardTitle>
                <CardDescription style={{ color: MUTED }}>Latest accounts on the platform.</CardDescription>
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
      ) : (
        <EmptyState message="No stats available." />
      )}
    </div>
  );
}

function FilterInput({ value, onChange, placeholder }: { value: string; onChange: (v: string) => void; placeholder: string }) {
  return (
    <div className="relative min-w-[220px] flex-1">
      <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
      <input
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className="w-full rounded-xl border border-slate-200 bg-white py-2 pl-9 pr-3 text-sm text-[#032B61] shadow-sm outline-none transition focus:border-[#2E58A6] focus:ring-2 focus:ring-[#2E58A6]/15"
      />
    </div>
  );
}

function FilterSelect({ value, onChange, children }: { value: string; onChange: (v: string) => void; children: React.ReactNode }) {
  return (
    <select
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-[#032B61] shadow-sm outline-none transition focus:border-[#2E58A6] focus:ring-2 focus:ring-[#2E58A6]/15"
    >
      {children}
    </select>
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
        <FilterInput value={search} onChange={(v) => { setPage(1); setSearch(v); }} placeholder="Search name, email or username…" />
        <FilterSelect value={role} onChange={(v) => { setPage(1); setRole(v); }}>
          <option value="">All roles</option>
          <option value="student">student</option>
          <option value="admin">admin</option>
        </FilterSelect>
        <Button
          variant="outline"
          size="sm"
          onClick={() =>
            downloadCsv(
              'users.csv',
              ['Name', 'Email', 'Username', 'Class', 'Roles', 'Attempts', 'Results', 'Last attempt', 'Created'],
              users.map((u) => [u.name, u.email, u.username, u.class, (u.roles || []).join('|'), u.attemptsCount, u.resultsCount, fmtDate(u.lastAttemptAt), fmtDate(u.createdAt)])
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

      <Card className="rounded-2xl border-0 shadow-sm">
        <CardContent className="p-0">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] text-sm">
              <thead>
                <tr className="border-b border-slate-100 bg-[#F8FBFF] text-left text-[11px] uppercase tracking-wide text-[#6B86B4]">
                  <th className="px-4 py-3 font-semibold">
                    <SortableHeader label="Name" active={sort === 'name'} dir={dir} onClick={() => sortBy('name')} />
                  </th>
                  <th className="px-4 py-3 font-semibold">Class</th>
                  <th className="px-4 py-3 font-semibold">Role</th>
                  <th className="px-4 py-3 text-right font-semibold">Answers</th>
                  <th className="px-4 py-3 text-right font-semibold">Results</th>
                  <th className="px-4 py-3 font-semibold">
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
                    <tr key={u.id} onClick={() => openDetail(u.id)} className="cursor-pointer border-b border-slate-50 transition-colors hover:bg-[#F8FBFF]">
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
        <Card className="rounded-2xl border-0 shadow-sm">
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
    <Card className="rounded-2xl border-0 shadow-sm">
      <CardHeader className="flex flex-row items-start justify-between">
        <div>
          <CardTitle style={{ color: INK }}>{u.name || u.username}</CardTitle>
          <CardDescription style={{ color: MUTED }}>
            {u.email} · {u.username}
          </CardDescription>
        </div>
        <Button variant="outline" size="sm" onClick={onClose}>
          <X className="mr-1.5 h-3.5 w-3.5" />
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
                <div key={r.attemptId} className="rounded-xl border border-slate-100 bg-[#F8FBFF] p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-medium text-[#032B61]">{r.testName}</span>
                    <Badge variant="secondary" className={AI_STATUS_COLORS[r.aiStatus] || 'bg-slate-100 text-slate-600'}>{r.aiStatus}</Badge>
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
                <details key={a.attemptId} className="rounded-xl border border-slate-100 bg-white">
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
  const [viewing, setViewing] = useState<any>(null);
  const [viewingLoading, setViewingLoading] = useState(false);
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

  const openResult = async (attemptId: string) => {
    setViewingLoading(true);
    setViewing(null);
    const { res, data } = await adminFetch(`/results/${attemptId}`);
    setViewingLoading(false);
    if (res.ok) setViewing(data.Result);
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <FilterInput value={search} onChange={(v) => { setPage(1); setSearch(v); }} placeholder="Search by user, attempt id or summary…" />
        <FilterSelect value={aiStatus} onChange={(v) => { setPage(1); setAiStatus(v); }}>
          <option value="">All AI states</option>
          <option value="completed">completed</option>
          <option value="pending">pending</option>
          <option value="failed">failed</option>
          <option value="not_applicable">not_applicable</option>
        </FilterSelect>
        <Button variant="outline" size="sm" onClick={load}>
          <RefreshCw className="mr-2 h-3.5 w-3.5" />
          Refresh
        </Button>
      </div>

      <Card className="rounded-2xl border-0 shadow-sm">
        <CardContent className="p-0">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[860px] text-sm">
              <thead>
                <tr className="border-b border-slate-100 bg-[#F8FBFF] text-left text-[11px] uppercase tracking-wide text-[#6B86B4]">
                  <th className="px-4 py-3 font-semibold">User</th>
                  <th className="px-4 py-3 font-semibold">Test</th>
                  <th className="px-4 py-3 font-semibold">Holland</th>
                  <th className="px-4 py-3 font-semibold">AI</th>
                  <th className="px-4 py-3 font-semibold">Summary</th>
                  <th className="px-4 py-3 font-semibold">Date</th>
                  <th className="px-4 py-3 font-semibold" />
                </tr>
              </thead>
              <tbody>
                {loading ? (
                  <tr>
                    <td colSpan={7} className="px-4 py-12 text-center">
                      <Loader2 className="mx-auto h-5 w-5 animate-spin text-[#2E58A6]" />
                    </td>
                  </tr>
                ) : rows.length === 0 ? (
                  <tr>
                    <td colSpan={7}>
                      <EmptyState message="No results match." />
                    </td>
                  </tr>
                ) : (
                  rows.map((r) => (
                    <tr key={r.attemptId} className="border-b border-slate-50 transition-colors hover:bg-[#F8FBFF]">
                      <td className="px-4 py-3">
                        <div className="font-medium text-[#032B61]">{r.userName}</div>
                        <div className="text-xs text-[#6B86B4]">{r.userEmail}</div>
                      </td>
                      <td className="px-4 py-3 text-[#6B86B4]">{r.testName}</td>
                      <td className="px-4 py-3 font-semibold text-[#2E58A6]">{r.hollandCode || '—'}</td>
                      <td className="px-4 py-3">
                        <Badge variant="secondary" className={AI_STATUS_COLORS[r.aiStatus] || 'bg-slate-100 text-slate-600'}>{r.aiStatus}</Badge>
                      </td>
                      <td className="max-w-xs px-4 py-3 text-xs text-[#6B86B4]">{r.overallSummary || '—'}</td>
                      <td className="px-4 py-3 text-[#6B86B4]">{fmtDate(r.createdAt)}</td>
                      <td className="px-4 py-3 text-right">
                        <Button variant="outline" size="sm" onClick={() => openResult(r.attemptId)}>
                          <Eye className="mr-1.5 h-3.5 w-3.5" />
                          View
                        </Button>
                      </td>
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

      {viewingLoading && (
        <Card className="rounded-2xl border-0 shadow-sm">
          <CardContent className="py-8 text-center">
            <Loader2 className="mx-auto h-5 w-5 animate-spin text-[#2E58A6]" />
          </CardContent>
        </Card>
      )}
      {viewing && <ResultModal result={viewing} onClose={() => setViewing(null)} />}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Result detail modal
// ---------------------------------------------------------------------------
function ResultModal({ result, onClose }: { result: any; onClose: () => void }) {
  const ai = result.aiAnalysis;
  const percentages = result.advanced?.percentages;
  const percentEntries = percentages && !Array.isArray(percentages) ? Object.entries(percentages) : [];
  const finalEntries = result.finalScores && typeof result.finalScores === 'object' ? Object.entries(result.finalScores) : [];

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-[#032B61]/30 p-4 backdrop-blur-sm sm:p-8" onClick={onClose}>
      <div
        className="my-4 w-full max-w-4xl rounded-2xl bg-white shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="sticky top-0 z-10 flex items-start justify-between gap-4 rounded-t-2xl border-b bg-white/95 px-6 py-4 backdrop-blur">
          <div className="min-w-0">
            <p className="text-xs font-semibold uppercase tracking-[0.16em]" style={{ color: BRAND }}>
              Result detail
            </p>
            <h2 className="truncate text-xl font-semibold" style={{ color: INK }}>
              {result.test?.name || 'Result'}
            </h2>
            <p className="text-sm" style={{ color: MUTED }}>
              {result.user?.name || result.user?.email} · {result.user?.email}
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <Badge variant="secondary" className={AI_STATUS_COLORS[result.aiStatus] || 'bg-slate-100 text-slate-600'}>
              {result.aiStatus}
            </Badge>
            <Button variant="outline" size="icon" onClick={onClose} aria-label="Close">
              <X className="h-4 w-4" />
            </Button>
          </div>
        </div>

        <div className="space-y-6 px-6 py-6">
          <div className="flex flex-wrap items-center gap-3">
            {result.hollandCode && (
              <span className="rounded-xl px-4 py-2 font-semibold" style={{ backgroundColor: '#EEF4FF', color: BRAND }}>
                {result.hollandCode}
              </span>
            )}
            <span className="text-xs" style={{ color: MUTED }}>
              {fmtDate(result.createdAt)}
            </span>
          </div>

          {result.overallSummary && (
            <p className="rounded-xl border border-slate-100 bg-[#F8FBFF] p-4 text-sm leading-relaxed" style={{ color: INK }}>
              {result.overallSummary}
            </p>
          )}

          {finalEntries.length > 0 && (
            <div>
              <h3 className="mb-3 text-sm font-semibold" style={{ color: INK }}>
                Trait scores
              </h3>
              <div className="grid gap-2 sm:grid-cols-2">
                {finalEntries.map(([trait, value]: [string, any]) => {
                  const pct = percentEntries.find(([t]) => t === trait)?.[1];
                  const percent = typeof pct === 'number' ? pct : Math.min(100, Math.round((Number(value) || 0) * 100 / 7));
                  return (
                    <div key={trait} className="space-y-1 rounded-xl border border-slate-100 p-3">
                      <div className="flex items-center justify-between text-sm">
                        <span className="font-medium" style={{ color: INK }}>{trait}</span>
                        <span className="font-semibold tabular-nums" style={{ color: INK }}>
                          {typeof pct === 'number' ? `${Math.round(pct)}%` : String(value)}
                        </span>
                      </div>
                      <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100">
                        <div className="h-full rounded-full" style={{ width: `${Math.max(0, Math.min(100, percent))}%`, background: 'linear-gradient(90deg, #032B61 0%, #2E58A6 100%)' }} />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {result.traitBreakdown?.length > 0 && (
            <div>
              <h3 className="mb-3 text-sm font-semibold" style={{ color: INK }}>
                Breakdown
              </h3>
              <div className="overflow-hidden rounded-xl border border-slate-100">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="bg-[#F8FBFF] text-left text-[11px] uppercase tracking-wide text-[#6B86B4]">
                      <th className="px-4 py-2 font-semibold">Trait</th>
                      <th className="px-4 py-2 font-semibold">Score</th>
                      <th className="px-4 py-2 font-semibold">Description</th>
                    </tr>
                  </thead>
                  <tbody>
                    {result.traitBreakdown.map((t: any) => (
                      <tr key={t.trait} className="border-t border-slate-50">
                        <td className="px-4 py-2 font-medium text-[#032B61]">{t.trait}</td>
                        <td className="px-4 py-2 text-[#6B86B4]">{t.score}</td>
                        <td className="px-4 py-2 text-[#6B86B4]">{t.description}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {ai ? (
            <div className="space-y-5">
              <div className="flex items-center gap-2">
                <Sparkles className="h-4 w-4 text-[#C6902A]" />
                <h3 className="text-sm font-semibold" style={{ color: INK }}>
                  AI career insight
                </h3>
              </div>

              {ai.archetypeTitle && <p className="text-2xl font-semibold" style={{ color: INK }}>{ai.archetypeTitle}</p>}
              {ai.executiveSummary && <p className="text-sm leading-relaxed" style={{ color: MUTED }}>{ai.executiveSummary}</p>}
              {ai.profileShapeNote && (
                <p className="rounded-xl p-4 text-sm leading-relaxed" style={{ backgroundColor: '#F7F9FC', color: INK }}>
                  {ai.profileShapeNote}
                </p>
              )}

              {ai.topTraitInsights?.length > 0 && (
                <div>
                  <h4 className="mb-2 text-sm font-semibold" style={{ color: INK }}>Top traits</h4>
                  <div className="grid gap-3 sm:grid-cols-3">
                    {ai.topTraitInsights.map((t: any) => (
                      <div key={t.trait} className="rounded-xl border border-slate-100 p-3">
                        <div className="flex items-center justify-between">
                          <span className="font-semibold" style={{ color: INK }}>{t.trait}</span>
                          <span className="text-xs font-semibold text-[#2E58A6]">{t.percent}%</span>
                        </div>
                        <p className="mt-1 text-xs leading-relaxed" style={{ color: MUTED }}>{t.strengthNarrative}</p>
                        <p className="mt-1 text-xs leading-relaxed italic" style={{ color: MUTED }}>{t.idealWorkEnvironment}</p>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {ai.growthAndBlindSpots?.length > 0 && (
                <div>
                  <h4 className="mb-2 text-sm font-semibold" style={{ color: INK }}>Watch-outs &amp; tips</h4>
                  <div className="space-y-2">
                    {ai.growthAndBlindSpots.map((g: any) => (
                      <div key={`${g.trait}-${g.blindSpot}`} className="rounded-xl border border-slate-100 p-3">
                        <p className="text-sm font-semibold" style={{ color: INK }}>{g.trait}</p>
                        <p className="mt-0.5 text-xs leading-relaxed" style={{ color: MUTED }}>{g.blindSpot}</p>
                        <p className="mt-0.5 text-xs leading-relaxed" style={{ color: MUTED }}>
                          <span className="font-medium text-[#2E58A6]">Try this:</span> {g.actionableAdvice}
                        </p>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {ai.careerMatches?.length > 0 && (
                <div>
                  <h4 className="mb-2 text-sm font-semibold" style={{ color: INK }}>Career matches</h4>
                  <div className="grid gap-3 sm:grid-cols-2">
                    {ai.careerMatches.map((c: any) => (
                      <div key={`${c.role}-${c.industry}`} className="rounded-xl border border-slate-100 p-3">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold" style={{ color: INK }}>{c.role}</span>
                          <span className="text-xs font-semibold text-[#2E58A6]">{c.hollandAlignment}</span>
                        </div>
                        <p className="text-xs" style={{ color: MUTED }}>{c.industry}</p>
                        <p className="mt-1 text-xs leading-relaxed" style={{ color: MUTED }}>{c.whyItFits}</p>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {ai.nextSteps?.length > 0 && (
                <div>
                  <h4 className="mb-2 text-sm font-semibold" style={{ color: INK }}>Next steps</h4>
                  <ul className="space-y-2">
                    {ai.nextSteps.map((s: string, i: number) => (
                      <li key={i} className="flex items-start gap-2 text-sm" style={{ color: MUTED }}>
                        <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#EEF4FF] text-[11px] font-bold text-[#2E58A6]">{i + 1}</span>
                        {s}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          ) : (
            <EmptyState message="No AI analysis for this result." />
          )}
        </div>
      </div>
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
        <FilterInput value={search} onChange={(v) => { setPage(1); setSearch(v); }} placeholder="Search recipient, kind or subject…" />
        <FilterSelect value={status} onChange={(v) => { setPage(1); setStatus(v); }}>
          <option value="">All statuses</option>
          <option value="sent">sent</option>
          <option value="failed">failed</option>
          <option value="pending">pending</option>
        </FilterSelect>
        <Button variant="outline" size="sm" onClick={load}>
          <RefreshCw className="mr-2 h-3.5 w-3.5" />
          Refresh
        </Button>
      </div>

      <Card className="rounded-2xl border-0 shadow-sm">
        <CardContent className="p-0">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] text-sm">
              <thead>
                <tr className="border-b border-slate-100 bg-[#F8FBFF] text-left text-[11px] uppercase tracking-wide text-[#6B86B4]">
                  <th className="px-4 py-3 font-semibold">To</th>
                  <th className="px-4 py-3 font-semibold">Kind</th>
                  <th className="px-4 py-3 font-semibold">Status</th>
                  <th className="px-4 py-3 font-semibold">Provider</th>
                  <th className="px-4 py-3 font-semibold">Error</th>
                  <th className="px-4 py-3 font-semibold">Sent at</th>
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
                    <tr key={e._id} className="border-b border-slate-50 transition-colors hover:bg-[#F8FBFF]">
                      <td className="px-4 py-3 text-[#032B61]">{e.to}</td>
                      <td className="px-4 py-3 text-xs text-[#6B86B4]">{e.kind}</td>
                      <td className="px-4 py-3">
                        <Badge variant="secondary" className={MAIL_STATUS_COLORS[e.status] || 'bg-slate-100 text-slate-600'}>{e.status}</Badge>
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
          <Stat label="Calls" value={summary.calls ?? 0} icon={Brain} tint="bg-violet-100 text-violet-600" />
          <Stat label="Succeeded" value={summary.ok ?? 0} icon={Activity} tint="bg-emerald-100 text-emerald-600" />
          <Stat label="Failed" value={summary.failed ?? 0} icon={ShieldAlert} tint="bg-red-100 text-red-600" />
          <Stat label="Prompt tokens" value={(summary.promptTokens ?? 0).toLocaleString()} />
          <Stat label="Completion tokens" value={(summary.completionTokens ?? 0).toLocaleString()} />
          <Stat label="Avg duration" value={`${summary.avgDurationMs ?? 0}ms`} />
        </div>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <FilterInput value={search} onChange={(v) => { setPage(1); setSearch(v); }} placeholder="Search attempt, model or error…" />
        <FilterSelect value={ok} onChange={(v) => { setPage(1); setOk(v); }}>
          <option value="">All calls</option>
          <option value="true">succeeded</option>
          <option value="false">failed</option>
        </FilterSelect>
        <Button variant="outline" size="sm" onClick={load}>
          <RefreshCw className="mr-2 h-3.5 w-3.5" />
          Refresh
        </Button>
      </div>

      <Card className="rounded-2xl border-0 shadow-sm">
        <CardContent className="p-0">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[880px] text-sm">
              <thead>
                <tr className="border-b border-slate-100 bg-[#F8FBFF] text-left text-[11px] uppercase tracking-wide text-[#6B86B4]">
                  <th className="px-4 py-3 font-semibold">Attempt</th>
                  <th className="px-4 py-3 font-semibold">Model</th>
                  <th className="px-4 py-3 text-right font-semibold">Prompt</th>
                  <th className="px-4 py-3 text-right font-semibold">Cached</th>
                  <th className="px-4 py-3 text-right font-semibold">Completion</th>
                  <th className="px-4 py-3 text-right font-semibold">Cache hit</th>
                  <th className="px-4 py-3 text-right font-semibold">Duration</th>
                  <th className="px-4 py-3 font-semibold">Result</th>
                  <th className="px-4 py-3 font-semibold">At</th>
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
                    <tr key={a._id} className="border-b border-slate-50 transition-colors hover:bg-[#F8FBFF]">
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
