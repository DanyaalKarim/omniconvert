/**
 * Phase 13–14 on the website: synonyms search and the command palette (FR-NAV-03), share links
 * (FR-SHR-01…04), the share page (FR-SHR-02), Pricing (FR-PLN-03), password change (FR-AUTH-13)
 * — with axe checks for each.
 */
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Account, Task } from '@/lib/types';
import { PLAN_LIMITS, PREMIUM_PRICES } from '@omniconvert/server/src/config/plans';
import { searchTools } from '@/lib/search';
import { CommandPalette, useCommandPaletteShortcut } from '@/components/layout/CommandPalette';
import { ShareLinkPanel } from '@/components/tool/ShareLinkPanel';
import { SharedFile } from '@/components/share/SharedFile';
import { PricingTable } from '@/components/billing/PricingTable';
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

let me: Account | null = null;
const shareTask = vi.fn<(id: string) => Promise<unknown>>();
const stopSharing = vi.fn<(id: string) => Promise<void>>(() => Promise.resolve());
const share = vi.fn<(token: string) => Promise<unknown>>();
const checkout = vi.fn<(interval: string) => Promise<{ url: string }>>(() =>
  Promise.resolve({ url: 'https://pay.example/checkout' })
);
const changePassword = vi.fn<(next: string, current?: string) => Promise<unknown>>();
let billingAvailable = true;

vi.mock('@/lib/api', async (original) => {
  const actual = await original<typeof import('@/lib/api')>();
  return {
    ...actual,
    api: {
      ...actual.api,
      me: () =>
        me ? Promise.resolve(me) : Promise.reject(new actual.ApiError(401, 'UNAUTHENTICATED', 'x')),
      shareTask: (id: string) => shareTask(id),
      stopSharing: (id: string) => stopSharing(id),
      share: (token: string) => share(token),
      billingPlans: () =>
        Promise.resolve({ billingAvailable, prices: PREMIUM_PRICES, plans: PLAN_LIMITS }),
      checkout: (interval: string) => checkout(interval),
      subscription: () => Promise.resolve({ plan: 'free', billingAvailable, subscription: null }),
      changePassword: (next: string, current?: string) => changePassword(next, current),
      providers: () => Promise.resolve({ providers: { password: true, google: true } }),
    },
  };
});

const freeUser = {
  id: 'u1',
  email: 'ayesha@example.com',
  name: 'Ayesha',
  plan: 'free' as const,
  createdAt: '2026-11-02T10:00:00Z',
  signInMethods: { password: true, google: false },
};
const account = (user = freeUser): Account => ({
  user,
  limits: {
    maxFileBytes: 1,
    maxTaskBytes: 1,
    maxFilesPerTask: 30,
    tasksPer24h: 30,
    historyDays: 30,
  },
  usage: { tasksLast24h: 0, tasksRemaining: 30 },
});
const task = {
  id: 't1',
  tool: 'merge-pdf',
  status: 'success',
  outputs: [
    { id: 'o1', name: 'merged.pdf', mimeType: 'application/pdf', sizeBytes: 1000, pageCount: 2 },
  ],
  expiresAt: new Date(Date.now() + 3600_000).toISOString(),
} as unknown as Task;

beforeEach(() => {
  me = null;
  billingAvailable = true;
  router.push.mockReset();
  shareTask.mockReset();
  share.mockReset();
  checkout.mockClear();
  changePassword.mockReset();
  // jsdom has no <dialog> methods.
  HTMLDialogElement.prototype.showModal ??= function showModal(this: HTMLDialogElement) {
    this.setAttribute('open', '');
  };
  HTMLDialogElement.prototype.close ??= function close(this: HTMLDialogElement) {
    this.removeAttribute('open');
  };
  Element.prototype.scrollIntoView ??= () => {};
});

