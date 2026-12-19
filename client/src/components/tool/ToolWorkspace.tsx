'use client';
/**
 * The tool flow — OC-UXD-001 §6 (journey) and §7.2–7.5:
 *   select → workspace (upload, arrange, options) → processing → result (or failure).
 * Uploads start as soon as files are added, so pressing the main button only starts the task.
 */
import Link from 'next/link';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ArrowRight, Camera, CircleAlert, RotateCcw, Trash2 } from 'lucide-react';
import type { Task, Tool, ToolLimits } from '@/lib/types';
import { ApiError, api, uploadFile } from '@/lib/api';
import {
  initialValues,
  optionProblems,
  optionsToSend,
  structuredOptions,
  structuredProblem,
} from '@/lib/options';
import { pdfThumbnail } from '@/lib/pdfPreview';
import { copyFor } from '@/lib/toolCopy';
import {
  acceptAttribute,
  limitsLine,
  limitsSpoken,
  validateFiles,
  type Rejection,
} from '@/lib/validation';
import { formatBytes, pluralize } from '@/lib/format';
import { Button } from '@/components/ui/Button';
import { Callout } from '@/components/ui/Callout';
import { useToast } from '@/components/ui/Toast';
import { useSession } from '@/components/layout/SessionProvider';
import { FileGrid, type WorkspaceFile } from './FileGrid';
import { OptionsPanel } from './OptionsPanel';
import { PageDropTarget, UploadZone, useFilePicker } from './UploadZone';
import { ProcessingCard } from './ProcessingCard';
import { ResultCard } from './ResultCard';
import { PageEditor } from './PageEditor';
import { PageOrganizer, type PageEntry } from './PageOrganizer';
import { FormFiller } from './FormFiller';
import { SignatureEditor } from './SignatureEditor';
import {
  WorkflowBuilder,
  workflowProblem,
  workflowToSend,
  type WorkflowStep,
} from './WorkflowBuilder';
import { CloudImport } from './CloudImport';

type Phase =
  | { name: 'edit' }
  | { name: 'processing'; task: Task | null }
  | { name: 'result'; task: Task }
  | { name: 'failed'; message: string; code: string }
  | { name: 'deleted' };

const UPLOAD_CONCURRENCY = 3;
const IMAGE_PREVIEW = /\.(jpe?g|png|webp)$/i;
const PDF_FILE = /\.pdf$/i;
let keySeed = 0;

function move<T>(list: T[], from: number, to: number): T[] {
  const next = [...list];
  const [item] = next.splice(from, 1);
  next.splice(to, 0, item);
  return next;
}

/** Tools whose text goes to an outside service: said before the user starts (privacy). */
const OUTSIDE_SERVICE: Record<string, string> = {
  'ai-summarizer':
    'The text of your PDF is sent to our AI service to write the summary, for this task only. It is not kept there or used to train AI.',
  'translate-pdf':
    'The text of your PDF is sent to our translation service, for this task only. It is not kept there or used to train AI.',
};

