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
  print: 'As printed',
  'fit-sheet': 'Each sheet on one page',
  ranges: 'Page ranges',
  'every-page': 'Every page',
  'merge.no': 'Separate PDFs',
  'merge.yes': 'One PDF',
  no: 'No',
  yes: 'Yes',
  // Phase 16–19 tools
  editable: 'Editable text',
  exact: 'Exact look',
  'per-page': 'One per page',
  single: 'One sheet',
  needed: 'Scanned pages',
  all: 'All pages',
  eng: 'English',
  '1b': 'PDF/A-1b',
  '2b': 'PDF/A-2b',
  '3b': 'PDF/A-3b',
  'bottom-center': 'Bottom centre',
  'bottom-right': 'Bottom right',
  'bottom-left': 'Bottom left',
  'top-center': 'Top centre',
  'top-right': 'Top right',
  'top-left': 'Top left',
  n: '1',
  'page-n': 'Page 1',
  'n-of-total': '1 of 9',
  medium: 'Medium',
  number: 'Number it',
  skip: 'Skip it',
  center: 'Centre',
  tiled: 'Tiled',
  diagonal: 'Diagonal',
  horizontal: 'Straight',
  light: 'Light',
  strong: 'Strong',
  grey: 'Grey',
  red: 'Red',
  blue: 'Blue',
  first: 'First page only',
  color: 'Colour',
  grayscale: 'Greyscale',
  bw: 'Black & white',
  auto: 'Auto',
  'flatten.yes': 'Lock answers',
  'flatten.no': 'Keep editable',
  'pageBreaks.yes': 'Mark breaks',
  'pageBreaks.no': 'No marks',
  'enhance.none': 'Off',
  'apply.all': 'Every page',
  less: 'Less',
  recommended: 'Recommended',
  extreme: 'Extreme',
  normal: 'Normal',
  high: 'High',
  // Sign, AI Summarizer, Translate
  'digital.yes': 'Add certificate',
  'digital.no': 'Picture only',
  'length.short': 'Short',
  'length.medium': 'Medium',
  'length.detailed': 'Detailed',
  'language.same': 'Same as the document',
  pdf: 'PDF',
  docx: 'Word',
  markdown: 'Markdown',
  en: 'English',
  es: 'Spanish',
  fr: 'French',
  de: 'German',
  it: 'Italian',
  pt: 'Portuguese',
  nl: 'Dutch',
  pl: 'Polish',
  sv: 'Swedish',
  ru: 'Russian',
  uk: 'Ukrainian',
  tr: 'Turkish',
  ar: 'Arabic',
  fa: 'Persian',
  ur: 'Urdu',
  hi: 'Hindi',
  bn: 'Bengali',
  id: 'Indonesian',
  zh: 'Chinese (Simplified)',
  ja: 'Japanese',
  ko: 'Korean',
};

/** A value's label, preferring one written for that option ("merge.yes"). */
export const valueLabel = (key: string, value: string) =>
  OPTION_VALUE_LABELS[`${key}.${value}`] ?? OPTION_VALUE_LABELS[value] ?? value;

/** Help under an option, preferring one written for that tool ("pdf-to-word.mode"). */
export const optionHelp = (slug: string, key: string): string | undefined =>
  OPTION_HELP[`${slug}.${key}`] ?? OPTION_HELP[key];

export const OPTION_HELP: Record<string, string> = {
  pageSize:
    'The paper size of each page. "Fit to image" makes each page exactly the size of its image.',
  orientation: 'Portrait pages are taller than wide; landscape pages are wider than tall.',
  margin: 'White space around each image: small is 10 mm, large is 20 mm.',
  layout:
    '"As printed" keeps the print areas and page breaks set in the file. "Each sheet on one page" fits every sheet onto a single page.',
  mode: 'Choose pages and ranges to keep, or make one PDF from every page.',
  merge: 'Each range becomes its own PDF, or all the chosen pages go into one PDF.',
  'ranges.placeholder': 'e.g. 1-3, 5, 8-',
  level:
    'Recommended keeps photos sharp on screen. Extreme makes the smallest file; Less keeps the most detail. Text always stays sharp.',
  quality: 'Normal is 150 dpi, good for screens. High is 300 dpi, good for printing.',
  'protect-pdf.password':
    'At least 4 characters. Anyone opening the PDF will need it. We never store it.',
  'unlock-pdf.password': 'Only needed if the PDF asks for a password to open.',
  'pdf-to-word.mode':
    'Editable text rebuilds paragraphs, headings and tables you can change. Exact look keeps every page as a picture.',
  'pdf-to-excel.sheets': 'Put each page on its own sheet, or every table on one sheet.',
  'ocr-pdf.pages': 'Scanned pages reads only pages without text. All pages reads every page again.',
  'ocr-pdf.language': 'The language of the text on the pages.',
  'pdf-to-pdfa.conformance':
    'PDF/A-2b suits most archives. Choose 1b only if your archive asks for it.',
  'page-numbers.position': 'Where the number goes on each page.',
  'page-numbers.firstPage': 'Leave the cover page without a number.',
  'watermark-pdf.layout': 'One large mark across the middle, or repeated over the whole page.',
  'html-to-pdf.margin': 'White space around the page: small is 10 mm, normal is 20 mm.',
  'html-to-pdf.pageSize': 'The paper size of each page.',
  'pdf-forms.flatten':
    'Locking makes the answers part of the page, so they can no longer be changed.',
  'scan-to-pdf.colour':
    'Black & white gives the smallest, crispest text. Colour keeps stamps and photos.',
  'scan-to-pdf.enhance': 'Brightens the paper and sharpens the text.',
  'scan-to-pdf.pageSize': 'The paper size of each page.',
  'pdf-to-markdown.pageBreaks': 'Add a line between pages so you can tell where each one ends.',
  'sign-pdf.digital':
    'A digital certificate seals the file: PDF readers show it as signed and notice any later change.',
  'sign-pdf.name': 'Shown in PDF readers as the person who signed.',
  'sign-pdf.reason': 'Optional, for example “Approved”.',
  'ai-summarizer.length': 'Short is a few lines; detailed covers each section.',
  'ai-summarizer.language': 'The summary is written in this language.',
  'ai-summarizer.format': 'PDF to read or share, Word to edit, Markdown for notes apps.',
  'translate-pdf.language': 'The language the document is translated into.',
  'translate-pdf.format':
    'Word keeps the translation editable. PDF is made from it, with fonts for every language.',
  'crop-pdf.apply': 'Crop every page the same way, or only the first one.',
  'redact-pdf.terms': 'Every place these words appear is removed, on every page.',
  'terms.placeholder': 'e.g. Jane Doe, 4111 1111',
  'text.placeholder': 'e.g. CONFIDENTIAL',
  'start.placeholder': '1',
};
