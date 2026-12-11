'use client';
/**
 * Dashboard — OC-UXD-001 §7.8, SRS FR-HIS-01…07, FR-HIS-09.
 * Greeting and plan · three stat cards (tasks today, plan, results ready) · quick actions ·
 * history with tool and status filters, 20 rows a page, Download / Run again / Delete.
 * Rows become cards on small screens. Loading, empty, filtered-empty and error states are
 * all designed, and every action is reachable by keyboard.
 */
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import {
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  Clock,
  Crown,
  Download,
  FileStack,
  Gauge,
  History as HistoryIcon,
  RotateCcw,
  Trash2,
} from 'lucide-react';
import type { Account, HistoryPage, Task, TaskStatus, Tool } from '@/lib/types';
import { ApiError, api } from '@/lib/api';
import { formatBytes, formatRemaining, pluralize } from '@/lib/format';
import { ToolGlyph } from '@/lib/icons';
import { useNow } from '@/lib/useNow';
import { cn } from '@/lib/cn';
import { Badge } from '@/components/ui/Badge';
import { Button, ButtonLink, buttonClasses } from '@/components/ui/Button';
import { Callout } from '@/components/ui/Callout';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { ProgressBar } from '@/components/ui/Progress';
import { SegmentedControl } from '@/components/ui/SegmentedControl';
import { useToast } from '@/components/ui/Toast';
import { useRequireUser } from './useRequireUser';

export type DashboardTool = Pick<Tool, 'slug' | 'name' | 'category' | 'status'>;

const PAGE_SIZE = 20;
const STATUS_FILTERS: { value: '' | TaskStatus; label: string }[] = [
  { value: '', label: 'All' },
  { value: 'success', label: 'Done' },
  { value: 'failed', label: 'Failed' },
  { value: 'expired', label: 'Expired' },
];

const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });

type Load<T> =
  | { state: 'loading' }
  | { state: 'error'; message: string; key: string }
  | { state: 'ready'; data: T; key: string };

/** What a row's status means to the user (colour is never the only signal: badges have text). */
function statusOf(task: Task): { label: string; tone: Parameters<typeof Badge>[0]['tone'] } {
  if (task.status === 'success') {
    return task.outputs.length > 0
      ? { label: 'Done', tone: 'success' }
      : { label: 'Files deleted', tone: 'soon' };
  }
  return (
    {
      failed: { label: 'Failed', tone: 'danger' },
      queued: { label: 'Queued', tone: 'info' },
      processing: { label: 'Processing', tone: 'info' },
      cancelled: { label: 'Cancelled', tone: 'soon' },
      expired: { label: 'Expired', tone: 'soon' },
    } as const
  )[task.status];
}

function inputSummary(task: Task) {
  const [first, ...rest] = task.inputFiles;
  if (!first) return { title: '—', detail: '' };
  const pages = task.inputFiles.reduce((sum, file) => sum + (file.pages ?? 0), 0);
  const kb = task.inputFiles.reduce((sum, file) => sum + file.sizeKb, 0);
  return {
    title: rest.length > 0 ? `${first.name} + ${rest.length} more` : first.name,
    detail: [pages > 0 ? pluralize(pages, 'page') : null, formatBytes(kb * 1024)]
      .filter(Boolean)
      .join(' · '),
  };
}

function greeting(hour: number) {
  if (hour < 5) return 'Working late';
  if (hour < 12) return 'Good morning';
  if (hour < 18) return 'Good afternoon';
  return 'Good evening';
}

function StatCard({
  icon,
  label,
  value,
  children,
}: {
  icon: React.ReactNode;
  label: string;
  value: React.ReactNode;
  children?: React.ReactNode;
}) {
  return (
    <div className="rounded-lg bg-surface p-5 shadow-e1 ring-1 ring-line dark:bg-raised">
      <div className="flex items-center gap-2 text-ink-muted">
        <span className="grid size-8 place-items-center rounded-md bg-primary-50 text-primary-600 dark:bg-primary-950 dark:text-primary-300">
          {icon}
        </span>
        <h2 className="type-label">{label}</h2>
      </div>
      <p className="mt-3 font-display text-[28px] leading-9 font-bold tracking-tight text-ink tabular">
        {value}
      </p>
      {children && <div className="mt-2 text-sm text-ink-muted">{children}</div>}
    </div>
  );
}

