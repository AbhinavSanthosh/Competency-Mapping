'use client';

import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { cn } from '@/lib/utils';
import { getToken, getMe, logout } from '@/lib/auth/client';
import { CapsIcon } from '@/components/brand/CapsBrand';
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
  LogOut,
} from 'lucide-react';

const API_BASE = '/backend/api/admin';

type TabKey = 'overview' | 'users' | 'results' | 'emails' | 'ai';
type Tone = 'slate' | 'green' | 'amber' | 'red' | 'blue';

const PILL_TONES: Record<Tone, string> = {
  slate: 'bg-slate-100 text-slate-600',
  green: 'bg-emerald-50 text-emerald-700',
  amber: 'bg-amber-50 text-amber-700',
  red: 'bg-red-50 text-red-700',
  blue: 'bg-blue-50 text-blue-700',
};

function aiTone(status?: string): Tone {
  if (status === 'completed') return 'green';
  if (status === 'pending') return 'amber';
  if (status === 'failed') return 'red';
  return 'slate';
}

function mailTone(status?: string): Tone {
  if (status === 'sent') return 'green';
  if (status === 'pending') return 'amber';
  if (status === 'failed') return 'red';
  return 'slate';
}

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

function Pill({ tone = 'slate', children, title }: { tone?: Tone; children: ReactNode; title?: string }) {
  return (
    <span title={title} className={cn('inline-flex items-center rounded-md px-2 py-0.5 text-xs font-medium', PILL_TONES[tone])}>
      {children}
    </span>
  );
}

function ToolButton({
  onClick,
  disabled,
  children,
  className,
  title,
  ariaLabel,
}: {
  onClick?: () => void;
  disabled?: boolean;
  children: ReactNode;
  className?: string;
  title?: string;
  ariaLabel?: string;
}) {
  return (
    <button
      type="button"
      title={title}
      aria-label={ariaLabel}
      onClick={onClick}
      disabled={disabled}
      className={cn(
        'inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-sm font-medium text-slate-600 transition-colors hover:bg-slate-50 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-300 disabled:pointer-events-none disabled:opacity-50',
        className
      )}
    >
      {children}
    </button>
  );
}

function Panel({
  title,
  description,
  action,
  children,
  className,
}: {
  title?: string;
  description?: string;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={cn('overflow-hidden rounded-xl border border-slate-200 bg-white', className)}>
      {(title || action) && (
        <div className="flex items-center justify-between gap-3 border-b border-slate-100 px-5 py-4">
          <div className="min-w-0">
            {title && <h2 className="text-sm font-semibold text-slate-900">{title}</h2>}
            {description && <p className="mt-0.5 text-xs text-slate-500">{description}</p>}
          </div>
          {action}
        </div>
      )}
      {children}
    </section>
  );
}

function SortableHeader({ label, active, dir, onClick }: { label: string; active: boolean; dir: 'asc' | 'desc'; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className="inline-flex items-center gap-1 font-medium hover:text-slate-900">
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
    <div className="flex items-center justify-between gap-2 border-t border-slate-100 px-4 py-3">
      <p className="text-xs text-slate-500">
        {total} record{total === 1 ? '' : 's'} · page {page} of {pages}
      </p>
      <div className="flex items-center gap-1">
        <ToolButton onClick={() => onPage(page - 1)} disabled={page <= 1} className="h-8 w-8 px-0" ariaLabel="Previous page">
          <ChevronLeft className="h-4 w-4" />
        </ToolButton>
        <ToolButton onClick={() => onPage(page + 1)} disabled={page >= pages} className="h-8 w-8 px-0" ariaLabel="Next page">
          <ChevronRight className="h-4 w-4" />
        </ToolButton>
      </div>
    </div>
  );
}

function EmptyState({ message }: { message: string }) {
  return (
    <div className="flex flex-col items-center justify-center gap-2 py-14 text-center">
      <Inbox className="h-7 w-7 text-slate-300" />
      <p className="text-sm text-slate-500">{message}</p>
    </div>
  );
}

