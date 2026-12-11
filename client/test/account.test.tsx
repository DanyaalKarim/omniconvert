import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Account, HistoryPage, Task } from '@/lib/types';
import { Dashboard } from '@/components/account/Dashboard';
import { AccountSettings } from '@/components/account/AccountSettings';
import { catalogue } from './fixtures';
import { renderApp } from './providers';
import { axeViolations } from './axe';

const router = { replace: vi.fn(), push: vi.fn() };
vi.mock('next/navigation', () => ({ useRouter: () => router }));
vi.mock('next/link', () => ({
  default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

const user = {
  id: 'u1',
  email: 'ayesha@example.com',
  name: 'Ayesha Khan',
  plan: 'free' as const,
  themePreference: 'system' as const,
  createdAt: '2026-11-02T10:00:00Z',
};
const account: Account = {
  user,
  limits: {
    maxFileBytes: 50 * 1024 * 1024,
    maxTaskBytes: 200 * 1024 * 1024,
    maxFilesPerTask: 30,
    tasksPer24h: 30,
    historyDays: 30,
  },
  usage: { tasksLast24h: 4, tasksRemaining: 26 },
};

const task = (overrides: Partial<Task>): Task => ({
  id: 't1',
  tool: 'merge-pdf',
  status: 'success',
  stage: 'finished',
  progress: 100,
  inputFiles: [
    { name: 'report.pdf', sizeKb: 120, pages: 3 },
    { name: 'appendix.pdf', sizeKb: 80, pages: 2 },
  ],
  outputs: [
    { id: 'o1', name: 'merged.pdf', mimeType: 'application/pdf', sizeBytes: 190000, pageCount: 5 },
  ],
  options: {},
  notes: [],
  error: null,
  createdAt: new Date(Date.now() - 10 * 60000).toISOString(),
  startedAt: null,
  finishedAt: null,
  expiresAt: new Date(Date.now() + 100 * 60000).toISOString(),
  ...overrides,
});

const historyCalls: Record<string, unknown>[] = [];
let historyItems: Task[] = [];
const deleteHistory = vi.fn<(id: string) => Promise<void>>(() => Promise.resolve());
const updateAccount = vi.fn((changes: Record<string, unknown>) =>
  Promise.resolve({ user: { ...user, ...changes } })
);
const deleteAccount = vi.fn<(email: string) => Promise<void>>(() => Promise.resolve());
let signedIn = true;

vi.mock('@/lib/api', async (original) => {
  const actual = await original<typeof import('@/lib/api')>();
  return {
    ...actual,
    api: {
      ...actual.api,
      me: () =>
        signedIn
          ? Promise.resolve(account)
          : Promise.reject(new actual.ApiError(401, 'UNAUTHENTICATED', 'Sign in')),
      history: (query: Record<string, unknown>): Promise<HistoryPage> => {
        historyCalls.push(query);
        let items = historyItems;
        if (query.status) items = items.filter((item) => item.status === query.status);
        if (query.tool) items = items.filter((item) => item.tool === query.tool);
        return Promise.resolve({
          items,
          page: (query.page as number) ?? 1,
          limit: (query.limit as number) ?? 20,
          total: items.length,
          totalPages: items.length === 0 ? 0 : 1,
        });
      },
      deleteHistory: (id: string) => deleteHistory(id),
      updateAccount: (changes: Record<string, unknown>) => updateAccount(changes),
      deleteAccount: (email: string) => deleteAccount(email),
      // Phase 13–14 calls made by the Plan and Security tabs.
      subscription: () =>
        Promise.resolve({ plan: 'free', billingAvailable: true, subscription: null }),
      billingPlans: () => Promise.reject(new actual.ApiError(0, 'NETWORK_ERROR', 'offline')),
      providers: () => Promise.resolve({ providers: { password: true, google: false } }),
    },
  };
});

const renderDashboard = () => renderApp(<Dashboard tools={catalogue.tools} />);

beforeEach(() => {
  signedIn = true;
  historyCalls.length = 0;
  historyItems = [
    task({ id: 't1' }),
    task({
      id: 't2',
      status: 'failed',
      outputs: [],
      expiresAt: null,
      error: { code: 'PDF_ENCRYPTED', message: '“secret.pdf” is password-protected.' },
    }),
  ];
  router.replace.mockReset();
  deleteHistory.mockClear();
  updateAccount.mockClear();
  deleteAccount.mockClear();
  document.documentElement.className = '';
  delete document.documentElement.dataset.theme;
});

describe('Dashboard (FR-HIS-01…09)', () => {
  it('greets the user and shows usage, plan and results ready', async () => {
    renderDashboard();
    expect(
      await screen.findByRole('heading', { level: 1, name: /, Ayesha$/ }, { timeout: 5000 })
    ).toBeInTheDocument();
    const usage = await screen.findByRole('region', { name: 'Your usage' });
    await within(usage).findByText('Tasks today', undefined, { timeout: 5000 });
    expect(within(usage).getByText('Tasks today')).toBeInTheDocument();
    expect(within(usage).getByText('/ 30')).toBeInTheDocument();
    expect(within(usage).getByText('26 tasks left in the last 24 hours')).toBeInTheDocument();
    expect(
      within(usage).getByText('Ready to download').closest('div')?.parentElement
    ).toHaveTextContent('1');
  });

  it('lists tasks with download, run again and delete, and has no axe violations', async () => {
    const { container } = renderDashboard();
    const table = await screen.findByRole('table', undefined, { timeout: 5000 });
    const rows = within(table).getAllByRole('row');
    expect(rows).toHaveLength(3); // header + 2 tasks
    expect(within(rows[1]).getByText('Done')).toBeInTheDocument();
    expect(within(rows[1]).getByText('report.pdf + 1 more')).toBeInTheDocument();
    expect(
      within(rows[1]).getByRole('link', { name: /Download result of Merge PDF task/ })
    ).toHaveAttribute('href', expect.stringContaining('/tasks/t1/download'));
    expect(within(rows[2]).getByText('Failed')).toBeInTheDocument();
    expect(within(rows[2]).queryByRole('link', { name: /Download/ })).toBeNull();
    expect(within(rows[2]).getByRole('link', { name: 'Run again: Merge PDF' })).toHaveAttribute(
      'href',
      '/tools/merge-pdf'
    );
    expect(screen.getByText('Showing 1–2 of 2')).toBeInTheDocument();
    expect(await axeViolations(container)).toEqual([]);
  });

  it('filters by status and tool on the server, and can clear filters', async () => {
    renderDashboard();
    await screen.findByRole('table');
    await userEvent.click(screen.getByRole('radio', { name: 'Failed' }));
    await waitFor(() =>
      expect(historyCalls.at(-1)).toMatchObject({ status: 'failed', page: 1, limit: 20 })
    );
    await userEvent.selectOptions(screen.getByLabelText('Tool'), 'image-to-pdf');
    expect(await screen.findByText('No tasks match these filters')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Clear filters' }));
    expect(await screen.findByRole('table')).toBeInTheDocument();
  });

  it('asks before deleting a task, then reloads', async () => {
    renderDashboard();
    const table = await screen.findByRole('table');
    await userEvent.click(
      within(table).getAllByRole('button', { name: /^Delete Merge PDF task/ })[0]
    );
    const dialog = await screen.findByRole('dialog', { name: 'Delete this task?' });
    expect(dialog).toHaveTextContent('result file will be deleted from our servers now');
    const before = historyCalls.length;
    await userEvent.click(within(dialog).getByRole('button', { name: 'Delete task' }));
    expect(deleteHistory).toHaveBeenCalledWith('t1');
    await waitFor(() => expect(historyCalls.length).toBeGreaterThan(before));
  });

  it('shows a helpful empty state for a new account', async () => {
    historyItems = [];
    renderDashboard();
    expect(await screen.findByText('No tasks yet')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Try Merge PDF/ })).toHaveAttribute(
      'href',
      '/tools/merge-pdf'
    );
  });

  it('sends guests to log in and back (FR-AUTH-09)', async () => {
    signedIn = false;
    renderDashboard();
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/login?next=%2Fdashboard'));
  });
});

describe('Account settings (FR-AUTH-13, FR-AUTH-14)', () => {
  it('saves the display name only when it changed', async () => {
    const { container } = renderApp(<AccountSettings />);
    const name = await screen.findByLabelText(/Display name/);
    const save = screen.getByRole('button', { name: 'Save changes' });
    expect(save).toHaveAttribute('aria-disabled', 'true');
    await userEvent.clear(name);
    await userEvent.type(name, 'Ayesha');
    await userEvent.click(save);
    expect(updateAccount).toHaveBeenCalledWith({ name: 'Ayesha' });
    expect(await screen.findByText('Saved')).toBeInTheDocument();
    expect(await axeViolations(container)).toEqual([]);
  });

  it('applies and saves the appearance choice', async () => {
    renderApp(<AccountSettings />);
    await userEvent.click(await screen.findByRole('tab', { name: 'Appearance' }));
    await userEvent.click(screen.getByRole('radio', { name: /Dark/ }));
    expect(document.documentElement).toHaveClass('dark');
    expect(updateAccount).toHaveBeenCalledWith({ themePreference: 'dark' });
    expect(await screen.findByText('Applied and saved to your account')).toBeInTheDocument();
  });

  it('moves between tabs with the arrow keys', async () => {
    renderApp(<AccountSettings />);
    const profile = await screen.findByRole('tab', { name: 'Profile' });
    profile.focus();
    await userEvent.keyboard('{ArrowDown}');
    expect(screen.getByRole('tab', { name: 'Security' })).toHaveFocus();
    expect(screen.getByRole('tab', { name: 'Security' })).toHaveAttribute('aria-selected', 'true');
  });

  it('deletes the account only after the email is typed', async () => {
    renderApp(<AccountSettings />);
    await userEvent.click(await screen.findByRole('tab', { name: 'Privacy & data' }));
    const remove = screen.getByRole('button', { name: 'Delete my account' });
    expect(remove).toHaveAttribute('aria-disabled', 'true');
    await userEvent.type(screen.getByLabelText(/to confirm/), 'wrong@example.com');
    expect(remove).toHaveAttribute('aria-disabled', 'true');
    await userEvent.clear(screen.getByLabelText(/to confirm/));
    await userEvent.type(screen.getByLabelText(/to confirm/), 'AYESHA@example.com');
    expect(remove).not.toHaveAttribute('aria-disabled');
    await userEvent.click(remove);
    expect(deleteAccount).toHaveBeenCalledWith('AYESHA@example.com');
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/'));
    expect(router.replace).not.toHaveBeenCalledWith(expect.stringContaining('/login'));
  });
});
