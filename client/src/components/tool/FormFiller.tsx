'use client';
/**
 * PDF Forms (T26): the form's own fields, read in the browser with pdf.js, shown as ordinary
 * labelled inputs. Only fields the user changes are sent.
 */
import { useEffect, useState } from 'react';
import { openPdf } from '@/lib/pdfPreview';

type FieldValue = string | boolean | string[];
type Field = {
  name: string;
  kind: 'text' | 'checkbox' | 'radio' | 'choice' | 'list';
  options: { value: string; label: string }[];
  multiline: boolean;
  initial: FieldValue;
};

type PdfJsField = {
  type?: string;
  value?: unknown;
  exportValues?: string;
  multiLine?: boolean;
  editable?: boolean;
  readOnly?: boolean;
  items?: { exportValue: string; displayValue: string }[];
};

function toField(name: string, widgets: PdfJsField[]): Field | null {
  const first = widgets[0];
  if (!first?.type || first.readOnly) return null;
  switch (first.type) {
    case 'text':
      return {
        name,
        kind: 'text',
        options: [],
        multiline: Boolean(first.multiLine),
        initial: String(first.value ?? ''),
      };
    case 'checkbox':
      return {
        name,
        kind: 'checkbox',
        options: [],
        multiline: false,
        initial: first.value !== 'Off' && Boolean(first.value),
      };
    case 'radiobutton':
      return {
        name,
        kind: 'radio',
        options: widgets
          .filter((w) => w.exportValues)
          .map((w) => ({ value: w.exportValues as string, label: w.exportValues as string })),
        multiline: false,
        initial: String(widgets.find((w) => w.value && w.value !== 'Off')?.value ?? ''),
      };
    case 'combobox':
    case 'listbox':
      return {
        name,
        kind: first.type === 'listbox' ? 'list' : 'choice',
        options: (first.items ?? []).map((item) => ({
          value: item.exportValue,
          label: item.displayValue,
        })),
        multiline: false,
        initial: String(first.value ?? ''),
      };
    default:
      return null;
  }
}

const inputClass =
  'mt-1 w-full rounded-md bg-surface px-3 py-2 text-sm text-ink ring-1 ring-line focus:outline-none focus:ring-2 focus:ring-focus dark:bg-sunken';

export function FormFiller({
  file,
  value,
  onChange,
}: {
  file: File;
  value: Record<string, FieldValue> | undefined;
  onChange: (value: Record<string, FieldValue>) => void;
}) {
  const [fields, setFields] = useState<Field[] | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    let close = () => {};
    void openPdf(file)
      .then(async ({ doc, close: closeDoc }) => {
        close = closeDoc;
        const objects = ((await doc.getFieldObjects()) ?? {}) as Record<string, PdfJsField[]>;
        if (cancelled) return;
        setFields(
          Object.entries(objects)
            .map(([name, widgets]) => toField(name, widgets))
            .filter((field): field is Field => field !== null)
        );
      })
      .catch(() => !cancelled && setFailed(true));
    return () => {
      cancelled = true;
      close();
    };
  }, [file]);

  const answers = value ?? {};
  const current = (field: Field) => (field.name in answers ? answers[field.name] : field.initial);
  const set = (name: string, next: FieldValue) => onChange({ ...answers, [name]: next });

  if (failed) {
    return (
      <p className="rounded-lg bg-sunken p-4 text-sm text-ink-muted" role="status">
        This PDF can’t be read here (it may be password-protected or damaged).
      </p>
    );
  }
  if (fields === null) {
    return (
      <p className="rounded-lg bg-sunken p-4 text-sm text-ink-muted" role="status">
        Reading the form…
      </p>
    );
  }
  if (fields.length === 0) {
    return (
      <p className="rounded-lg bg-sunken p-4 text-sm text-ink-muted" role="status">
        This PDF has no fillable fields. To type on it anyway, use Edit PDF.
      </p>
    );
  }

  return (
    <section
      aria-labelledby="form-heading"
      className="rounded-xl bg-surface p-5 shadow-e1 ring-1 ring-line dark:bg-raised"
    >
      <h3 id="form-heading" className="type-h4 text-ink">
        Fill in the form
      </h3>
      <p className="mt-1 text-sm text-ink-muted">
        {fields.length} field{fields.length === 1 ? '' : 's'} found. Only the ones you change are
        updated.
      </p>
      <div className="mt-5 grid gap-4 md:grid-cols-2">
        {fields.map((field, index) => {
          const id = `form-field-${index}`;
          const value = current(field);
          if (field.kind === 'checkbox') {
            return (
              <label
                key={field.name}
                className="flex items-center gap-3 text-sm text-ink md:col-span-2"
              >
                <input
                  type="checkbox"
                  checked={value === true}
                  onChange={(event) => set(field.name, event.target.checked)}
                  className="size-5"
                />
                {field.name}
              </label>
            );
          }
          if (field.kind === 'radio') {
            return (
              <fieldset key={field.name} className="md:col-span-2">
                <legend className="type-label text-ink">{field.name}</legend>
                <div className="mt-2 flex flex-wrap gap-4">
                  {field.options.map((option) => (
                    <label key={option.value} className="flex items-center gap-2 text-sm text-ink">
                      <input
                        type="radio"
                        name={id}
                        checked={value === option.value}
                        onChange={() => set(field.name, option.value)}
                      />
                      {option.label}
                    </label>
                  ))}
                </div>
              </fieldset>
            );
          }
          return (
            <div key={field.name} className={field.multiline ? 'md:col-span-2' : undefined}>
              <label htmlFor={id} className="type-label text-ink">
                {field.name}
              </label>
              {field.kind === 'choice' || field.kind === 'list' ? (
                <select
                  id={id}
                  value={String(value)}
                  onChange={(event) => set(field.name, event.target.value)}
                  className={inputClass}
                >
                  <option value="">—</option>
                  {field.options.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </select>
              ) : field.multiline ? (
                <textarea
                  id={id}
                  rows={3}
                  maxLength={5000}
                  value={String(value)}
                  onChange={(event) => set(field.name, event.target.value)}
                  className={inputClass}
                />
              ) : (
                <input
                  id={id}
                  type="text"
                  maxLength={5000}
                  value={String(value)}
                  onChange={(event) => set(field.name, event.target.value)}
                  className={inputClass}
                />
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}
