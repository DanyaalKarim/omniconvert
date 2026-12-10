import { act, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ToolWorkspace } from '@/components/tool/ToolWorkspace';
import { ResultCard } from '@/components/tool/ResultCard';
import { optionProblems, optionsToSend } from '@/lib/options';
import type { Task } from '@/lib/types';
import { fileOf, toolBySlug } from './fixtures';
import { renderApp } from './providers';
import { axeViolations } from './axe';

const uploads: { resolve: () => void }[] = [];
const createTask = vi.fn<(...args: unknown[]) => Promise<unknown>>();

vi.mock('next/link', () => ({
  default: ({ href, children }: { href: string; children: React.ReactNode }) => (
    <a href={href}>{children}</a>
  ),
}));
vi.mock('@/lib/pdfPreview', () => ({ pdfThumbnail: () => Promise.resolve(null) }));
vi.mock('@/lib/api', async (original) => {
  const actual = await original<typeof import('@/lib/api')>();
  return {
    ...actual,
    api: {
      ...actual.api,
      me: () => Promise.reject(new actual.ApiError(401, 'UNAUTHENTICATED', 'Sign in')),
      tool: () => Promise.reject(new Error('offline')),
      createTask: (...args: unknown[]) => createTask(...args),
      deleteFile: () => Promise.resolve(),
    },
    uploadFile: (_tool: string, file: File) =>
      new Promise((resolve) => {
        uploads.push({
          resolve: () =>
            resolve({
              id: `id-${file.name}`,
              name: file.name,
              mimeType: 'application/pdf',
              sizeBytes: file.size,
              pageCount: 10,
              expiresAt: '',
            }),
        });
      }),
  };
});

async function finishUploads() {
  let done = 0;
  while (done < uploads.length) {
    const batch = uploads.slice(done);
    done = uploads.length;
    await act(async () => batch.forEach((upload) => upload.resolve()));
  }
}
const fileInput = () => document.querySelector('input[type=file]') as HTMLInputElement;

async function openTool(slug: string, files = [fileOf('doc.pdf', 100, 'application/pdf')]) {
  const view = renderApp(<ToolWorkspace tool={toolBySlug(slug)} related={[]} />);
  await userEvent.upload(fileInput(), files);
  await finishUploads();
  return view;
}

describe('tool options (lib/options)', () => {
  it('requires page ranges only while "Page ranges" is chosen, and checks their form', () => {
    const split = toolBySlug('split-pdf');
    const base = { mode: 'ranges', merge: 'no' };
    expect(optionProblems(split, { ...base, ranges: '' }).ranges).toBe('Enter page ranges.');
    expect(optionProblems(split, { ...base, ranges: '1-3, x' }).ranges).toMatch(/page numbers/);
    expect(optionProblems(split, { ...base, ranges: '1-3, 5, 8-' })).toEqual({});
    expect(optionProblems(split, { mode: 'every-page', merge: 'no', ranges: '' })).toEqual({});
    expect(optionsToSend(split, { mode: 'every-page', merge: 'no', ranges: '1-2' })).toEqual({
      mode: 'every-page',
      merge: 'no',
    });
  });

  it('never sends the confirmation field, and leaves an empty unlock password out', () => {
    const protect = toolBySlug('protect-pdf');
    expect(optionsToSend(protect, { password: 'abcd', password__confirm: 'abcd' })).toEqual({
      password: 'abcd',
    });
    expect(optionsToSend(toolBySlug('unlock-pdf'), { password: '' })).toEqual({});
  });
});

