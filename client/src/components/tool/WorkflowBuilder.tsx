'use client';
/**
 * Workflows (T29): a list of tools run one after another on the same files, e.g.
 * Merge → Compress → Page numbers → PDF/A. Only tools allowed in that position are offered:
 * Merge first, tools that give PDFs anywhere, tools that give other files (JPG, Word…) last.
 */
import { ArrowDown, ArrowUp, Plus, Trash2 } from 'lucide-react';
import type { ChoiceOption, TextOption, Tool, WorkflowStepTool } from '@/lib/types';
import { valueLabel } from '@/lib/format';
import { Button } from '@/components/ui/Button';

export type WorkflowStep = { tool: string; options: Record<string, string> };

const MAX_STEPS = 8;
const control =
  'mt-1 w-full rounded-md bg-surface px-2.5 py-1.5 text-sm text-ink ring-1 ring-line focus:outline-none focus:ring-2 focus:ring-focus dark:bg-sunken';

/** Whether `slug` may stand at position `index` of a list of `length` steps. */
export function allowedAt(rule: WorkflowStepTool, index: number, length: number) {
  if (rule.position === 'first') return index === 0;
  if (rule.position === 'last') return index === length - 1;
  return true;
}

/** Problems in plain words, or null when the workflow can run. */
export function workflowProblem(
  steps: WorkflowStep[],
  rules: WorkflowStepTool[],
  fileCount: number
): string | null {
  if (steps.length === 0) return 'Add at least one step';
  for (const [index, step] of steps.entries()) {
    const rule = rules.find((candidate) => candidate.slug === step.tool);
    if (!rule) return `Choose a tool for step ${index + 1}`;
    if (!allowedAt(rule, index, steps.length)) {
      return rule.position === 'first'
        ? `${rule.name} can only be the first step`
        : `${rule.name} gives files that aren’t PDFs, so it must be the last step`;
    }
    if (step.tool === 'merge-pdf' && fileCount < 2)
      return 'Add at least 2 PDFs to start with Merge';
    for (const option of rule.options) {
      if (option.type !== 'text') continue;
      const value = step.options[option.key]?.trim() ?? '';
      const needed =
        option.required ||
        (option.requiredWhen &&
          step.options[option.requiredWhen.option] === option.requiredWhen.value);
      if (needed && !value) return `Step ${index + 1}: enter ${option.label.toLowerCase()}`;
      if (value && !new RegExp(option.pattern).test(value))
        return `Step ${index + 1}: ${option.hint ?? 'check the ' + option.label.toLowerCase()}`;
    }
  }
  return null;
}

const defaults = (rule: WorkflowStepTool) =>
  Object.fromEntries(
    rule.options
      .filter((o): o is ChoiceOption => o.type === 'choice')
      .map((o) => [o.key, o.default])
  );