export function ToolWorkspace({ tool, related }: { tool: Tool; related: Tool[] }) {
  const copy = copyFor(tool.slug, tool.name);
  const { user, loading: sessionLoading } = useSession();
  const { push } = useToast();

  const [limits, setLimits] = useState<ToolLimits>(tool.limits as ToolLimits);
  /** The plan this visitor still needs for the tool, said before they do any work. */
  const [planNeeded, setPlanNeeded] = useState<'free' | 'premium' | null>(null);
  const [items, setItems] = useState<WorkspaceFile[]>([]);
  const [rejections, setRejections] = useState<Rejection[]>([]);
  const [values, setValues] = useState<Record<string, string>>(() => initialValues(tool));
  const [phase, setPhase] = useState<Phase>({ name: 'edit' });
  /** Settings made in the on-page editors (areas, placed text, page order, answers, steps). */
  const [structured, setStructured] = useState<Record<string, unknown>>({});
  const editorOption = structuredOptions(tool)[0] ?? null;
  const setStructuredValue = (key: string, value: unknown) =>
    setStructured((current) => ({ ...current, [key]: value }));
  const cameraInput = useRef<HTMLInputElement>(null);
  const rotatable = (tool.fileOptions ?? []).some((option) => option.key === 'rotations');
  const [startError, setStartError] = useState<string | null>(null);
  // A plan limit was the reason: offer the way past it (FR-PLN-02), not just the refusal.
  const [limitHit, setLimitHit] = useState(false);
  const [starting, setStarting] = useState(false);
  const [busy, setBusy] = useState(false);

  const queue = useRef<string[]>([]);
  const active = useRef(0);
  /**
   * A guest's first upload creates their guest session (cookie). Parallel first uploads would
   * each create a different session and own their files separately, so the first one goes alone.
   */
  const sessionReady = useRef(false);
  const pumpRef = useRef<() => void>(() => {});
  const itemsRef = useRef(items);
  useLayoutEffect(() => {
    itemsRef.current = items;
  }, [items]);
  /** Id of the task being watched; clearing it stops the watch loop. */
  const watching = useRef<string | null>(null);
  const workspaceHeading = useRef<HTMLHeadingElement>(null);

  // Limits depend on who is using the tool (guest / free / premium): ask the API with cookies.
  useEffect(() => {
    if (sessionLoading) return;
    let cancelled = false;
    api
      .tool(tool.slug)
      .then(({ tool: personal }) => {
        if (cancelled) return;
        if (personal.limits) setLimits(personal.limits);
        setPlanNeeded(
          personal.canUse || personal.minPlan === 'guest' ? null : (personal.minPlan ?? null)
        );
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [tool.slug, user, sessionLoading]);

  const update = useCallback((key: string, patch: Partial<WorkspaceFile>) => {
    setItems((current) => current.map((item) => (item.key === key ? { ...item, ...patch } : item)));
  }, []);

  /** Up to UPLOAD_CONCURRENCY workers, each taking files from the queue until it is empty. */
  const pump = useCallback(() => {
    const worker = async () => {
      while (queue.current.length > 0) {
        const key = queue.current.shift() as string;
        const item = itemsRef.current.find((candidate) => candidate.key === key);
        if (!item) continue;
        try {
          const file = await uploadFile(tool.slug, item.file, (fraction) =>
            update(key, { progress: fraction })
          );
          update(key, {
            status: 'ready',
            progress: 1,
            remoteId: file.id,
            pageCount: file.pageCount,
          });
          if (!sessionReady.current) {
            sessionReady.current = true;
            pumpRef.current();
          }
        } catch (error) {
          const apiError = error as ApiError;
          const detail = Array.isArray(apiError.details)
            ? (apiError.details[0] as { message?: string } | undefined)?.message
            : null;
          update(key, { status: 'error', error: detail ?? apiError.message });
        }
      }
      active.current -= 1;
    };
    // Decide how many workers to start before starting any: each one takes a file at once.
    const limit = sessionReady.current || user ? UPLOAD_CONCURRENCY : 1;
    const toStart = Math.min(limit - active.current, queue.current.length);
    for (let i = 0; i < toStart; i += 1) {
      active.current += 1;
      void worker();
    }
  }, [tool.slug, update, user]);
  useLayoutEffect(() => {
    pumpRef.current = pump;
  }, [pump]);

  const addFiles = useCallback(
    (files: File[]) => {
      const counted = itemsRef.current.filter((item) => item.status !== 'error');
      const { accepted, rejected } = validateFiles(files, {
        accepts: tool.accepts,
        limits,
        existingCount: counted.length,
        existingBytes: counted.reduce((sum, item) => sum + item.file.size, 0),
      });
      setRejections(rejected);
      if (rejected.length > 0 && accepted.length === 0) {
        push({
          tone: 'error',
          title:
            rejected.length === 1
              ? 'That file can’t be added'
              : `${rejected.length} files can’t be added`,
          message: rejected[0].reason,
        });
      }
      if (accepted.length === 0) return;
      const wasEmpty = itemsRef.current.length === 0;
      const fresh: WorkspaceFile[] = accepted.map((file) => ({
        key: `f${++keySeed}`,
        file,
        status: 'uploading',
        progress: 0,
        previewUrl: IMAGE_PREVIEW.test(file.name) ? URL.createObjectURL(file) : undefined,
      }));
      itemsRef.current = [...itemsRef.current, ...fresh];
      setItems(itemsRef.current);
      queue.current.push(...fresh.map((item) => item.key));
      pump();
      // Real first-page previews for PDFs, drawn locally while the upload runs (FR-CORE-11).
      for (const item of fresh) {
        if (!PDF_FILE.test(item.file.name)) continue;
        void pdfThumbnail(item.file).then((url) => {
          if (!url) return;
          if (itemsRef.current.some((other) => other.key === item.key)) {
            update(item.key, { previewUrl: url });
          } else {
            URL.revokeObjectURL(url); // removed before the preview was ready
          }
        });
      }
      setStartError(null);
      if (wasEmpty) requestAnimationFrame(() => workspaceHeading.current?.focus());
    },
    [tool.accepts, limits, pump, push, update]
  );

  const picker = useFilePicker(acceptAttribute(tool.accepts), limits.maxFiles > 1, addFiles);

  function removeItem(key: string) {
    const index = items.findIndex((item) => item.key === key);
    const item = items[index];
    if (!item) return;
    queue.current = queue.current.filter((queued) => queued !== key);
    setItems((current) => current.filter((other) => other.key !== key));
    // Page edits belong to the first file: start them again if that file goes.
    if (index === 0 && editorOption && editorOption.editor !== 'workflow') setStructured({});
    if (item.status === 'error') {
      if (item.previewUrl) URL.revokeObjectURL(item.previewUrl);
      return;
    }
    // Undo instead of "are you sure?" (OC-UXD-001 §10.2): delete on the server only once the toast goes.
    push({
      tone: 'info',
      title: `Removed ${item.file.name}`,
      action: {
        label: 'Undo',
        onClick: () =>
          setItems((current) => {
            const next = [...current];
            next.splice(Math.min(index, next.length), 0, item);
            return next;
          }),
      },
      onExpire: () => {
        if (item.remoteId) void api.deleteFile(item.remoteId).catch(() => {});
        if (item.previewUrl) URL.revokeObjectURL(item.previewUrl);
      },
    });
  }

  function retryItem(key: string) {
    update(key, { status: 'uploading', progress: 0, error: undefined });
    queue.current.push(key);
    pump();
  }

  const stopPolling = () => {
    watching.current = null;
  };
  useEffect(() => stopPolling, []);

  /** Watches a task until it finishes (polling, quick at first, then every 2 s). */
  const watch = useCallback(async (taskId: string) => {
    watching.current = taskId;
    let failures = 0;
    for (let attempt = 0; ; attempt += 1) {
      await new Promise((resolve) => setTimeout(resolve, attempt < 10 ? 800 : 2000));
      if (watching.current !== taskId) return;
      try {
        const { task } = await api.task(taskId);
        if (watching.current !== taskId) return;
        failures = 0;
        if (task.status === 'success') {
          setPhase({ name: 'result', task });
          requestAnimationFrame(() => document.getElementById('result-heading')?.focus());
          return;
        }
        if (task.status === 'failed') {
          setPhase({
            name: 'failed',
            code: task.error?.code ?? 'TASK_FAILED',
            message: task.error?.message ?? 'Something went wrong while processing your files.',
          });
          return;
        }
        if (task.status === 'cancelled' || task.status === 'expired') {
          setPhase({ name: 'edit' });
          return;
        }
        setPhase({ name: 'processing', task });
      } catch (error) {
        failures += 1;
        if (failures > 15) {
          setPhase({ name: 'failed', code: 'NETWORK_ERROR', message: (error as Error).message });
          return;
        }
      }
    }
  }, []);

  async function start() {
    setStarting(true);
    setStartError(null);
    try {
      const fileIds = items.map((item) => item.remoteId as string);
      const options = optionsToSend(tool, values);
      for (const option of structuredOptions(tool)) {
        const value = structured[option.key];
        if (value === undefined || (Array.isArray(value) && value.length === 0)) continue;
        options[option.key] =
          option.editor === 'workflow' ? workflowToSend(value as WorkflowStep[]) : value;
      }
      if (rotatable && items.some((item) => (item.rotation ?? 0) !== 0)) {
        options.rotations = items.map((item) => item.rotation ?? 0);
      }
      const { task } = await api.createTask(tool.slug, fileIds, options);
      // Passwords are not kept once the task has them (FR-T07-04).
      setValues((current) => {
        const next = { ...current };
        for (const option of tool.options) {
          if (option.type === 'secret') next[option.key] = '';
        }
        for (const key of Object.keys(next)) if (key.endsWith('__confirm')) next[key] = '';
        return next;
      });
      setPhase({ name: 'processing', task });
      window.scrollTo({ top: 0, behavior: 'smooth' });
      void watch(task.id);
    } catch (error) {
      setStartError((error as ApiError).message);
      setLimitHit((error as ApiError).code === 'PLAN_LIMIT_EXCEEDED');
    } finally {
      setStarting(false);
    }
  }

  async function cancelTask() {
    if (phase.name !== 'processing' || !phase.task) return;
    setBusy(true);
    try {
      await api.deleteTask(phase.task.id);
      stopPolling();
      setPhase({ name: 'edit' });
      push({ tone: 'info', title: 'Cancelled', message: 'Nothing was processed.' });
    } catch (error) {
      push({ tone: 'warning', title: 'Already processing', message: (error as ApiError).message });
    } finally {
      setBusy(false);
    }
  }

  function startOver() {
    stopPolling();
    for (const item of itemsRef.current) if (item.previewUrl) URL.revokeObjectURL(item.previewUrl);
    itemsRef.current = [];
    queue.current = [];
    setItems([]);
    setRejections([]);
    setStartError(null);
    setStructured({});
    setPhase({ name: 'edit' });
  }

  async function deleteNow() {
    if (phase.name !== 'result') return;
    setBusy(true);
    try {
      await api.deleteTask(phase.task.id);
      setPhase({ name: 'deleted' });
      push({ tone: 'success', title: 'Files deleted', message: 'Nothing is left on our servers.' });
    } catch (error) {
      push({
        tone: 'error',
        title: 'Could not delete files',
        message: (error as ApiError).message,
      });
    } finally {
      setBusy(false);
    }
  }

  // Leaving mid-upload or mid-task loses the work: ask first (error prevention, §10.2).
  const working = items.some((item) => item.status === 'uploading') || phase.name === 'processing';
  useEffect(() => {
    if (!working) return;
    const onBeforeUnload = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [working]);

  const ready = items.filter((item) => item.status === 'ready');
  const uploading = items.filter((item) => item.status === 'uploading').length;
  const failed = items.filter((item) => item.status === 'error').length;
  const totalBytes = ready.reduce((sum, item) => sum + item.file.size, 0);
  const totalPages = ready.every((item) => item.pageCount)
    ? ready.reduce((sum, item) => sum + (item.pageCount ?? 0), 0)
    : 0;

  const problems = optionProblems(tool, values);
  const editorProblem =
    editorOption?.editor === 'workflow'
      ? workflowProblem(
          (structured.steps as WorkflowStep[] | undefined) ?? [],
          tool.workflowSteps ?? [],
          ready.length
        )
      : structuredProblem(tool, values, structured);
  const firstProblem = Object.values(problems)[0] ?? editorProblem;
  const unchanged =
    tool.requireChange && !items.some((item) => (item.rotation ?? 0) !== 0)
      ? tool.requireChange.message
      : null;

  // FR-CORE-16: the main button explains why it cannot be used yet.
  const disabledReason =
    items.length === 0
      ? `Add ${copy.noun} first`
      : failed > 0
        ? 'Remove or retry the files that could not be added'
        : uploading > 0
          ? 'Wait for uploads to finish'
          : ready.length < limits.minFiles
            ? `Add at least ${limits.minFiles} ${limits.minFiles === 1 ? copy.nounOne : copy.noun}`
            : (unchanged ?? firstProblem);

  const summary =
    items.length === 0
      ? 'No files yet'
      : `${pluralize(items.length, 'file')}${totalPages > 0 ? ` · ${pluralize(totalPages, 'page')}` : ''} · ${formatBytes(totalBytes)} → ${copy.outputLabel}`;

  const usageLine = user ? (
    <>
      Signed in · {user.plan === 'premium' ? 'Premium' : 'Free'} plan · up to{' '}
      {formatBytes(limits.maxFileBytes)} per file
    </>
  ) : (
    <>
      Using as guest · 10 free tasks a day ·{' '}
      <Link href="/register" className="font-semibold text-link underline-offset-4 hover:underline">
        Sign up for more
      </Link>
    </>
  );

  if (phase.name === 'processing') {
    const progress = phase.task?.progress ?? null;
    const stage = !phase.task ? 0 : progress !== null && progress >= 90 ? 2 : 1;
    return (
      <ProcessingCard
        busyLabel={copy.busy}
        stage={stage}
        progress={phase.task?.status === 'queued' ? null : progress}
        fileSummary={summary}
        onCancel={phase.task?.status === 'queued' ? cancelTask : undefined}
        cancelling={busy}
      />
    );
  }

  if (phase.name === 'result') {
    return (
      <ResultCard
        task={phase.task}
        readyLabel={copy.ready}
        nextTools={related}
        onDeleteNow={deleteNow}
        deleting={busy}
        onStartOver={startOver}
      />
    );
  }

  if (phase.name === 'deleted') {
    return (
      <section className="mx-auto max-w-[640px] rounded-xl bg-surface p-10 text-center shadow-e2 ring-1 ring-line animate-rise dark:bg-raised">
        <span className="mx-auto grid size-16 place-items-center rounded-full bg-success-bg text-success-fg">
          <Trash2 aria-hidden="true" size={28} />
        </span>
        <h2 className="mt-5 type-h3 text-ink">Your files are gone</h2>
        <p className="mt-2 text-ink-muted">
          Uploads and results were removed from our servers just now.
        </p>
        <Button
          className="mt-8"
          variant="primary"
          icon={<RotateCcw aria-hidden="true" />}
          onClick={startOver}
        >
          Start over
        </Button>
      </section>
    );
  }

  if (phase.name === 'failed') {
    return (
      <section
        aria-labelledby="failed-heading"
        className="mx-auto max-w-[640px] rounded-xl bg-surface p-8 shadow-e2 ring-1 ring-line animate-rise md:p-10 dark:bg-raised"
      >
        <span className="grid size-14 place-items-center rounded-full bg-danger-bg text-danger-fg">
          <CircleAlert aria-hidden="true" size={28} />
        </span>
        <h2 id="failed-heading" className="mt-5 type-h3 text-ink">
          We couldn’t finish this one
        </h2>
        <p className="mt-2 text-ink-muted" role="alert">
          {phase.message}
        </p>
        <p className="mt-1 type-caption text-ink-subtle">Reference: {phase.code}</p>
        <div className="mt-8 flex flex-wrap gap-3">
          <Button
            onClick={() => setPhase({ name: 'edit' })}
            icon={<ArrowRight aria-hidden="true" />}
          >
            Back to my files
          </Button>
          <Button variant="secondary" onClick={startOver}>
            Start over
          </Button>
        </div>
      </section>
    );
  }

  const rejectionCallout = rejections.length > 0 && (
    <Callout
      tone="danger"
      role="alert"
      title={
        rejections.length === 1
          ? 'One file was not added'
          : `${rejections.length} files were not added`
      }
      className="mx-auto mt-6 w-full max-w-[760px]"
      action={
        <Button variant="ghost" size="sm" onClick={() => setRejections([])}>
          Dismiss
        </Button>
      }
    >
      <ul className="space-y-0.5">
        {rejections.map((rejection, index) => (
          <li key={`${rejection.name}-${index}`}>
            <span className="font-medium text-ink">{rejection.name}</span> — {rejection.reason}
          </li>
        ))}
      </ul>
    </Callout>
  );

  const dropOverlay = (
    <PageDropTarget
      enabled
      onFiles={addFiles}
      label={(count) =>
        count > 0 ? `Drop to upload ${pluralize(count, 'file')}` : 'Drop to upload'
      }
    />
  );

  const extraSources = (
    <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
      {tool.slug === 'scan-to-pdf' && (
        <>
          <input
            ref={cameraInput}
            type="file"
            accept="image/*"
            capture="environment"
            className="sr-only"
            tabIndex={-1}
            aria-hidden="true"
            onChange={(event) => {
              const files = Array.from(event.target.files ?? []);
              event.target.value = '';
              if (files.length) addFiles(files);
            }}
          />
          <Button
            variant="secondary"
            size="sm"
            icon={<Camera aria-hidden="true" />}
            onClick={() => cameraInput.current?.click()}
          >
            Take a photo
          </Button>
        </>
      )}
      <CloudImport
        extensions={tool.accepts.flatMap((type) => type.extensions)}
        mimeTypes={tool.accepts.map((type) => type.mimeType)}
        multiple={limits.maxFiles > 1}
        onFiles={addFiles}
      />
    </div>
  );

  const firstReady = items[0]?.status === 'ready' ? items[0] : null;
  const planNotice = planNeeded && (
    <p
      role="status"
      className="mx-auto mb-6 max-w-[640px] rounded-lg bg-warning-bg px-4 py-3 text-center text-sm text-warning-fg"
    >
      {planNeeded === 'premium' ? (
        <>
          This tool is part of Premium. <Link href="/pricing">See plans</Link>
        </>
      ) : (
        <>
          You need a free account to use this tool. <Link href="/login">Log in</Link> or{' '}
          <Link href="/register">sign up</Link> first, so your work is not lost.
        </>
      )}
    </p>
  );

  const editor = editorOption && (
    <div className="mt-8">
      {editorOption.editor === 'workflow' ? (
        <WorkflowBuilder
          tool={tool}
          value={structured.steps as WorkflowStep[] | undefined}
          onChange={(steps) => setStructuredValue('steps', steps)}
        />
      ) : !firstReady ? (
        <p className="rounded-lg bg-sunken p-4 text-sm text-ink-muted" role="status">
          The editor opens when the upload finishes.
        </p>
      ) : editorOption.editor === 'pages' ? (
        <PageOrganizer
          key={firstReady.key}
          file={firstReady.file}
          value={structured.pages as PageEntry[] | undefined}
          onChange={(pages) => setStructuredValue('pages', pages)}
        />
      ) : editorOption.editor === 'sign' ? (
        <SignatureEditor
          key={firstReady.key}
          file={firstReady.file}
          pageCount={firstReady.pageCount ?? null}
          value={structured.signature}
          onChange={(signature) => setStructuredValue('signature', signature)}
        />
      ) : editorOption.editor === 'form' ? (
        <FormFiller
          key={firstReady.key}
          file={firstReady.file}
          value={structured.fields as Record<string, string | boolean | string[]> | undefined}
          onChange={(fields) => setStructuredValue('fields', fields)}
        />
      ) : (
        <PageEditor
          key={firstReady.key}
          mode={editorOption.editor as 'edit' | 'redact' | 'crop'}
          file={firstReady.file}
          pageCount={firstReady.pageCount ?? null}
          value={structured[editorOption.key]}
          onChange={(value) => setStructuredValue(editorOption.key, value)}
        />
      )}
    </div>
  );

  if (items.length === 0) {
    return (
      <>
        {picker.element}
        {dropOverlay}
        {planNotice}
        <UploadZone
          select={copy.select}
          drop={copy.drop}
          limits={limitsLine(tool.accepts, limits)}
          spokenLimits={limitsSpoken(tool.accepts, limits)}
          onPick={picker.open}
          onDropFiles={addFiles}
        />
        {extraSources}
        {rejectionCallout}
        <p className="mt-6 text-center text-sm text-ink-muted">{usageLine}</p>
      </>
    );
  }

  const canAddMore = items.length < limits.maxFiles;
  return (
    <>
      {picker.element}
      {dropOverlay}
      {planNotice}
      <div className="grid items-start gap-8 lg:grid-cols-[minmax(0,1fr)_360px]">
        <section aria-labelledby="workspace-heading">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <h2
                id="workspace-heading"
                ref={workspaceHeading}
                tabIndex={-1}
                className="type-h3 text-ink outline-none"
              >
                {pluralize(items.length, 'file')} selected
              </h2>
              <p className="mt-1 text-sm text-ink-muted">
                {uploading > 0
                  ? `Uploading ${pluralize(uploading, 'file')}…`
                  : limits.maxFiles > 1
                    ? (copy.workspaceHint ??
                      (rotatable
                        ? 'Drag to change the order. Turn any image with its rotate buttons.'
                        : 'Drag to change the order. Files are combined from first to last.'))
                    : (copy.workspaceHint ?? 'Ready when you are.')}
              </p>
            </div>
            {items.length > 1 && copy.combines && (
              <Button
                variant="ghost"
                size="sm"
                onClick={() =>
                  setItems((current) =>
                    [...current].sort((a, b) =>
                      a.file.name.localeCompare(b.file.name, undefined, { numeric: true })
                    )
                  )
                }
              >
                Sort A → Z
              </Button>
            )}
          </div>
          {rejectionCallout}
          <div className="mt-6">
            <FileGrid
              items={items}
              ordered={Boolean(copy.combines) && limits.maxFiles > 1}
              canAddMore={canAddMore}
              onAdd={picker.open}
              onRemove={removeItem}
              onRetry={retryItem}
              onMove={(from, to) => setItems((current) => move(current, from, to))}
              addLabel={`Add more ${copy.noun}`}
              rotatable={rotatable}
              onRotate={(key, rotation) => update(key, { rotation })}
            />
          </div>
          {canAddMore && extraSources}
          {editor}
          <p className="mt-6 text-sm text-ink-muted">{usageLine}</p>
        </section>

        <OptionsPanel
          tool={tool}
          values={values}
          problems={problems}
          onChange={(key, value) => setValues((current) => ({ ...current, [key]: value }))}
          summary={summary}
          note={
            startError ? (
              <Callout tone="danger" role="alert" title="Couldn’t start">
                {startError}
                {limitHit && user?.plan !== 'premium' && (
                  <>
                    {' '}
                    <Link
                      href={user ? '/pricing' : '/register?next=/pricing'}
                      className="font-semibold underline underline-offset-2"
                    >
                      {user ? 'See Premium limits' : 'Create a free account for higher limits'}
                    </Link>
                  </>
                )}
              </Callout>
            ) : (
              OUTSIDE_SERVICE[tool.slug] && (
                <Callout tone="info" title="Sent to an outside service">
                  {OUTSIDE_SERVICE[tool.slug]}{' '}
                  <Link
                    href="/security#outside-services-heading"
                    className="font-semibold underline underline-offset-2"
                  >
                    How we handle it
                  </Link>
                </Callout>
              )
            )
          }
          action={
            <>
              <Button
                variant="hero"
                size="lg"
                className="w-full"
                onClick={start}
                loading={starting}
                loadingText="Starting…"
                disabled={disabledReason !== null}
                disabledReason={disabledReason ?? undefined}
                iconRight={<ArrowRight aria-hidden="true" />}
              >
                {copy.action}
              </Button>
              {disabledReason && (
                <p className="text-center type-caption text-ink-subtle" aria-live="polite">
                  {disabledReason}
                </p>
              )}
            </>
          }
        />
      </div>
    </>
  );
}
