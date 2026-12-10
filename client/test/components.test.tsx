import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { Button } from '@/components/ui/Button';
import { ToolExplorer } from '@/components/home/ToolExplorer';
import { ToolSearchProvider, HeroSearch } from '@/components/home/ToolSearch';
import { UploadZone } from '@/components/tool/UploadZone';
import { catalogue } from './fixtures';
import { axeViolations } from './axe';

vi.mock('next/link', () => ({
  default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

function renderExplorer() {
  return render(
    <ToolSearchProvider>
      <HeroSearch toolCount={catalogue.tools.length} />
      <ToolExplorer catalogue={catalogue} />
    </ToolSearchProvider>
  );
}

describe('ToolExplorer', () => {
  it('lists all 32 tools with the 11 working ones first', () => {
    renderExplorer();
    const cards = within(screen.getByRole('list')).getAllByRole('link');
    expect(cards).toHaveLength(32);
    const working = [
      'merge-pdf',
      'split-pdf',
      'compress-pdf',
      'pdf-to-jpg',
      'image-to-pdf',
      'rotate-pdf',
      'protect-pdf',
      'unlock-pdf',
      'word-to-pdf',
      'powerpoint-to-pdf',
      'excel-to-pdf',
    ];
    const first = cards.slice(0, working.length).map((card) => card.getAttribute('href'));
    expect([...first].sort()).toEqual(working.map((slug) => `/tools/${slug}`).sort());
  });

  it('filters by category with a pressed toggle', async () => {
    renderExplorer();
    const chip = screen.getByRole('button', { name: 'Security' });
    await userEvent.click(chip);
    expect(chip).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: 'All' })).toHaveAttribute('aria-pressed', 'false');
    const names = within(screen.getByRole('list'))
      .getAllByRole('heading', { level: 3 })
      .map((h) => h.textContent);
    expect(names).toContain('Protect PDF');
    expect(names).not.toContain('Merge PDF');
  });

  it('searches from the hero and offers a way out when nothing matches', async () => {
    renderExplorer();
    await userEvent.type(screen.getByRole('searchbox'), 'word');
    expect(screen.getByText(/of 32 tools shown/)).toBeInTheDocument();
    await userEvent.clear(screen.getByRole('searchbox'));
    await userEvent.type(screen.getByRole('searchbox'), 'zzz');
    expect(screen.getByText('No tools match “zzz”')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Clear search' }));
    expect(screen.getAllByRole('heading', { level: 3 })).toHaveLength(32);
  });

  it('has no axe violations', async () => {
    const { container } = renderExplorer();
    expect(await axeViolations(container)).toEqual([]);
  });
});

describe('Button', () => {
  it('stays focusable and explains itself when disabled with a reason', async () => {
    const onClick = vi.fn();
    render(
      <Button disabled disabledReason="Add at least 2 PDFs" onClick={onClick}>
        Merge PDF
      </Button>
    );
    const button = screen.getByRole('button', { name: 'Merge PDF' });
    expect(button).not.toBeDisabled();
    expect(button).toHaveAttribute('aria-disabled', 'true');
    expect(button).toHaveAttribute('title', 'Add at least 2 PDFs');
    await userEvent.click(button);
    expect(onClick).not.toHaveBeenCalled();
  });

  it('shows a verb while loading', () => {
    render(
      <Button loading loadingText="Merging…">
        Merge PDF
      </Button>
    );
    expect(screen.getByRole('button')).toHaveTextContent('Merging…');
    expect(screen.getByRole('button')).toHaveAttribute('aria-busy', 'true');
  });
});

describe('UploadZone', () => {
  it('describes the limits to screen readers and is accessible', async () => {
    const onPick = vi.fn();
    const { container } = render(
      <UploadZone
        select="Select PDF files"
        drop="or drop PDFs here"
        limits="PDF · 2–20 files · up to 25.0 MB each"
        spokenLimits="Accepts PDF, 2 to 20 files, up to 25.0 MB each."
        onPick={onPick}
        onDropFiles={() => {}}
      />
    );
    const button = screen.getByRole('button', { name: /Select PDF files/ });
    expect(button).toHaveAccessibleDescription(/Accepts PDF, 2 to 20 files, up to 25.0 MB each\./);
    await userEvent.click(button);
    expect(onPick).toHaveBeenCalledOnce();
    expect(screen.getByText(/deleted automatically after 2 hours/)).toBeInTheDocument();
    expect(await axeViolations(container)).toEqual([]);
  });
});

describe('Security & privacy page (OC-UXD-001 §7.11)', () => {
  it('explains the file lifecycle in four steps and passes axe', async () => {
    const { default: SecurityPage } = await import('@/app/security/page');
    const { container } = render(<SecurityPage />);
    expect(
      screen.getByRole('heading', { level: 1, name: 'Your documents stay yours' })
    ).toBeInTheDocument();
    for (const step of [
      'Upload, encrypted',
      'Processed automatically',
      'Only you get the link',
      'Deleted within 2 hours',
    ]) {
      expect(screen.getByRole('heading', { level: 3, name: step })).toBeInTheDocument();
    }
    expect(screen.getByRole('heading', { name: 'Never used for AI' })).toBeInTheDocument();
    expect(await axeViolations(container)).toEqual([]);
  });
});