function StatSkeleton() {
  return (
    <div className="h-[148px] animate-pulse rounded-lg bg-surface ring-1 ring-line dark:bg-raised" />
  );
}

export function Dashboard({ tools }: { tools: DashboardTool[] }) {
  const router = useRouter();
  const { push } = useToast();
  const { user, loading: sessionLoading } = useRequireUser('/dashboard');
  const now = useNow(30000);

  const [page, setPage] = useState(1);
  const [toolFilter, setToolFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState<'' | TaskStatus>('');
  const [reload, setReload] = useState(0);
  const [history, setHistory] = useState<Load<HistoryPage>>({ state: 'loading' });
  const [account, setAccount] = useState<Load<Account & { ready: Task[] }>>({ state: 'loading' });
  const [pendingDelete, setPendingDelete] = useState<Task | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [clearing, setClearing] = useState<'idle' | 'confirm' | 'busy'>('idle');

  const byslug = new Map(tools.map((tool) => [tool.slug, tool]));
  const available = tools.filter((tool) => tool.status === 'available');
  const historyKey = `${user?.id}|${page}|${toolFilter}|${statusFilter}|${reload}`;
  const accountKey = `${user?.id}|${reload}`;

  const onAuthError = (error: unknown) => {
    if (error instanceof ApiError && error.status === 401) {
      router.replace('/login?next=%2Fdashboard');
      return true;
    }
    return false;
  };

  // History page (FR-HIS-01/02). Results arrive in callbacks, never synchronously in the effect.
  useEffect(() => {
    if (!user) return;
    let live = true;
    api
      .history({
        page,
        limit: PAGE_SIZE,
        tool: toolFilter || undefined,
        status: statusFilter || undefined,
      })
      .then(
        (data) => {
          if (!live) return;
          // Deleting the last row of a page moves back a page rather than showing nothing.
          if (data.items.length === 0 && page > 1) setPage(page - 1);
          else setHistory({ state: 'ready', data, key: historyKey });
        },
        (error: unknown) => {
          if (!live || onAuthError(error)) return;
          setHistory({ state: 'error', message: (error as Error).message, key: historyKey });
        }
      );
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- historyKey covers every input
  }, [historyKey]);

  // Plan, usage today and results still downloadable (FR-HIS-07, §7.8 stat cards).
  useEffect(() => {
    if (!user) return;
    let live = true;
    Promise.all([api.me(), api.history({ status: 'success', limit: 100 })]).then(
      ([me, recent]) => {
        if (!live) return;
        const ready = recent.items.filter((task) => task.outputs.length > 0);
        setAccount({ state: 'ready', data: { ...me, ready }, key: accountKey });
      },
      (error: unknown) => {
        if (!live || onAuthError(error)) return;
        setAccount({ state: 'error', message: (error as Error).message, key: accountKey });
      }
    );
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- accountKey covers every input
  }, [accountKey]);

  function changeFilters(next: { tool?: string; status?: '' | TaskStatus }) {
    if (next.tool !== undefined) setToolFilter(next.tool);
    if (next.status !== undefined) setStatusFilter(next.status);
    setPage(1);
  }

  async function confirmDelete() {
    if (!pendingDelete) return;
    setDeleting(true);
    try {
      await api.deleteHistory(pendingDelete.id);
      push({
        tone: 'success',
        title: 'Task deleted',
        message: 'Its files were removed from our servers.',
      });
      setPendingDelete(null);
      setReload((value) => value + 1);
    } catch (error) {
      if (!onAuthError(error)) {
        push({ tone: 'error', title: 'Could not delete', message: (error as Error).message });
      }
    } finally {
      setDeleting(false);
    }
  }

  async function confirmClear() {
    setClearing('busy');
    try {
      const { removed } = await api.clearHistory();
      push({
        tone: 'success',
        title: 'History cleared',
        message: removed === 1 ? '1 task was removed.' : `${removed} tasks were removed.`,
      });
      setPage(1);
      setReload((value) => value + 1);
    } catch (error) {
      if (!onAuthError(error)) {
        push({
          tone: 'error',
          title: 'Could not clear history',
          message: (error as Error).message,
        });
      }
    } finally {
      setClearing('idle');
    }
  }

  if (sessionLoading || !user) {
    return (
      <div aria-busy="true" aria-label="Loading your dashboard" className="space-y-8">
        <div className="h-16 w-80 max-w-full animate-pulse rounded-md bg-sunken" />
        <div className="grid gap-4 md:grid-cols-3">
          <StatSkeleton />
          <StatSkeleton />
          <StatSkeleton />
        </div>
      </div>
    );
  }

  const historyLoading = history.state === 'loading' || history.key !== historyKey;
  const accountReady = account.state === 'ready' ? account.data : null;
  const accountLoaded = account.state === 'ready' && account.key === accountKey;
  const premium = user.plan === 'premium';
  const firstName = (user.name ?? '').trim().split(/\s+/)[0];
  const filtered = toolFilter !== '' || statusFilter !== '';
  const toolName = (slug: string) => byslug.get(slug)?.name ?? slug;

  const soonest = accountReady?.ready
    .map((task) => (task.expiresAt ? new Date(task.expiresAt).getTime() : Infinity))
    .reduce((min, time) => Math.min(min, time), Infinity);

  function Actions({ task, stacked = false }: { task: Task; stacked?: boolean }) {
    const tool = byslug.get(task.tool);
    const canRun = tool?.status === 'available';
    const label = `${toolName(task.tool)} task from ${dateFormat.format(new Date(task.createdAt))}`;
    return (
      <div className={cn('flex items-center gap-1.5', stacked ? 'flex-wrap' : 'justify-end')}>
        {task.outputs.length > 0 && (
          <a
            href={api.downloadUrl(task.id)}
            download
            aria-label={`Download result of ${label}`}
            className={buttonClasses({ variant: 'secondary', size: 'sm' })}
          >
            <Download aria-hidden="true" size={16} /> Download
          </a>
        )}
        {canRun && task.status !== 'queued' && task.status !== 'processing' && (
          <Link
            href={`/tools/${task.tool}`}
            aria-label={`Run again: ${toolName(task.tool)}`}
            className={buttonClasses({ variant: 'ghost', size: 'sm' })}
          >
            <RotateCcw aria-hidden="true" size={16} /> Run again
          </Link>
        )}
        {task.status !== 'processing' && (
          <button
            type="button"
            onClick={() => setPendingDelete(task)}
            aria-label={`Delete ${label}`}
            title="Delete"
            className="grid size-9 place-items-center rounded-sm text-ink-muted transition-colors hover:bg-danger-bg hover:text-danger-fg"
          >
            <Trash2 aria-hidden="true" size={16} />
          </button>
        )}
      </div>
    );
  }

  function Remaining({ task }: { task: Task }) {
    if (task.outputs.length === 0 || !task.expiresAt || now === null) {
      return <span className="text-ink-subtle">—</span>;
    }
    return (
      <span className="inline-flex items-center gap-1 tabular">
        <Clock aria-hidden="true" size={14} className="text-ink-subtle" />
        {formatRemaining(new Date(task.expiresAt).getTime() - now)} left
      </span>
    );
  }

  return (
    <div className="space-y-12">
      {/* Greeting and plan */}
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="type-overline text-ink-subtle">Dashboard</p>
          <h1 className="mt-2 type-h1 text-ink">
            {now === null ? 'Welcome back' : greeting(new Date(now).getHours())}
            {firstName ? `, ${firstName}` : ''}
          </h1>
          <p className="mt-2 text-ink-muted">
            Your recent work, ready to download for 2 hours after each task.
          </p>
        </div>
        {premium ? <Badge tone="premium">Premium</Badge> : <Badge tone="new">Free plan</Badge>}
      </header>

      {/* Stat cards */}
      <section aria-label="Your usage" className="grid gap-4 md:grid-cols-3">
        {account.state === 'error' && account.key === accountKey ? (
          <Callout
            tone="danger"
            title="We couldn’t load your usage"
            className="md:col-span-3"
            action={
              <Button size="sm" variant="secondary" onClick={() => setReload((v) => v + 1)}>
                Try again
              </Button>
            }
          >
            {account.message}
          </Callout>
        ) : !accountReady || !accountLoaded ? (
          <>
            <StatSkeleton />
            <StatSkeleton />
            <StatSkeleton />
          </>
        ) : (
          <>
            <StatCard
              icon={<Gauge aria-hidden="true" size={16} />}
              label="Tasks today"
              value={
                premium ? (
                  accountReady.usage.tasksLast24h
                ) : (
                  <>
                    {accountReady.usage.tasksLast24h}
                    <span className="text-lg font-semibold text-ink-subtle">
                      {' '}
                      / {accountReady.limits.tasksPer24h}
                    </span>
                  </>
                )
              }
            >
              {premium ? (
                'No daily limit (fair use)'
              ) : (
                <>
                  <ProgressBar
                    value={Math.min(
                      (accountReady.usage.tasksLast24h / accountReady.limits.tasksPer24h) * 100,
                      100
                    )}
                    label="Tasks used in the last 24 hours"
                  />
                  <p className="mt-2">
                    {pluralize(accountReady.usage.tasksRemaining, 'task')} left in the last 24 hours
                  </p>
                </>
              )}
            </StatCard>
            <StatCard
              icon={<Crown aria-hidden="true" size={16} />}
              label="Your plan"
              value={premium ? 'Premium' : 'Free'}
            >
              Up to {formatBytes(accountReady.limits.maxFileBytes)} per file · history kept{' '}
              {accountReady.limits.historyDays} days
              {!premium && (
                <Link
                  href="/#premium"
                  className="mt-1 flex items-center gap-1 font-semibold text-link hover:underline"
                >
                  See Premium <ArrowRight aria-hidden="true" size={14} />
                </Link>
              )}
            </StatCard>
            <StatCard
              icon={<FileStack aria-hidden="true" size={16} />}
              label="Ready to download"
              value={accountReady.ready.length}
            >
              {accountReady.ready.length === 0
                ? 'Nothing waiting. Results stay for 2 hours.'
                : now !== null && soonest && Number.isFinite(soonest)
                  ? `The next one is deleted in ${formatRemaining(soonest - now)}.`
                  : 'Download them before they are deleted.'}
            </StatCard>
          </>
        )}
      </section>

      {/* Quick actions (FR-HIS-06) */}
      {available.length > 0 && (
        <section aria-labelledby="quick-heading">
          <h2 id="quick-heading" className="type-h4 text-ink">
            Start something new
          </h2>
          <ul className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {available.slice(0, 4).map((tool) => (
              <li key={tool.slug}>
                <Link
                  href={`/tools/${tool.slug}`}
                  className="group flex items-center gap-3 rounded-lg bg-surface p-4 shadow-e1 ring-1 ring-line transition-[box-shadow,transform] duration-200 ease-standard hover:-translate-y-0.5 hover:shadow-e3 dark:bg-raised"
                >
                  <ToolGlyph slug={tool.slug} category={tool.category} size="sm" />
                  <span className="flex-1 text-sm font-semibold text-ink">{tool.name}</span>
                  <ArrowRight
                    aria-hidden="true"
                    size={16}
                    className="text-ink-subtle transition-transform group-hover:translate-x-0.5 group-hover:text-link"
                  />
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* History (FR-HIS-01…05, 09) */}
      <section aria-labelledby="history-heading">
        <div className="flex flex-wrap items-end justify-between gap-6">
          <div>
            <h2 id="history-heading" className="type-h3 text-ink">
              History
            </h2>
            <p className="mt-1 text-sm text-ink-muted">
              Kept for {accountReady?.limits.historyDays ?? (premium ? 365 : 30)} days. Files
              themselves are deleted 2 hours after each task.
            </p>
            {history.state === 'ready' && history.data.total > 0 && (
              <Button
                variant="dangerGhost"
                size="sm"
                className="mt-2 -ml-3"
                onClick={() => setClearing('confirm')}
              >
                Clear all history
              </Button>
            )}
          </div>
          <div className="flex flex-wrap items-end gap-4">
            <label className="block">
              <span className="type-label text-ink">Tool</span>
              <select
                value={toolFilter}
                onChange={(event) => changeFilters({ tool: event.target.value })}
                className="mt-2 block h-11 w-52 rounded-md bg-surface px-3 text-sm text-ink ring-1 ring-line-strong outline-none focus-visible:ring-2 focus-visible:ring-action dark:bg-raised"
              >
                <option value="">All tools</option>
                {available.map((tool) => (
                  <option key={tool.slug} value={tool.slug}>
                    {tool.name}
                  </option>
                ))}
              </select>
            </label>
            <div className="w-full sm:w-80">
              <SegmentedControl
                label="Status"
                value={statusFilter}
                options={STATUS_FILTERS}
                onChange={(value) => changeFilters({ status: value as '' | TaskStatus })}
              />
            </div>
          </div>
        </div>

        <div className="mt-6" aria-live="polite" aria-busy={historyLoading}>
          {history.state === 'error' && history.key === historyKey ? (
            <Callout
              tone="danger"
              role="alert"
              title="We couldn’t load your history"
              action={
                <Button size="sm" variant="secondary" onClick={() => setReload((v) => v + 1)}>
                  Try again
                </Button>
              }
            >
              {history.message}
            </Callout>
          ) : history.state !== 'ready' || (historyLoading && history.data.items.length === 0) ? (
            <div className="space-y-2" aria-label="Loading history">
              {Array.from({ length: 5 }, (_, i) => (
                <div
                  key={i}
                  className="h-16 animate-pulse rounded-md bg-surface ring-1 ring-line dark:bg-raised"
                />
              ))}
            </div>
          ) : history.data.total === 0 ? (
            filtered ? (
              <div className="rounded-lg bg-surface p-10 text-center ring-1 ring-line dark:bg-raised">
                <p className="type-h4 text-ink">No tasks match these filters</p>
                <p className="mt-1 text-sm text-ink-muted">Try another tool or status.</p>
                <Button
                  className="mt-5"
                  variant="secondary"
                  size="sm"
                  onClick={() => changeFilters({ tool: '', status: '' })}
                >
                  Clear filters
                </Button>
              </div>
            ) : (
              <div className="rounded-xl bg-surface p-10 text-center shadow-e1 ring-1 ring-line dark:bg-raised">
                <span className="mx-auto grid size-14 place-items-center rounded-full bg-primary-50 text-primary-600 dark:bg-primary-950 dark:text-primary-300">
                  <HistoryIcon aria-hidden="true" size={26} />
                </span>
                <p className="mt-4 type-h4 text-ink">No tasks yet</p>
                <p className="mx-auto mt-1 max-w-md text-sm text-ink-muted">
                  When you merge, convert or compress something while signed in, it shows up here so
                  you can download it again or run it once more.
                </p>
                {available[0] && (
                  <ButtonLink
                    href={`/tools/${available[0].slug}`}
                    className="mt-6"
                    iconRight={<ArrowRight aria-hidden="true" />}
                  >
                    Try {available[0].name}
                  </ButtonLink>
                )}
              </div>
            )
          ) : (
            <div className={cn(historyLoading && 'opacity-60 transition-opacity')}>
              {/* Desktop / tablet: a real table */}
              <div className="hidden overflow-x-auto rounded-lg bg-surface shadow-e1 ring-1 ring-line lg:block dark:bg-raised">
                <table className="w-full text-left text-sm">
                  <caption className="sr-only">
                    Your tasks, newest first. Page {history.data.page} of{' '}
                    {Math.max(history.data.totalPages, 1)}.
                  </caption>
                  <thead className="bg-sunken text-ink-muted">
                    <tr>
                      <th scope="col" className="px-4 py-3 type-label">
                        Tool
                      </th>
                      <th scope="col" className="px-4 py-3 type-label">
                        Files
                      </th>
                      <th scope="col" className="px-4 py-3 type-label">
                        Status
                      </th>
                      <th scope="col" className="hidden px-4 py-3 type-label xl:table-cell">
                        Date
                      </th>
                      <th scope="col" className="px-4 py-3 type-label">
                        Available
                      </th>
                      <th scope="col" className="px-4 py-3 text-right type-label">
                        <span className="sr-only">Actions</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {history.data.items.map((task) => {
                      const status = statusOf(task);
                      const files = inputSummary(task);
                      const tool = byslug.get(task.tool);
                      return (
                        <tr key={task.id} className="transition-colors hover:bg-sunken/60">
                          <td className="px-4 py-3">
                            <span className="flex items-center gap-3">
                              <ToolGlyph
                                slug={task.tool}
                                category={tool?.category ?? 'organize'}
                                size="sm"
                              />
                              <span className="font-medium whitespace-nowrap text-ink">
                                {toolName(task.tool)}
                              </span>
                            </span>
                          </td>
                          <td className="max-w-64 px-4 py-3">
                            <p className="truncate text-ink" title={files.title}>
                              {files.title}
                            </p>
                            <p className="type-caption text-ink-subtle tabular">
                              {task.outputs[0]
                                ? `→ ${task.outputs[0].name} · ${formatBytes(task.outputs[0].sizeBytes)}`
                                : files.detail}
                            </p>
                          </td>
                          <td className="px-4 py-3">
                            <Badge tone={status.tone}>{status.label}</Badge>
                            {task.status === 'failed' && task.error && (
                              <p className="mt-1 max-w-48 truncate type-caption text-ink-subtle">
                                {task.error.message}
                              </p>
                            )}
                          </td>
                          <td className="hidden px-4 py-3 whitespace-nowrap text-ink-muted tabular xl:table-cell">
                            {dateFormat.format(new Date(task.createdAt))}
                          </td>
                          <td className="px-4 py-3 whitespace-nowrap text-ink-muted">
                            <Remaining task={task} />
                          </td>
                          <td className="px-4 py-3">
                            <Actions task={task} />
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {/* Phones and tablets: one card per task */}
              <ul className="space-y-3 lg:hidden">
                {history.data.items.map((task) => {
                  const status = statusOf(task);
                  const files = inputSummary(task);
                  const tool = byslug.get(task.tool);
                  return (
                    <li
                      key={task.id}
                      className="rounded-lg bg-surface p-4 shadow-e1 ring-1 ring-line dark:bg-raised"
                    >
                      <div className="flex items-start gap-3">
                        <ToolGlyph
                          slug={task.tool}
                          category={tool?.category ?? 'organize'}
                          size="sm"
                        />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-2">
                            <p className="font-semibold text-ink">{toolName(task.tool)}</p>
                            <Badge tone={status.tone}>{status.label}</Badge>
                          </div>
                          <p className="mt-0.5 truncate text-sm text-ink-muted">{files.title}</p>
                          <p className="mt-1 type-caption text-ink-subtle tabular">
                            {dateFormat.format(new Date(task.createdAt))}
                            {task.outputs.length > 0 && (
                              <>
                                {' · '}
                                <Remaining task={task} />
                              </>
                            )}
                          </p>
                        </div>
                      </div>
                      <div className="mt-3 border-t border-line pt-3">
                        <Actions task={task} stacked />
                      </div>
                    </li>
                  );
                })}
              </ul>

              {/* Pagination */}
              <nav
                aria-label="History pages"
                className="mt-5 flex flex-wrap items-center justify-between gap-3 text-sm text-ink-muted"
              >
                <p className="tabular" aria-live="polite">
                  Showing {(history.data.page - 1) * history.data.limit + 1}–
                  {(history.data.page - 1) * history.data.limit + history.data.items.length} of{' '}
                  {history.data.total}
                </p>
                {history.data.totalPages > 1 && (
                  <div className="flex items-center gap-2">
                    <Button
                      variant="secondary"
                      size="sm"
                      icon={<ChevronLeft aria-hidden="true" />}
                      disabled={history.data.page <= 1 || historyLoading}
                      onClick={() => setPage((value) => value - 1)}
                    >
                      Previous
                    </Button>
                    <span className="px-1 tabular">
                      Page {history.data.page} of {history.data.totalPages}
                    </span>
                    <Button
                      variant="secondary"
                      size="sm"
                      iconRight={<ChevronRight aria-hidden="true" />}
                      disabled={history.data.page >= history.data.totalPages || historyLoading}
                      onClick={() => setPage((value) => value + 1)}
                    >
                      Next
                    </Button>
                  </div>
                )}
              </nav>
            </div>
          )}
        </div>
      </section>

      <ConfirmDialog
        open={pendingDelete !== null}
        title="Delete this task?"
        description={
          pendingDelete
            ? `“${toolName(pendingDelete.tool)}” from ${dateFormat.format(new Date(pendingDelete.createdAt))} will be removed from your history${pendingDelete.outputs.length > 0 ? ', and its result file will be deleted from our servers now' : ''}. This can’t be undone.`
            : ''
        }
        confirmLabel="Delete task"
        busyLabel="Deleting…"
        busy={deleting}
        destructive
        onConfirm={confirmDelete}
        onCancel={() => setPendingDelete(null)}
      />
      <ConfirmDialog
        open={clearing !== 'idle'}
        title="Clear all history?"
        description="Every finished task is removed from your history, and any result files still on our servers are deleted now. Tasks that are still running are kept. This can’t be undone."
        confirmLabel="Clear history"
        busyLabel="Clearing…"
        busy={clearing === 'busy'}
        destructive
        onConfirm={confirmClear}
        onCancel={() => setClearing('idle')}
      />
    </div>
  );
}
