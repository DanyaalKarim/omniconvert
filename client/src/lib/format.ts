/** Formatting rules from OC-UXD-001 §12.4: one decimal and units, plain-language times. */

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '—';
  if (bytes < 1024) return `${bytes} B`;
  const units = ['KB', 'MB', 'GB'];
  let value = bytes / 1024;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return `${value >= 100 || unit === 0 ? Math.round(value) : value.toFixed(1)} ${units[unit]}`;
}

/** "1 h 52 min", "8 min", "less than a minute" */
export function formatRemaining(ms: number): string {
  if (ms <= 0) return 'now';
  const minutes = Math.floor(ms / 60000);
  if (minutes < 1) return 'less than a minute';
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (hours === 0) return `${rest} min`;
  return rest === 0 ? `${hours} h` : `${hours} h ${rest} min`;
}

export function pluralize(count: number, one: string, many = `${one}s`): string {
  return `${count} ${count === 1 ? one : many}`;
}

/** "PDF", "JPG, PNG or WEBP" */
export function joinLabels(labels: string[]): string {
  if (labels.length <= 1) return labels[0] ?? '';
  return `${labels.slice(0, -1).join(', ')} or ${labels.at(-1)}`;
}

/** Middle-truncation keeps the extension visible: "Annual-rep…final.pdf" (§5.5). */
export function middleTruncate(name: string, max = 28): string {
  if (name.length <= max) return name;
  const keepEnd = Math.min(12, Math.floor(max / 2));
  return `${name.slice(0, max - keepEnd - 1)}…${name.slice(-keepEnd)}`;
}

/** Human labels for option values sent by the API. */
export const OPTION_VALUE_LABELS: Record<string, string> = {
  a4: 'A4',
  letter: 'US Letter',
  fit: 'Fit to image',
  portrait: 'Portrait',
  landscape: 'Landscape',
  none: 'None',
  small: 'Small',
  large: 'Large',
};

export const OPTION_HELP: Record<string, string> = {
  pageSize:
    'The paper size of each page. "Fit to image" makes each page exactly the size of its image.',
  orientation: 'Portrait pages are taller than wide; landscape pages are wider than tall.',
  margin: 'White space around each image: small is 10 mm, large is 20 mm.',
};
