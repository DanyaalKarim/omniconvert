import { act, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ToolWorkspace } from '@/components/tool/ToolWorkspace';
import { fileOf, toolBySlug } from './fixtures';
import { renderApp } from './providers';

const uploads: { resolve: (value: unknown) => void }[] = [];
const createTask = vi.fn<(...args: unknown[]) => Promise<unknown>>();
const deleteFile = vi.fn<(id: string) => Promise<void>>(() => Promise.resolve());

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
  return renderApp(<ToolWorkspace tool={toolBySlug('merge-pdf')} related={[]} />);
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
    expect(await screen.findByText(/2 files · 4 pages · 300 B → 1 PDF/)).toBeInTheDocument();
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
    // The workspace moves focus to its heading one frame after the first files arrive.
    // Wait for that, or it can land after the focus below and swallow the key press.
    await waitFor(() =>
      expect(screen.getByRole('heading', { name: '2 files selected' })).toHaveFocus()
    );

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

describe('ToolWorkspace (Image to PDF)', () => {
  beforeEach(() => {
    uploads.length = 0;
    createTask.mockReset();
  });

  it('turns images with their rotate buttons and sends one rotation per image (FR-T02-04)', async () => {
    renderApp(<ToolWorkspace tool={toolBySlug('image-to-pdf')} related={[]} />);
    await userEvent.upload(fileInput(), [
      fileOf('a.jpg', 10, 'image/jpeg'),
      fileOf('b.jpg', 10, 'image/jpeg'),
    ]);
    await finishUploads();

    await userEvent.click(screen.getByRole('button', { name: 'Rotate a.jpg right' }));
    expect(screen.getByText('a.jpg turned 90° clockwise.')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Rotate b.jpg left' }));
    await userEvent.click(screen.getByRole('button', { name: 'Rotate b.jpg right' }));
    expect(screen.getByText('b.jpg is upright.')).toBeInTheDocument();

    createTask.mockResolvedValue({ task: { id: 't2', status: 'queued', progress: 0 } });
    await userEvent.click(screen.getByRole('button', { name: /Convert to PDF/ }));
    expect(createTask).toHaveBeenCalledWith(
      'image-to-pdf',
      ['id-a.jpg', 'id-b.jpg'],
      expect.objectContaining({ pageSize: 'a4', rotations: [90, 0] })
    );
  });

  it('leaves rotations out when every image is upright', async () => {
    renderApp(<ToolWorkspace tool={toolBySlug('image-to-pdf')} related={[]} />);
    await userEvent.upload(fileInput(), [fileOf('c.png', 10, 'image/png')]);
    await finishUploads();
    createTask.mockResolvedValue({ task: { id: 't3', status: 'queued', progress: 0 } });
    await userEvent.click(screen.getByRole('button', { name: /Convert to PDF/ }));
    expect(createTask.mock.calls[0][2]).not.toHaveProperty('rotations');
  });
});