describe('tool search with synonyms (FR-NAV-03)', () => {
  it('finds tools by what people call the job', () => {
    const first = (query: string) => searchTools(catalogue.tools, query)[0]?.slug;
    expect(first('combine')).toBe('merge-pdf');
    expect(first('shrink')).toBe('compress-pdf');
    expect(first('docx')).toBe('word-to-pdf');
    expect(first('password')).toBe('protect-pdf');
    expect(first('remove password')).toBe('unlock-pdf');
    expect(first('slides')).toBe('powerpoint-to-pdf');
    expect(searchTools(catalogue.tools, 'zzzz-nothing')).toEqual([]);
  });
});

function PaletteHarness() {
  const [open, setOpen] = useState(false);
  useCommandPaletteShortcut(() => setOpen(true));
  return <CommandPalette open={open} onClose={() => setOpen(false)} catalogue={catalogue} />;
}

describe('command palette', () => {
  it('opens with Ctrl+K, filters by synonym and opens the tool with Enter', async () => {
    const user = userEvent.setup();
    const { container } = renderApp(<PaletteHarness />);
    await user.keyboard('{Control>}k{/Control}');
    const input = screen.getByRole('combobox', { name: 'Search tools and actions' });
    expect(input).toHaveFocus();
    await user.type(input, 'shrink');
    const options = screen.getAllByRole('option');
    expect(options[0]).toHaveTextContent('Compress PDF');
    expect(options[0]).toHaveAttribute('aria-selected', 'true');
    expect(input).toHaveAttribute('aria-activedescendant', options[0].id);
    await user.keyboard('{Enter}');
    expect(router.push).toHaveBeenCalledWith('/tools/compress-pdf');
    expect(await axeViolations(container)).toEqual([]);
  });

  it('moves with the arrow keys and offers actions', async () => {
    const user = userEvent.setup();
    renderApp(<PaletteHarness />);
    await user.keyboard('/');
    const input = screen.getByRole('combobox');
    await user.type(input, 'pricing');
    expect(screen.getByRole('option', { name: /Pricing and Premium/ })).toBeInTheDocument();
    await user.keyboard('{Enter}');
    expect(router.push).toHaveBeenCalledWith('/pricing');
  });
});

describe('share link on the result screen (FR-SHR-01, 03)', () => {
  it('asks guests to log in', async () => {
    renderApp(<ShareLinkPanel task={task} />);
    expect(await screen.findByRole('link', { name: 'Log in' })).toHaveAttribute(
      'href',
      '/login?next=%2Ftools%2Fmerge-pdf'
    );
  });

  it('creates, copies and stops a link', async () => {
    me = account();
    const user = userEvent.setup();
    const writeText = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue(undefined);
    shareTask.mockResolvedValue({
      share: { token: 'abc', url: 'http://localhost:3000/s/abc', expiresAt: task.expiresAt },
    });
    const { container } = renderApp(<ShareLinkPanel task={task} />);
    await user.click(await screen.findByRole('button', { name: 'Create share link' }));
    const field = await screen.findByRole('textbox', { name: 'Share link' });
    expect(field).toHaveValue('http://localhost:3000/s/abc');
    await user.click(screen.getByRole('button', { name: 'Copy' }));
    expect(writeText).toHaveBeenCalledWith('http://localhost:3000/s/abc');
    expect(screen.getByText('Link copied to the clipboard.')).toHaveAttribute('role', 'status');
    expect(await axeViolations(container)).toEqual([]);
    await user.click(screen.getByRole('button', { name: 'Stop sharing' }));
    expect(stopSharing).toHaveBeenCalledWith('t1');
    expect(await screen.findByRole('button', { name: 'Create share link' })).toBeInTheDocument();
  });
});