export function WorkflowBuilder({
  tool,
  value,
  onChange,
}: {
  tool: Tool;
  value: WorkflowStep[] | undefined;
  onChange: (value: WorkflowStep[]) => void;
}) {
  const rules = tool.workflowSteps ?? [];
  const steps = value ?? [];
  const ruleFor = (slug: string) => rules.find((rule) => rule.slug === slug);

  function setStep(index: number, next: WorkflowStep) {
    onChange(steps.map((step, i) => (i === index ? next : step)));
  }
  function moveStep(index: number, to: number) {
    const next = [...steps];
    const [step] = next.splice(index, 1);
    next.splice(to, 0, step);
    onChange(next);
  }
  function addStep() {
    const first = rules.find((rule) => rule.position === 'any') ?? rules[0];
    onChange([...steps, { tool: first.slug, options: defaults(first) }]);
    requestAnimationFrame(() => document.getElementById(`workflow-step-${steps.length}`)?.focus());
  }

  return (
    <section
      aria-labelledby="workflow-heading"
      className="rounded-xl bg-surface p-5 shadow-e1 ring-1 ring-line dark:bg-raised"
    >
      <h3 id="workflow-heading" className="type-h4 text-ink">
        Build your workflow
      </h3>
      <p className="mt-1 text-sm text-ink-muted">
        Each step works on what the step before it produced. Up to {MAX_STEPS} steps.
      </p>
      <ol className="mt-5 space-y-3">
        {steps.map((step, index) => {
          const rule = ruleFor(step.tool);
          return (
            <li key={index} className="rounded-lg p-4 ring-1 ring-line">
              <div className="flex flex-wrap items-end gap-3">
                <span
                  className="grid size-8 shrink-0 place-items-center rounded-full bg-action/10 text-sm font-semibold text-brand tabular"
                  aria-hidden="true"
                >
                  {index + 1}
                </span>
                <div className="min-w-[200px] flex-1">
                  <label htmlFor={`workflow-step-${index}`} className="type-label text-ink">
                    Step {index + 1}
                  </label>
                  <select
                    id={`workflow-step-${index}`}
                    value={step.tool}
                    onChange={(event) => {
                      const next = ruleFor(event.target.value);
                      if (next) setStep(index, { tool: next.slug, options: defaults(next) });
                    }}
                    className={control}
                  >
                    {rules.map((candidate) => (
                      <option
                        key={candidate.slug}
                        value={candidate.slug}
                        disabled={!allowedAt(candidate, index, Math.max(steps.length, index + 1))}
                      >
                        {candidate.name}
                        {candidate.position === 'first'
                          ? ' (first step only)'
                          : candidate.position === 'last'
                            ? ' (last step only)'
                            : ''}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="flex gap-1">
                  <Button
                    variant="ghost"
                    size="sm"
                    aria-label={`Move step ${index + 1} up`}
                    icon={<ArrowUp aria-hidden="true" />}
                    disabled={index === 0}
                    onClick={() => moveStep(index, index - 1)}
                  />
                  <Button
                    variant="ghost"
                    size="sm"
                    aria-label={`Move step ${index + 1} down`}
                    icon={<ArrowDown aria-hidden="true" />}
                    disabled={index === steps.length - 1}
                    onClick={() => moveStep(index, index + 1)}
                  />
                  <Button
                    variant="ghost"
                    size="sm"
                    aria-label={`Remove step ${index + 1}`}
                    icon={<Trash2 aria-hidden="true" />}
                    onClick={() => onChange(steps.filter((_, i) => i !== index))}
                  />
                </div>
              </div>
              {rule && rule.options.length > 0 && (
                <div className="mt-3 grid gap-3 sm:grid-cols-2">
                  {rule.options.map((option) =>
                    option.type === 'choice' ? (
                      <label key={option.key} className="block text-sm text-ink-muted">
                        {option.label}
                        <select
                          value={step.options[option.key] ?? option.default}
                          onChange={(event) =>
                            setStep(index, {
                              ...step,
                              options: { ...step.options, [option.key]: event.target.value },
                            })
                          }
                          className={control}
                        >
                          {option.values.map((v) => (
                            <option key={v} value={v}>
                              {valueLabel(option.key, v)}
                            </option>
                          ))}
                        </select>
                      </label>
                    ) : option.type === 'text' ? (
                      <label key={option.key} className="block text-sm text-ink-muted">
                        {option.label}
                        <input
                          type="text"
                          maxLength={(option as TextOption).maxLength}
                          value={step.options[option.key] ?? ''}
                          onChange={(event) =>
                            setStep(index, {
                              ...step,
                              options: { ...step.options, [option.key]: event.target.value },
                            })
                          }
                          className={control}
                        />
                      </label>
                    ) : null
                  )}
                </div>
              )}
            </li>
          );
        })}
      </ol>
      <Button
        className="mt-4"
        variant="secondary"
        size="sm"
        icon={<Plus aria-hidden="true" />}
        disabled={steps.length >= MAX_STEPS || rules.length === 0}
        onClick={addStep}
      >
        Add a step
      </Button>
    </section>
  );
}

/** What is sent: text options trimmed and empty ones left out. */
export function workflowToSend(steps: WorkflowStep[]) {
  return steps.map((step) => ({
    tool: step.tool,
    options: Object.fromEntries(
      Object.entries(step.options)
        .map(([key, value]) => [key, value.trim()])
        .filter(([, value]) => value !== '')
    ),
  }));
}
