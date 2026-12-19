'use client';
/** Options panel — OC-UXD-001 §5.11: options first, then the summary, primary action pinned last. */
import { useState, type ReactNode } from 'react';
import type { Tool, ToolOption } from '@/lib/types';
import { OPTION_HELP, optionHelp, valueLabel } from '@/lib/format';
import { CONFIRM_SUFFIX, isShown, needsConfirmation } from '@/lib/options';
import { SegmentedControl } from '@/components/ui/SegmentedControl';
import { TextField } from '@/components/ui/TextField';

const NO_OPTIONS: Record<string, string> = {
  'merge-pdf':
    'No settings needed — files are combined in the order shown. Drag tiles, or use the grip handle with the keyboard, to change the order.',
  'rotate-pdf':
    'Turn each file with the rotate buttons on its tile. Every page of that file turns by the same amount.',
  'organize-pdf': 'Arrange the pages in the editor beside your file.',
  'edit-pdf': 'Change text, add pictures or draw in the editor below your file.',
  'sign-pdf': 'Create your signature and place it in the editor below your file.',
  'repair-pdf': 'No settings needed — we rebuild the file and save every page we can read.',
  'compare-pdf': 'Add the original first, then the changed version. Drag tiles to swap them.',
  'pdf-to-powerpoint': 'Each page becomes a slide picture, with its text in the speaker notes.',
  workflows: 'Build your steps in the workflow editor.',
};

export function OptionsPanel({
  tool,
  values,
  problems,
  onChange,
  summary,
  action,
  note,
}: {
  tool: Tool;
  values: Record<string, string>;
  /** Problems by field key (see lib/options); shown once the field has been left. */
  problems: Record<string, string>;
  onChange: (key: string, value: string) => void;
  summary: string;
  action: ReactNode;
  note?: ReactNode;
}) {
  // Errors appear after a field is left, never while typing the first characters (§10.2).
  const [touched, setTouched] = useState<Record<string, boolean>>({});
  const visible = tool.options.filter(
    (option) => option.type !== 'structured' && isShown(option, values)
  );
  const errorFor = (key: string) => (touched[key] ? problems[key] : undefined);

  function field(option: ToolOption) {
    // Long lists (languages) are a dropdown; a handful of values are a segmented control.
    if (option.type === 'choice' && option.values.length > 5) {
      const help = optionHelp(tool.slug, option.key);
      return (
        <div key={option.key}>
          <label htmlFor={`option-${option.key}`} className="type-label text-ink">
            {option.label}
          </label>
          <select
            id={`option-${option.key}`}
            value={values[option.key] ?? option.default}
            onChange={(event) => onChange(option.key, event.target.value)}
            aria-describedby={help ? `help-${option.key}` : undefined}
            className="mt-1.5 h-12 w-full rounded-sm border border-line-strong bg-surface px-3 text-base text-ink focus:border-action focus:ring-4 focus:ring-primary-200 focus:outline-none dark:bg-sunken dark:focus:ring-primary-500/25"
          >
            {option.values.map((value) => (
              <option key={value} value={value}>
                {valueLabel(option.key, value)}
              </option>
            ))}
          </select>
          {help && (
            <p id={`help-${option.key}`} className="mt-2 type-caption text-ink-subtle">
              {help}
            </p>
          )}
        </div>
      );
    }
    if (option.type === 'choice') {
      return (
        <div key={option.key}>
          <SegmentedControl
            label={option.label}
            value={values[option.key] ?? option.default}
            onChange={(value) => onChange(option.key, value)}
            describedBy={optionHelp(tool.slug, option.key) ? `help-${option.key}` : undefined}
            options={option.values.map((value) => ({
              value,
              label: valueLabel(option.key, value),
            }))}
          />
          {optionHelp(tool.slug, option.key) && (
            <p id={`help-${option.key}`} className="mt-2 type-caption text-ink-subtle">
              {optionHelp(tool.slug, option.key)}
            </p>
          )}
        </div>
      );
    }

    const leave = (key: string) => () => setTouched((current) => ({ ...current, [key]: true }));
    if (option.type === 'text') {
      return (
        <div key={option.key} onBlur={leave(option.key)}>
          <TextField
            label={option.label}
            type="text"
            name={option.key}
            autoComplete="off"
            spellCheck={false}
            placeholder={OPTION_HELP[`${option.key}.placeholder`]}
            value={values[option.key] ?? ''}
            onChange={(value) => onChange(option.key, value)}
            hint={optionHelp(tool.slug, option.key) ?? option.hint}
            error={errorFor(option.key)}
          />
        </div>
      );
    }

    const confirm = needsConfirmation(tool, option);
    const confirmKey = option.key + CONFIRM_SUFFIX;
    return (
      <div key={option.key} className="space-y-4">
        <div onBlur={leave(option.key)}>
          <TextField
            label={option.label}
            type="password"
            name={option.key}
            autoComplete={confirm ? 'new-password' : 'off'}
            optional={!option.required}
            value={values[option.key] ?? ''}
            onChange={(value) => onChange(option.key, value)}
            hint={OPTION_HELP[`${tool.slug}.${option.key}`]}
            error={errorFor(option.key)}
          />
        </div>
        {confirm && (
          <div onBlur={leave(confirmKey)}>
            <TextField
              label={`Confirm ${option.label.toLowerCase()}`}
              type="password"
              name={confirmKey}
              autoComplete="new-password"
              value={values[confirmKey] ?? ''}
              onChange={(value) => onChange(confirmKey, value)}
              error={errorFor(confirmKey)}
            />
          </div>
        )}
      </div>
    );
  }

  return (
    <aside
      aria-label={`${tool.name} options`}
      className="flex flex-col rounded-xl bg-surface shadow-e2 ring-1 ring-line hairline-top lg:sticky lg:top-24 dark:bg-raised"
    >
      <div className="border-b border-line px-6 py-5">
        <h2 className="type-h4 text-ink">{tool.name}</h2>
      </div>
      <form className="space-y-6 px-6 py-6" noValidate onSubmit={(event) => event.preventDefault()}>
        {visible.length === 0 ? (
          <p className="text-sm text-ink-muted">
            {NO_OPTIONS[tool.slug] ?? 'No settings needed — your files are ready to go.'}
          </p>
        ) : (
          visible.map(field)
        )}
        {note}
      </form>
      <div className="mt-auto space-y-3 border-t border-line bg-sunken/60 px-6 py-5 dark:bg-sunken/40">
        <p className="text-sm font-medium text-ink-muted tabular" aria-live="polite">
          {summary}
        </p>
        {action}
      </div>
    </aside>
  );
}
