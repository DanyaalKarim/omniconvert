import { act, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { CATALOGUE } from '@omniconvert/server/src/config/catalogue';
import { describeTool } from '@omniconvert/server/src/controllers/toolController';
import { ToolWorkspace } from '@/components/tool/ToolWorkspace';
import { ResultCard } from '@/components/tool/ResultCard';
import {
  WorkflowBuilder,
  workflowProblem,
  workflowToSend,
  type WorkflowStep,
} from '@/components/tool/WorkflowBuilder';
import { optionsToSend, structuredProblem } from '@/lib/options';
import { optionHelp, valueLabel } from '@/lib/format';
import type { Task, Tool } from '@/lib/types';
import { fileOf } from './fixtures';
import { renderApp } from './providers';
import { axeViolations } from './axe';

const uploads: { resolve: () => void }[] = [];
const createTask = vi.fn<(...args: unknown[]) => Promise<unknown>>();

vi.mock('next/link', () => ({
  default: ({ href, children }: { href: string; children: React.ReactNode }) => (
    <a href={href}>{children}</a>
  ),
}));
vi.mock('@/lib/pdfPreview', () => ({
  pdfThumbnail: () => Promise.resolve(null),
  openPdf: () => Promise.reject(new Error('no pdf.js in tests')),
  renderPdfPage: () => Promise.resolve(null),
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
              pageCount: 3,
              expiresAt: '',
            }),
        });
      }),
  };
});

/** Tools as a Premium user sees them, so every tool has limits. */
const premiumTool = (slug: string): Tool =>
  describeTool(
    CATALOGUE.find((entry) => entry.slug === slug),
    'premium'
  );

async function finishUploads() {
  let done = 0;
  while (done < uploads.length) {
    const batch = uploads.slice(done);
    done = uploads.length;
    await act(async () => batch.forEach((upload) => upload.resolve()));
  }
}

async function openTool(slug: string, names = ['doc.pdf']) {
  const view = renderApp(<ToolWorkspace tool={premiumTool(slug)} related={[]} />);
  const input = document.querySelector('input[type=file]') as HTMLInputElement;
  await userEvent.upload(
    input,
    names.map((name) => fileOf(name, 100, 'application/pdf'))
  );
  await finishUploads();
  return view;
}

describe('editor settings (lib/options)', () => {
  it('asks for the editor before starting, and leaves editor values out of plain options', () => {
    const edit = premiumTool('edit-pdf');
    expect(structuredProblem(edit, {}, {})).toBe('Add text or a box on a page first');
    expect(structuredProblem(edit, {}, { edits: [] })).toBe('Add text or a box on a page first');
    expect(structuredProblem(edit, {}, { edits: [{ type: 'text' }] })).toBeNull();
    expect(optionsToSend(edit, {})).toEqual({});
  });

  it('Redact needs areas or words, either is enough', () => {
    const redact = premiumTool('redact-pdf');
    expect(structuredProblem(redact, { terms: '' }, {})).toBe(
      'Mark at least one area or enter a word to find.'
    );
    expect(structuredProblem(redact, { terms: 'Jane' }, {})).toBeNull();
    expect(structuredProblem(redact, { terms: '' }, { regions: [{ page: 1 }] })).toBeNull();
  });

  it('labels and explains values per tool, not only by name', () => {
    expect(valueLabel('merge', 'yes')).toBe('One PDF');
    expect(valueLabel('flatten', 'yes')).toBe('Lock answers');
    expect(valueLabel('pageBreaks', 'no')).toBe('No marks');
    expect(optionHelp('pdf-to-word', 'mode')).toMatch(/Editable text/);
    expect(optionHelp('split-pdf', 'mode')).toMatch(/pages and ranges/);
  });
});