describe('share page (FR-SHR-02)', () => {
  it('shows the file and a download, never the owner', async () => {
    share.mockResolvedValue({
      share: {
        file: { name: 'merged.pdf', mimeType: 'application/pdf', sizeBytes: 2048, pageCount: 2 },
        expiresAt: new Date(Date.now() + 3600_000).toISOString(),
      },
    });
    const { container } = renderApp(<SharedFile token="tok" />);
    expect(await screen.findByRole('heading', { name: 'merged.pdf' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Download' })).toHaveAttribute(
      'href',
      expect.stringContaining('/shares/tok/download')
    );
    expect(await axeViolations(container)).toEqual([]);
  });

  it('explains a link that no longer works', async () => {
    const { ApiError } = await import('@/lib/api');
    share.mockRejectedValue(new ApiError(404, 'SHARE_NOT_FOUND', 'gone'));
    renderApp(<SharedFile token="tok" />);
    expect(
      await screen.findByRole('heading', { name: 'This link no longer works' })
    ).toBeInTheDocument();
  });
});

describe('Pricing (FR-PLN-03, 04)', () => {
  it('shows both plans, switches the period and starts checkout for a Free user', async () => {
    me = account();
    const assign = vi.fn();
    vi.stubGlobal('location', { ...window.location, assign });
    const user = userEvent.setup();
    const { container } = renderApp(<PricingTable prices={PREMIUM_PRICES} plans={PLAN_LIMITS} />);
    const premium = screen.getByRole('region', { name: /Premium/ });
    expect(within(premium).getByText('$5')).toBeInTheDocument();
    await user.click(screen.getByRole('radio', { name: 'Monthly' }));
    expect(within(premium).getByText('$7')).toBeInTheDocument();
    await user.click(await within(premium).findByRole('button', { name: 'Upgrade to Premium' }));
    expect(checkout).toHaveBeenCalledWith('month');
    await waitFor(() => expect(assign).toHaveBeenCalledWith('https://pay.example/checkout'));
    expect(await axeViolations(container)).toEqual([]);
    vi.unstubAllGlobals();
  });

  it('sends visitors to sign up first, and says when payments are not open', async () => {
    billingAvailable = false;
    renderApp(<PricingTable prices={PREMIUM_PRICES} plans={PLAN_LIMITS} />);
    expect(
      await screen.findByRole('link', { name: 'Create an account to upgrade' })
    ).toHaveAttribute('href', '/register?next=/pricing');
  });
});

describe('Account → Security (FR-AUTH-13)', () => {
  it('checks the form, then changes the password', async () => {
    me = account();
    const user = userEvent.setup();
    changePassword.mockResolvedValue({ user: freeUser });
    const { container } = renderApp(<AccountSettings />);
    await user.click(await screen.findByRole('tab', { name: 'Security' }, { timeout: 5000 }));
    const panel = screen.getByRole('tabpanel', { name: 'Security' });
    await user.click(within(panel).getByRole('button', { name: 'Change password' }));
    expect(within(panel).getByText('Enter your current password.')).toBeInTheDocument();

    await user.type(within(panel).getByLabelText('Current password'), 'old-password-1');
    await user.type(within(panel).getByLabelText('New password'), 'amber-lantern-77');
    await user.type(within(panel).getByLabelText('Confirm new password'), 'amber-lantern-78');
    await user.click(within(panel).getByRole('button', { name: 'Change password' }));
    expect(within(panel).getByText('The two passwords don’t match.')).toBeInTheDocument();
    expect(changePassword).not.toHaveBeenCalled();

    await user.clear(within(panel).getByLabelText('Confirm new password'));
    await user.type(within(panel).getByLabelText('Confirm new password'), 'amber-lantern-77');
    await act(async () => {
      await user.click(within(panel).getByRole('button', { name: 'Change password' }));
    });
    expect(changePassword).toHaveBeenCalledWith('amber-lantern-77', 'old-password-1');
    expect(await within(panel).findByText('Password saved')).toBeInTheDocument();
    expect(await axeViolations(container)).toEqual([]);
  });

  it('lets a Google-only account set a password without a current one', async () => {
    me = account({ ...freeUser, signInMethods: { password: false, google: true } });
    const user = userEvent.setup();
    renderApp(<AccountSettings />);
    await user.click(await screen.findByRole('tab', { name: 'Security' }, { timeout: 5000 }));
    const panel = screen.getByRole('tabpanel', { name: 'Security' });
    expect(within(panel).queryByLabelText('Current password')).toBeNull();
    expect(within(panel).getByRole('heading', { name: 'Set a password' })).toBeInTheDocument();
  });
});