function Stat({ label, value, icon: Icon }: { label: string; value: string | number; icon?: any }) {
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-4">
      <div className="flex items-center justify-between gap-2">
        <p className="truncate text-xs font-medium text-slate-500">{label}</p>
        {Icon ? <Icon className="h-4 w-4 shrink-0 text-slate-400" /> : null}
      </div>
      <p className="mt-2 text-2xl font-semibold tracking-tight text-slate-900">{value}</p>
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
        className="h-9 w-full rounded-lg border border-slate-200 bg-white pl-9 pr-3 text-sm text-slate-900 outline-none transition-colors placeholder:text-slate-400 focus:border-slate-400 focus:ring-2 focus:ring-slate-900/10"
      />
    </div>
  );
}

function FilterSelect({ value, onChange, children }: { value: string; onChange: (v: string) => void; children: ReactNode }) {
  return (
    <select
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className="h-9 rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 outline-none transition-colors focus:border-slate-400 focus:ring-2 focus:ring-slate-900/10"
    >
      {children}
    </select>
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

  if (authState === 'loading') {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#F8FAFC]">
        <Loader2 className="h-5 w-5 animate-spin text-slate-400" />
      </div>
    );
  }

  if (authState === 'forbidden') {
    return <ForbiddenView />;
  }

  return (
    <div className="min-h-screen bg-[#F8FAFC] text-slate-900">
      <TopBar tab={tab} onChange={changeTab} />
      <main className="mx-auto w-full max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
        {tab === 'overview' && <OverviewTab />}
        {tab === 'users' && <UsersTab />}
        {tab === 'results' && <ResultsTab />}
        {tab === 'emails' && <EmailsTab />}
        {tab === 'ai' && <AiTab />}
      </main>
    </div>
  );
}

function ForbiddenView() {
  const router = useRouter();
  return (
    <div className="flex min-h-screen items-center justify-center bg-[#F8FAFC] px-4">
      <div className="w-full max-w-sm rounded-xl border border-slate-200 bg-white p-8 text-center">
        <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-full bg-slate-100">
          <ShieldAlert className="h-5 w-5 text-slate-600" />
        </div>
        <h1 className="mt-4 text-lg font-semibold text-slate-900">Admin access required</h1>
        <p className="mt-1 text-sm text-slate-500">This area is restricted to administrators.</p>
        <button
          type="button"
          onClick={() => router.replace('/auth/login?next=/admin')}
          className="mt-5 inline-flex h-9 w-full items-center justify-center rounded-lg bg-slate-900 px-4 text-sm font-medium text-white transition-colors hover:bg-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-300"
        >
          Log in as admin
        </button>
      </div>
    </div>
  );
}