describe('workflows (T29)', () => {
  const workflows = premiumTool('workflows');
  const rules = workflows.workflowSteps ?? [];

  it('explains what is wrong with the steps', () => {
    expect(workflowProblem([], rules, 2)).toBe('Add at least one step');
    expect(workflowProblem([{ tool: 'merge-pdf', options: {} }], rules, 1)).toBe(
      'Add at least 2 PDFs to start with Merge'
    );
    expect(
      workflowProblem(
        [
          { tool: 'pdf-to-jpg', options: {} },
          { tool: 'compress-pdf', options: {} },
        ],
        rules,
        1
      )
    ).toMatch(/must be the last step/);
    expect(workflowProblem([{ tool: 'watermark-pdf', options: { text: '' } }], rules, 1)).toBe(
      'Step 1: enter watermark text'
    );
    expect(
      workflowProblem(
        [
          { tool: 'merge-pdf', options: {} },
          { tool: 'compress-pdf', options: { level: 'extreme' } },
        ],
        rules,
        2
      )
    ).toBeNull();
    expect(
      workflowToSend([
        { tool: 'watermark-pdf', options: { text: ' DRAFT ', layout: 'center', start: '' } },
      ])
    ).toEqual([{ tool: 'watermark-pdf', options: { text: 'DRAFT', layout: 'center' } }]);
  });

  it('builds steps with only the tools allowed in each position, accessibly', async () => {
    const onChange = vi.fn();
    const { container, rerender } = renderApp(
      <WorkflowBuilder tool={workflows} value={[]} onChange={onChange} />
    );
    await userEvent.click(screen.getByRole('button', { name: 'Add a step' }));
    expect(onChange).toHaveBeenLastCalledWith([
      { tool: 'compress-pdf', options: { level: 'recommended' } },
    ]);

    const steps: WorkflowStep[] = [
      { tool: 'compress-pdf', options: { level: 'recommended' } },
      { tool: 'page-numbers', options: {} },
    ];
    rerender(<WorkflowBuilder tool={workflows} value={steps} onChange={onChange} />);
    const second = screen.getByLabelText('Step 2');
    // Merge can only be first; tools that give other files can only be last (step 2 is last).
    expect(within(second).getByRole('option', { name: /Merge PDF/ })).toBeDisabled();
    expect(within(second).getByRole('option', { name: /PDF to JPG/ })).not.toBeDisabled();
    const first = screen.getByLabelText('Step 1');
    expect(within(first).getByRole('option', { name: /PDF to JPG/ })).toBeDisabled();
    expect(await axeViolations(container)).toEqual([]);
  });

  it('runs a workflow from the workspace with the steps it was given', async () => {
    createTask.mockResolvedValue({ task: { id: 't', status: 'queued', progress: 0 } });
    await openTool('workflows', ['a.pdf', 'b.pdf']);
    const action = screen.getByRole('button', { name: /Run workflow/ });
    expect(action).toHaveAttribute('aria-disabled', 'true');
    await userEvent.click(screen.getByRole('button', { name: 'Add a step' }));
    expect(action).not.toHaveAttribute('aria-disabled', 'true');
    await userEvent.click(action);
    expect(createTask).toHaveBeenCalledWith('workflows', ['id-a.pdf', 'id-b.pdf'], {
      steps: [{ tool: 'compress-pdf', options: { level: 'recommended' } }],
    });
  });
});

describe('Redact in the workspace (T25)', () => {
  beforeEach(() => {
    uploads.length = 0;
    createTask.mockReset();
    createTask.mockResolvedValue({ task: { id: 't', status: 'queued', progress: 0 } });
  });

  it('can start with search words alone, and says when the page cannot be shown', async () => {
    const { container } = await openTool('redact-pdf');
    expect(await screen.findByText(/can’t be shown here/)).toBeInTheDocument();
    const action = screen.getByRole('button', { name: /Redact PDF/ });
    expect(action).toHaveAttribute('aria-disabled', 'true');
    await userEvent.type(screen.getByLabelText('Words to find'), 'Jane Doe, 4111');
    expect(action).not.toHaveAttribute('aria-disabled', 'true');
    expect(await axeViolations(container)).toEqual([]);
    await userEvent.click(action);
    expect(createTask).toHaveBeenCalledWith('redact-pdf', ['id-doc.pdf'], {
      terms: 'Jane Doe, 4111',
    });
  });
});

describe('result notes', () => {
  it('groups a tool’s report and marks best-effort conversions', () => {
    const task = {
      id: 't',
      tool: 'pdf-to-word',
      status: 'success',
      stage: 'finished',
      progress: 100,
      inputFiles: [],
      outputs: [
        {
          id: 'o',
          name: 'report.docx',
          mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
          sizeBytes: 2048,
          pageCount: null,
        },
      ],
      options: {},
      notes: [
        { code: 'BEST_EFFORT', message: 'Headings were detected from the layout.' },
        { code: 'BEST_EFFORT', message: 'Page 2 was scanned, so it is a picture.' },
      ],
      error: null,
      createdAt: '',
      startedAt: '',
      finishedAt: '',
      expiresAt: new Date(Date.now() + 3600_000).toISOString(),
    } as Task;
    renderApp(
      <ResultCard
        task={task}
        readyLabel="Your Word document is ready"
        nextTools={[]}
        onDeleteNow={async () => {}}
        deleting={false}
        onStartOver={() => {}}
      />
    );
    expect(screen.getByText('Best-effort conversion')).toBeInTheDocument();
    expect(screen.getAllByRole('listitem')).toHaveLength(2);
    expect(screen.getByRole('link', { name: /Download Word/ })).toBeInTheDocument();
  });
});