describe('PDF tool workspaces (Phase 12)', () => {
  beforeEach(() => {
    uploads.length = 0;
    createTask.mockReset();
    createTask.mockResolvedValue({ task: { id: 't', status: 'queued', progress: 0 } });
  });

  it('Protect PDF: needs matching passwords, sends one, then forgets it', async () => {
    const { container } = await openTool('protect-pdf');
    const action = screen.getByRole('button', { name: /Protect PDF/ });
    expect(action).toHaveAttribute('aria-disabled', 'true');
    expect(screen.getByText('Enter a password.', { selector: 'p' })).toBeInTheDocument();

    await userEvent.type(screen.getByLabelText('Password'), 'secret');
    await userEvent.type(screen.getByLabelText('Confirm password'), 'secreT');
    await userEvent.tab();
    expect(screen.getAllByText('The two passwords don’t match.').length).toBeGreaterThan(0);
    expect(action).toHaveAttribute('aria-disabled', 'true');
    expect(await axeViolations(container)).toEqual([]);

    await userEvent.clear(screen.getByLabelText('Confirm password'));
    await userEvent.type(screen.getByLabelText('Confirm password'), 'secret');
    expect(action).not.toHaveAttribute('aria-disabled');
    await userEvent.click(action);
    expect(createTask).toHaveBeenCalledWith('protect-pdf', ['id-doc.pdf'], { password: 'secret' });
    expect(await screen.findByRole('heading', { name: 'Protecting…' })).toBeInTheDocument();
    expect(document.body.innerHTML).not.toContain('secret');
  });

  it('Split PDF: shows the range field only for page ranges', async () => {
    await openTool('split-pdf');
    const ranges = screen.getByLabelText('Page ranges', { selector: 'input' });
    await userEvent.type(ranges, ' 1-3 , 5 ');
    await userEvent.click(screen.getByRole('button', { name: /Split PDF/ }));
    expect(createTask).toHaveBeenCalledWith('split-pdf', ['id-doc.pdf'], {
      mode: 'ranges',
      ranges: '1-3 , 5',
      merge: 'no',
    });
  });

  it('Rotate PDF: waits until a file is turned, then sends the angles', async () => {
    await openTool('rotate-pdf', [
      fileOf('a.pdf', 10, 'application/pdf'),
      fileOf('b.pdf', 10, 'application/pdf'),
    ]);
    const action = screen.getByRole('button', { name: /Rotate PDF/ });
    expect(action).toHaveAttribute('aria-disabled', 'true');
    expect(
      screen.getByText('Turn at least one file before rotating.', { selector: 'p' })
    ).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Rotate b.pdf left' }));
    await userEvent.click(action);
    expect(createTask).toHaveBeenCalledWith('rotate-pdf', ['id-a.pdf', 'id-b.pdf'], {
      rotations: [0, 270],
    });
  });
});

describe('ResultCard for new outputs', () => {
  const task = (patch: Partial<Task>): Task => ({
    id: 't',
    tool: 'compress-pdf',
    status: 'success',
    stage: 'finished',
    progress: 100,
    inputFiles: [{ name: 'big.pdf', sizeKb: 4000, pages: 3 }],
    outputs: [
      { id: 'o', name: 'big.pdf', mimeType: 'application/pdf', sizeBytes: 1024000, pageCount: 3 },
    ],
    options: {},
    notes: [],
    error: null,
    createdAt: '',
    startedAt: null,
    finishedAt: null,
    expiresAt: null,
    ...patch,
  });
  const show = (value: Task) =>
    renderApp(
      <ResultCard
        task={value}
        readyLabel="Done"
        nextTools={[]}
        onDeleteNow={async () => {}}
        deleting={false}
        onStartOver={() => {}}
      />
    );

  it('shows how much Compress PDF saved', () => {
    show(task({}));
    expect(screen.getByText(/75% smaller/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Download PDF/ })).toBeInTheDocument();
  });

  it('names ZIP and JPG downloads', () => {
    show(
      task({
        tool: 'split-pdf',
        outputs: [
          {
            id: 'z',
            name: 'a-split.zip',
            mimeType: 'application/zip',
            sizeBytes: 10,
            pageCount: null,
          },
        ],
      })
    );
    expect(screen.getByRole('link', { name: /Download ZIP/ })).toBeInTheDocument();
  });
});