function TopBar({ tab, onChange }: { tab: TabKey; onChange: (t: TabKey) => void }) {
  const router = useRouter();
  const tabs: { key: TabKey; label: string }[] = [
    { key: 'overview', label: 'Overview' },
    { key: 'users', label: 'Users' },
    { key: 'results', label: 'Results' },
    { key: 'emails', label: 'Emails' },
    { key: 'ai', label: 'AI Usage' },
  ];
  return (
    <header className="border-b border-slate-200 bg-white">
      <div className="mx-auto flex w-full max-w-7xl items-center justify-between gap-4 px-4 py-4 sm:px-6 lg:px-8">
        <div className="flex min-w-0 items-center gap-3">
          <CapsIcon className="h-8 w-8 shrink-0" priority />
          <div className="min-w-0">
            <h1 className="text-sm font-semibold tracking-tight text-slate-900">CAPS Admin</h1>
            <p className="truncate text-xs text-slate-500">Kengeri · Users, results &amp; usage</p>
          </div>
        </div>
        <ToolButton
          onClick={async () => {
            await logout();
            router.replace('/auth/login');
          }}
        >
          <LogOut className="h-3.5 w-3.5" />
          Log out
        </ToolButton>
      </div>
      <div className="mx-auto w-full max-w-7xl px-4 sm:px-6 lg:px-8">
        <nav className="-mb-px flex gap-6 overflow-x-auto" aria-label="Admin sections">
          {tabs.map((t) => (
            <button
              key={t.key}
              type="button"
              onClick={() => onChange(t.key)}
              className={cn(
                'whitespace-nowrap border-b-2 py-3 text-sm font-medium transition-colors focus-visible:outline-none',
                tab === t.key
                  ? 'border-slate-900 text-slate-900'
                  : 'border-transparent text-slate-500 hover:border-slate-300 hover:text-slate-700'
              )}
            >
              {t.label}
            </button>
          ))}
        </nav>
      </div>
    </header>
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
      <div className="flex items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-semibold tracking-tight text-slate-900">Overview</h2>
          <p className="mt-0.5 text-sm text-slate-500">Platform activity at a glance.</p>
        </div>
        <ToolButton onClick={load} disabled={loading}>
          {loading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
          Refresh
        </ToolButton>
      </div>

      {loading && !stats ? (
        <div className="flex items-center justify-center py-20">
          <Loader2 className="h-5 w-5 animate-spin text-slate-400" />
        </div>
      ) : s ? (
        <>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
            <Stat label="Users" value={s.users} icon={Users} />
            <Stat label="Responses" value={s.responses} icon={FileText} />
            <Stat label="Results" value={s.results} icon={Activity} />
            <Stat label="Emails sent" value={`${s.emails?.sent ?? 0}/${s.emails?.total ?? 0}`} icon={Mail} />
            <Stat label="AI calls" value={s.ai?.calls ?? 0} icon={Brain} />
            <Stat label="Prompt tokens" value={(s.ai?.promptTokens ?? 0).toLocaleString()} icon={Search} />
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            <Panel title="Recently joined" description="Latest accounts on the platform.">
              {stats.RecentUsers?.length ? (
                <ul className="divide-y divide-slate-100">
                  {stats.RecentUsers.map((u: any) => (
                    <li key={u._id} className="flex items-center justify-between gap-3 px-5 py-3">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium text-slate-900">{u.name || u.username}</p>
                        <p className="truncate text-xs text-slate-500">{u.email}</p>
                      </div>
                      <div className="flex shrink-0 items-center gap-3">
                        <span className="hidden text-xs text-slate-500 sm:inline">{fmtDate(u.createdAt)}</span>
                        <Pill tone={u.roles?.includes('admin') ? 'blue' : 'slate'}>{u.roles?.[0] || 'student'}</Pill>
                      </div>
                    </li>
                  ))}
                </ul>
              ) : (
                <EmptyState message="No users yet." />
              )}
            </Panel>

            <Panel title="Recent results" description="Latest completed assessments.">
              {stats.RecentResults?.length ? (
                <ul className="divide-y divide-slate-100">
                  {stats.RecentResults.map((r: any) => (
                    <li key={r.attemptId} className="flex items-center justify-between gap-3 px-5 py-3">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium text-slate-900">{r.userId}</p>
                        <p className="truncate text-xs text-slate-500">{r.surveyId}</p>
                      </div>
                      <div className="flex shrink-0 items-center gap-3">
                        <span className="hidden text-xs text-slate-500 sm:inline">{fmtDate(r.createdAt)}</span>
                        <Pill tone={aiTone(r.aiStatus)}>{r.aiStatus}</Pill>
                      </div>
                    </li>
                  ))}
                </ul>
              ) : (
                <EmptyState message="No results yet." />
              )}
            </Panel>
          </div>
        </>
      ) : (
        <Panel>
          <EmptyState message="No stats available." />
        </Panel>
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
      <div>
        <h2 className="text-xl font-semibold tracking-tight text-slate-900">Users</h2>
        <p className="mt-0.5 text-sm text-slate-500">Search accounts and inspect their answers and results.</p>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <FilterInput value={search} onChange={(v) => { setPage(1); setSearch(v); }} placeholder="Search name, email or username…" />
        <FilterSelect value={role} onChange={(v) => { setPage(1); setRole(v); }}>
          <option value="">All roles</option>
          <option value="student">student</option>
          <option value="admin">admin</option>
        </FilterSelect>
        <ToolButton
          onClick={() =>
            downloadCsv(
              'users.csv',
              ['Name', 'Email', 'Username', 'Class', 'Roles', 'Attempts', 'Results', 'Last attempt', 'Created'],
              users.map((u) => [u.name, u.email, u.username, u.class, (u.roles || []).join('|'), u.attemptsCount, u.resultsCount, fmtDate(u.lastAttemptAt), fmtDate(u.createdAt)])
            )
          }
        >
          <Download className="h-3.5 w-3.5" />
          Export CSV
        </ToolButton>
        <ToolButton onClick={load}>
          <RefreshCw className="h-3.5 w-3.5" />
          Refresh
        </ToolButton>
      </div>

      <Panel>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[760px] text-sm">
            <thead>
              <tr className="border-b border-slate-200 text-left text-xs text-slate-500">
                <th className="px-4 py-3 font-medium">
                  <SortableHeader label="Name" active={sort === 'name'} dir={dir} onClick={() => sortBy('name')} />
                </th>
                <th className="px-4 py-3 font-medium">Class</th>
                <th className="px-4 py-3 font-medium">Role</th>
                <th className="px-4 py-3 text-right font-medium">Answers</th>
                <th className="px-4 py-3 text-right font-medium">Results</th>
                <th className="px-4 py-3 font-medium">Last active</th>
                <th className="px-4 py-3 font-medium">
                  <SortableHeader label="Joined" active={sort === 'createdAt'} dir={dir} onClick={() => sortBy('createdAt')} />
                </th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan={7} className="px-4 py-12 text-center">
                    <Loader2 className="mx-auto h-5 w-5 animate-spin text-slate-400" />
                  </td>
                </tr>
              ) : users.length === 0 ? (
                <tr>
                  <td colSpan={7}>
                    <EmptyState message="No users match your search." />
                  </td>
                </tr>
              ) : (
                users.map((u) => (
                  <tr
                    key={u.id}
                    onClick={() => openDetail(u.id)}
                    className="cursor-pointer border-b border-slate-100 transition-colors last:border-0 hover:bg-slate-50"
                  >
                    <td className="px-4 py-3">
                      <div className="font-medium text-slate-900">{u.name || u.username}</div>
                      <div className="text-xs text-slate-500">{u.email}</div>
                    </td>
                    <td className="px-4 py-3 text-slate-600">{u.class || '—'}</td>
                    <td className="px-4 py-3">
                      <Pill tone={u.roles?.includes('admin') ? 'blue' : 'slate'}>{u.roles?.[0] || 'student'}</Pill>
                    </td>
                    <td className="px-4 py-3 text-right tabular-nums text-slate-700">{u.attemptsCount}</td>
                    <td className="px-4 py-3 text-right tabular-nums text-slate-700">{u.resultsCount}</td>
                    <td className="whitespace-nowrap px-4 py-3 text-slate-500">{u.lastAttemptAt ? fmtDate(u.lastAttemptAt) : '—'}</td>
                    <td className="whitespace-nowrap px-4 py-3 text-slate-500">{fmtDate(u.createdAt)}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
        <Pagination page={page} total={total} limit={limit} onPage={setPage} />
      </Panel>

      {detailLoading && (
        <div className="flex items-center justify-center rounded-xl border border-slate-200 bg-white py-10">
          <Loader2 className="h-5 w-5 animate-spin text-slate-400" />
        </div>
      )}
      {detail && <UserDetail detail={detail} onClose={() => setDetail(null)} />}
    </div>
  );
}

function UserDetail({ detail, onClose }: { detail: any; onClose: () => void }) {
  const u = detail.User;
  return (
    <Panel
      title={u.name || u.username}
      description={`${u.email} · ${u.username} · joined ${fmtDate(u.createdAt)}`}
      action={
        <ToolButton onClick={onClose}>
          <X className="h-3.5 w-3.5" />
          Close
        </ToolButton>
      }
    >
      <div className="space-y-6 p-5">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <Stat label="Class" value={u.class || '—'} />
          <Stat label="Phone" value={u.phone || '—'} />
          <Stat label="Email verified" value={u.emailVerified ? 'Yes' : 'No'} />
          <Stat label="Role" value={u.roles?.[0] || 'student'} />
        </div>

        <div>
          <h3 className="mb-2 text-sm font-semibold text-slate-900">Results ({detail.Results?.length ?? 0})</h3>
          {detail.Results?.length ? (
            <div className="space-y-2">
              {detail.Results.map((r: any) => (
                <div key={r.attemptId} className="rounded-lg border border-slate-200 p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-sm font-medium text-slate-900">{r.testName}</span>
                    <div className="flex items-center gap-2">
                      <span className="text-xs text-slate-500">{fmtDate(r.createdAt)}</span>
                      <Pill tone={aiTone(r.aiStatus)}>{r.aiStatus}</Pill>
                    </div>
                  </div>
                  {r.hollandCode && <p className="mt-1 text-xs font-medium text-[#2E58A6]">Holland Code: {r.hollandCode}</p>}
                  {r.overallSummary && <p className="mt-1 text-xs leading-relaxed text-slate-500">{r.overallSummary}</p>}
                </div>
              ))}
            </div>
          ) : (
            <EmptyState message="No results yet." />
          )}
        </div>

        <div>
          <h3 className="mb-2 text-sm font-semibold text-slate-900">Attempts &amp; answers ({detail.Attempts?.length ?? 0})</h3>
          {detail.Attempts?.length ? (
            <div className="space-y-2">
              {detail.Attempts.map((a: any) => (
                <details key={a.attemptId} className="rounded-lg border border-slate-200">
                  <summary className="flex cursor-pointer list-none items-center justify-between gap-2 p-3">
                    <span className="text-sm font-medium text-slate-900">{a.testName}</span>
                    <span className="text-xs text-slate-500">
                      {a.answeredCount} answers · {fmtDate(a.completedAt)}
                    </span>
                  </summary>
                  <div className="border-t border-slate-100 p-3">
                    <ol className="space-y-2.5">
                      {a.answers.map((ans: any, i: number) => (
                        <li key={`${ans.questionId}-${i}`} className="text-sm">
                          <div className="text-slate-800">{ans.text || ans.questionId}</div>
                          <div className="text-xs text-slate-500">
                            Answer: <span className="font-medium text-slate-900">{ans.label}</span>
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
      </div>
    </Panel>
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
      <div>
        <h2 className="text-xl font-semibold tracking-tight text-slate-900">Results</h2>
        <p className="mt-0.5 text-sm text-slate-500">Browse generated reports and open the full breakdown.</p>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <FilterInput value={search} onChange={(v) => { setPage(1); setSearch(v); }} placeholder="Search by user, attempt id or summary…" />
        <FilterSelect value={aiStatus} onChange={(v) => { setPage(1); setAiStatus(v); }}>
          <option value="">All AI states</option>
          <option value="completed">completed</option>
          <option value="pending">pending</option>
          <option value="failed">failed</option>
          <option value="not_applicable">not_applicable</option>
        </FilterSelect>
        <ToolButton onClick={load}>
          <RefreshCw className="h-3.5 w-3.5" />
          Refresh
        </ToolButton>
      </div>

      <Panel>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[860px] text-sm">
            <thead>
              <tr className="border-b border-slate-200 text-left text-xs text-slate-500">
                <th className="px-4 py-3 font-medium">User</th>
                <th className="px-4 py-3 font-medium">Test</th>
                <th className="px-4 py-3 font-medium">Holland</th>
                <th className="px-4 py-3 font-medium">AI</th>
                <th className="px-4 py-3 font-medium">Summary</th>
                <th className="px-4 py-3 font-medium">Date</th>
                <th className="px-4 py-3 font-medium" />
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan={7} className="px-4 py-12 text-center">
                    <Loader2 className="mx-auto h-5 w-5 animate-spin text-slate-400" />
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
                  <tr key={r.attemptId} className="border-b border-slate-100 transition-colors last:border-0 hover:bg-slate-50">
                    <td className="px-4 py-3">
                      <div className="font-medium text-slate-900">{r.userName}</div>
                      <div className="text-xs text-slate-500">{r.userEmail}</div>
                    </td>
                    <td className="px-4 py-3 text-slate-600">{r.testName}</td>
                    <td className="px-4 py-3 font-medium text-[#2E58A6]">{r.hollandCode || '—'}</td>
                    <td className="px-4 py-3">
                      <Pill tone={aiTone(r.aiStatus)}>{r.aiStatus}</Pill>
                    </td>
                    <td className="max-w-xs truncate px-4 py-3 text-xs text-slate-500">{r.overallSummary || '—'}</td>
                    <td className="whitespace-nowrap px-4 py-3 text-slate-500">{fmtDate(r.createdAt || r.generatedAt)}</td>
                    <td className="px-4 py-3 text-right">
                      <ToolButton onClick={() => openResult(r.attemptId)} className="h-8 px-2.5">
                        <Eye className="h-3.5 w-3.5" />
                        View
                      </ToolButton>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
        <Pagination page={page} total={total} limit={limit} onPage={setPage} />
      </Panel>

      {viewingLoading && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/20 p-4 backdrop-blur-sm">
          <div className="rounded-xl border border-slate-200 bg-white p-5">
            <Loader2 className="h-5 w-5 animate-spin text-slate-400" />
          </div>
        </div>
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
  const percentEntries = percentages && !Array.isArray(percentages) && typeof percentages === 'object' ? Object.entries(percentages) : [];
  const finalEntries = result.finalScores && typeof result.finalScores === 'object' ? Object.entries(result.finalScores) : [];

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-slate-900/30 p-4 backdrop-blur-sm sm:p-8" onClick={onClose}>
      <div className="my-4 w-full max-w-4xl rounded-xl border border-slate-200 bg-white shadow-xl" onClick={(e) => e.stopPropagation()}>
        <div className="sticky top-0 z-10 flex items-start justify-between gap-4 rounded-t-xl border-b border-slate-200 bg-white/95 px-6 py-4 backdrop-blur">
          <div className="min-w-0">
            <p className="text-xs font-medium text-slate-500">Result detail</p>
            <h2 className="truncate text-lg font-semibold text-slate-900">{result.test?.name || 'Result'}</h2>
            <p className="truncate text-sm text-slate-500">
              {result.user?.name || result.user?.email}
              {result.user?.email ? ` · ${result.user.email}` : ''}
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <Pill tone={aiTone(result.aiStatus)}>{result.aiStatus}</Pill>
            <ToolButton onClick={onClose} className="h-8 w-8 px-0" ariaLabel="Close result detail">
              <X className="h-4 w-4" />
            </ToolButton>
          </div>
        </div>

        <div className="space-y-7 px-6 py-6">
          <div className="flex flex-wrap items-center gap-3 text-sm">
            {result.hollandCode && (
              <span className="rounded-lg bg-slate-100 px-3 py-1 font-semibold tracking-wide text-slate-900">{result.hollandCode}</span>
            )}
            <span className="text-xs text-slate-500">{fmtDate(result.createdAt || result.generatedAt)}</span>
          </div>

          {result.overallSummary && (
            <p className="text-sm leading-relaxed text-slate-600">{result.overallSummary}</p>
          )}

          {finalEntries.length > 0 && (
            <div>
              <h3 className="mb-3 text-sm font-semibold text-slate-900">Trait scores</h3>
              <div className="grid gap-3 sm:grid-cols-2">
                {finalEntries.map(([trait, value]) => {
                  const pct = percentEntries.find(([t]) => t === trait)?.[1];
                  const percent = typeof pct === 'number' ? pct : Math.min(100, Math.round(((Number(value) || 0) * 100) / 7));
                  return (
                    <div key={trait} className="rounded-lg border border-slate-200 p-3">
                      <div className="flex items-center justify-between text-sm">
                        <span className="font-medium text-slate-800">{trait}</span>
                        <span className="font-semibold tabular-nums text-slate-900">
                          {typeof pct === 'number' ? `${Math.round(pct)}%` : String(value)}
                        </span>
                      </div>
                      <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
                        <div
                          className="h-full rounded-full bg-[#2E58A6]"
                          style={{ width: `${Math.max(0, Math.min(100, percent))}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {result.traitBreakdown?.length > 0 && (
            <div>
              <h3 className="mb-3 text-sm font-semibold text-slate-900">Breakdown</h3>
              <div className="overflow-hidden rounded-lg border border-slate-200">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 text-left text-xs text-slate-500">
                      <th className="px-4 py-2 font-medium">Trait</th>
                      <th className="px-4 py-2 font-medium">Score</th>
                      <th className="px-4 py-2 font-medium">Description</th>
                    </tr>
                  </thead>
                  <tbody>
                    {result.traitBreakdown.map((t: any) => (
                      <tr key={t.trait} className="border-b border-slate-100 last:border-0">
                        <td className="px-4 py-2 font-medium text-slate-800">{t.trait}</td>
                        <td className="px-4 py-2 text-slate-500">{t.score}</td>
                        <td className="px-4 py-2 text-slate-500">{t.description}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {ai ? (
            <div className="space-y-6 border-t border-slate-100 pt-6">
              <div className="flex items-center gap-2">
                <Sparkles className="h-4 w-4 text-slate-400" />
                <h3 className="text-sm font-semibold text-slate-900">AI career insight</h3>
              </div>

              {ai.archetypeTitle && <p className="text-2xl font-semibold tracking-tight text-slate-900">{ai.archetypeTitle}</p>}
              {ai.executiveSummary && <p className="text-sm leading-relaxed text-slate-600">{ai.executiveSummary}</p>}
              {ai.profileShapeNote && (
                <p className="rounded-lg bg-slate-50 p-4 text-sm leading-relaxed text-slate-700">{ai.profileShapeNote}</p>
              )}

              {ai.topTraitInsights?.length > 0 && (
                <div>
                  <h4 className="mb-2 text-sm font-semibold text-slate-900">Top traits</h4>
                  <div className="grid gap-3 sm:grid-cols-3">
                    {ai.topTraitInsights.map((t: any) => (
                      <div key={t.trait} className="rounded-lg border border-slate-200 p-3">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-sm font-semibold text-slate-900">{t.trait}</span>
                          <span className="text-xs font-medium text-slate-500">{t.percent}%</span>
                        </div>
                        <p className="mt-1.5 text-xs leading-relaxed text-slate-600">{t.strengthNarrative}</p>
                        <p className="mt-1.5 text-xs italic leading-relaxed text-slate-500">{t.idealWorkEnvironment}</p>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {ai.growthAndBlindSpots?.length > 0 && (
                <div>
                  <h4 className="mb-2 text-sm font-semibold text-slate-900">Watch-outs &amp; tips</h4>
                  <div className="space-y-2">
                    {ai.growthAndBlindSpots.map((g: any) => (
                      <div key={`${g.trait}-${g.blindSpot}`} className="rounded-lg border border-slate-200 p-3">
                        <p className="text-sm font-semibold text-slate-900">{g.trait}</p>
                        <p className="mt-1 text-xs leading-relaxed text-slate-600">{g.blindSpot}</p>
                        <p className="mt-1 text-xs leading-relaxed text-slate-600">
                          <span className="font-medium text-slate-900">Try this:</span> {g.actionableAdvice}
                        </p>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {ai.careerMatches?.length > 0 && (
                <div>
                  <h4 className="mb-2 text-sm font-semibold text-slate-900">Career matches</h4>
                  <div className="grid gap-3 sm:grid-cols-2">
                    {ai.careerMatches.map((c: any) => (
                      <div key={`${c.role}-${c.industry}`} className="rounded-lg border border-slate-200 p-3">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-sm font-semibold text-slate-900">{c.role}</span>
                          <span className="text-xs font-medium text-slate-500">{c.hollandAlignment}</span>
                        </div>
                        <p className="text-xs text-slate-500">{c.industry}</p>
                        <p className="mt-1.5 text-xs leading-relaxed text-slate-600">{c.whyItFits}</p>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {ai.nextSteps?.length > 0 && (
                <div>
                  <h4 className="mb-2 text-sm font-semibold text-slate-900">Next steps</h4>
                  <ul className="space-y-2">
                    {ai.nextSteps.map((s: string, i: number) => (
                      <li key={i} className="flex items-start gap-2.5 text-sm text-slate-600">
                        <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-slate-100 text-[11px] font-semibold text-slate-700">
                          {i + 1}
                        </span>
                        {s}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          ) : (
            <div className="border-t border-slate-100 pt-6">
              <EmptyState message="No AI analysis for this result." />
            </div>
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
      <div>
        <h2 className="text-xl font-semibold tracking-tight text-slate-900">Emails</h2>
        <p className="mt-0.5 text-sm text-slate-500">Outbound report emails and delivery status.</p>
      </div>

      {summary && (
        <div className="flex flex-wrap gap-2">
          <Pill tone="green">sent {summary.sent ?? 0}</Pill>
          <Pill tone="red">failed {summary.failed ?? 0}</Pill>
          <Pill tone="amber">pending {summary.pending ?? 0}</Pill>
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
        <ToolButton onClick={load}>
          <RefreshCw className="h-3.5 w-3.5" />
          Refresh
        </ToolButton>
      </div>

      <Panel>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[760px] text-sm">
            <thead>
              <tr className="border-b border-slate-200 text-left text-xs text-slate-500">
                <th className="px-4 py-3 font-medium">To</th>
                <th className="px-4 py-3 font-medium">Kind</th>
                <th className="px-4 py-3 font-medium">Status</th>
                <th className="px-4 py-3 font-medium">Provider</th>
                <th className="px-4 py-3 font-medium">Error</th>
                <th className="px-4 py-3 font-medium">Date</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan={6} className="px-4 py-12 text-center">
                    <Loader2 className="mx-auto h-5 w-5 animate-spin text-slate-400" />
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
                  <tr key={e._id} className="border-b border-slate-100 transition-colors last:border-0 hover:bg-slate-50">
                    <td className="px-4 py-3 text-slate-800">{e.to}</td>
                    <td className="px-4 py-3 text-xs text-slate-500">{e.kind}</td>
                    <td className="px-4 py-3">
                      <Pill tone={mailTone(e.status)}>{e.status}</Pill>
                    </td>
                    <td className="px-4 py-3 text-slate-500">{e.provider || '—'}</td>
                    <td className="max-w-xs truncate px-4 py-3 text-xs text-red-600">{e.error || '—'}</td>
                    <td className="whitespace-nowrap px-4 py-3 text-slate-500">{fmtDate(e.sentAt || e.createdAt)}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
        <Pagination page={page} total={total} limit={limit} onPage={setPage} />
      </Panel>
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
      <div>
        <h2 className="text-xl font-semibold tracking-tight text-slate-900">AI Usage</h2>
        <p className="mt-0.5 text-sm text-slate-500">OpenAI calls made while generating AI insights.</p>
      </div>

      {summary && (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
          <Stat label="Calls" value={summary.calls ?? 0} icon={Brain} />
          <Stat label="Succeeded" value={summary.ok ?? 0} icon={Activity} />
          <Stat label="Failed" value={summary.failed ?? 0} icon={ShieldAlert} />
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
        <ToolButton onClick={load}>
          <RefreshCw className="h-3.5 w-3.5" />
          Refresh
        </ToolButton>
      </div>

      <Panel>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[880px] text-sm">
            <thead>
              <tr className="border-b border-slate-200 text-left text-xs text-slate-500">
                <th className="px-4 py-3 font-medium">Attempt</th>
                <th className="px-4 py-3 font-medium">Model</th>
                <th className="px-4 py-3 text-right font-medium">Prompt</th>
                <th className="px-4 py-3 text-right font-medium">Cached</th>
                <th className="px-4 py-3 text-right font-medium">Completion</th>
                <th className="px-4 py-3 text-right font-medium">Cache hit</th>
                <th className="px-4 py-3 text-right font-medium">Duration</th>
                <th className="px-4 py-3 font-medium">Result</th>
                <th className="px-4 py-3 font-medium">At</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan={9} className="px-4 py-12 text-center">
                    <Loader2 className="mx-auto h-5 w-5 animate-spin text-slate-400" />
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
                  <tr key={a._id} className="border-b border-slate-100 transition-colors last:border-0 hover:bg-slate-50">
                    <td className="px-4 py-3 text-slate-500">{a.attemptId || '—'}</td>
                    <td className="px-4 py-3 text-slate-800">{a.model}</td>
                    <td className="px-4 py-3 text-right tabular-nums text-slate-600">{a.promptTokens}</td>
                    <td className="px-4 py-3 text-right tabular-nums text-slate-600">{a.cachedTokens}</td>
                    <td className="px-4 py-3 text-right tabular-nums text-slate-600">{a.completionTokens}</td>
                    <td className="px-4 py-3 text-right tabular-nums text-slate-600">{a.cacheHitRatePct}%</td>
                    <td className="px-4 py-3 text-right tabular-nums text-slate-600">{a.durationMs}ms</td>
                    <td className="px-4 py-3">
                      {a.ok ? (
                        <Pill tone="green">ok</Pill>
                      ) : (
                        <Pill tone="red" title={a.error}>
                          failed{a.status ? ` · ${a.status}` : ''}
                        </Pill>
                      )}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-slate-500">{fmtDate(a.createdAt)}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
        <Pagination page={page} total={total} limit={limit} onPage={setPage} />
      </Panel>
    </div>
  );
}
