import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ToolWorkspace } from '@/components/tool/ToolWorkspace';
import { ToastProvider } from '@/components/ui/Toast';
import { SessionProvider } from '@/components/layout/SessionProvider';
import { fileOf, toolBySlug } from './fixtures';

const uploads: { resolve: (value: unknown) => void }[] = [];
const createTask = vi.fn((..._args: unknown[]) => Promise.resolve({} as unknown));
const deleteFile = vi.fn((_id: string) => Promise.resolve());

vi.mock('next/link', () => ({
  default: ({ href, children }: { href: string; children: React.ReactNode }) => (
    <a href={href}>{children}</a>
  ),
}));

vi.mock('@/lib/api', async (original) => {
  const actual = await original<typeof import('@/lib/api')>();
  return {
    ...actual,
    api: {
      ...actual.api,
      me: () => Promise.reject(new actual.ApiError(401, 'UNAUTHENTICATED', 'Sign in')),
      tool: () => Promise.reject(new Error('offline')),
      createTask: (...args: unknown[]) => createTask(...args),
      deleteFile: (id: string) => deleteFile(id),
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
              pageCount: 2,
              expiresAt: '',
            }),
        });
      }),
  };
});

function renderMerge() {
  return render(
    <SessionProvider>
      <ToastProvider>
        <ToolWorkspace tool={toolBySlug('merge-pdf')} related={[]} />
      </ToastProvider>
    </SessionProvider>
  );
}

/** Completes uploads as they start (a guest's first upload runs alone, then the rest). */
async function finishUploads() {
  let done = 0;
  while (done < uploads.length) {
    const batch = uploads.slice(done);
    done = uploads.length;
    await act(async () => batch.forEach((upload) => upload.resolve(null)));
  }
}

const fileInput = () => document.querySelector('input[type=file]') as HTMLInputElement;

describe('ToolWorkspace (Merge PDF)', () => {
  beforeEach(() => {
    uploads.length = 0;
    createTask.mockReset();
  });

  it('shows why refused files were not added', async () => {
    renderMerge();
    await userEvent.upload(fileInput(), [fileOf('notes.txt', 10)], { applyAccept: false });
    expect(await screen.findByText('One file was not added')).toBeInTheDocument();
    expect(screen.getAllByText(/Not a PDF file\./).length).toBeGreaterThan(0);
  });

  it('explains the disabled button until enough files are uploaded, then merges in order', async () => {
    renderMerge();
    await userEvent.upload(fileInput(), [fileOf('b.pdf', 100), fileOf('a.pdf', 200)]);

    // The first upload creates the guest session, so it goes alone.
    expect(uploads).toHaveLength(1);
    const action = screen.getByRole('button', { name: /Merge PDF/ });
    expect(action).toHaveAttribute('aria-disabled', 'true');
    expect(screen.getByText('Wait for uploads to finish', { selector: 'p' })).toBeInTheDocument();

    await finishUploads();
    expect(await screen.findByText(/2 files · 300 B → 1 PDF/)).toBeInTheDocument();
    expect(action).not.toHaveAttribute('aria-disabled');

    await userEvent.click(screen.getByRole('button', { name: 'Sort A → Z' }));
    createTask.mockResolvedValue({ task: { id: 't1', status: 'queued', progress: 0 } });
    await userEvent.click(action);
    expect(createTask).toHaveBeenCalledWith('merge-pdf', ['id-a.pdf', 'id-b.pdf'], {});
    expect(await screen.findByRole('heading', { name: 'Merging…' })).toBeInTheDocument();
  });

  it('reorders by keyboard and announces each step', async () => {
    renderMerge();
    await userEvent.upload(fileInput(), [fileOf('one.pdf', 10), fileOf('two.pdf', 10)]);
    await finishUploads();

    screen.getByRole('button', { name: /Reorder one\.pdf/ }).focus();
    await userEvent.keyboard(' ');
    expect(screen.getByText(/Picked up one\.pdf, position 1 of 2/)).toBeInTheDocument();
    await userEvent.keyboard('{ArrowRight}');
    expect(screen.getByText('one.pdf, position 2 of 2.')).toBeInTheDocument();
    await userEvent.keyboard(' ');
    const names = screen.getAllByRole('listitem').map((item) => item.textContent ?? '');
    expect(names[0]).toContain('two.pdf');
    expect(names[1]).toContain('one.pdf');
  });

  it('offers undo when a file is removed', async () => {
    renderMerge();
    await userEvent.upload(fileInput(), [fileOf('keep.pdf', 10)]);
    await finishUploads();
    await userEvent.click(screen.getByRole('button', { name: 'Remove keep.pdf' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Undo' }));
    expect(screen.getByRole('heading', { name: '1 file selected' })).toBeInTheDocument();
    expect(deleteFile).not.toHaveBeenCalled();
  });
});
