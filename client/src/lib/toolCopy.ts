/** Per-tool wording (OC-UXD-001 §12: verb + object, plain words). Unlisted tools use defaults. */
export interface ToolCopy {
  /** "PDF files", "images", "Word document" */
  noun: string;
  nounOne: string;
  select: string;
  drop: string;
  action: string;
  busy: string;
  ready: string;
  outputLabel: string;
}

const COPY: Record<string, ToolCopy> = {
  'merge-pdf': {
    noun: 'PDFs',
    nounOne: 'PDF',
    select: 'Select PDF files',
    drop: 'or drop PDFs here',
    action: 'Merge PDF',
    busy: 'Merging…',
    ready: 'Your PDF is ready',
    outputLabel: '1 PDF',
  },
  'image-to-pdf': {
    noun: 'images',
    nounOne: 'image',
    select: 'Select images',
    drop: 'or drop images here',
    action: 'Convert to PDF',
    busy: 'Converting…',
    ready: 'Your PDF is ready',
    outputLabel: '1 PDF',
  },
  'word-to-pdf': {
    noun: 'Word documents',
    nounOne: 'Word document',
    select: 'Select Word file',
    drop: 'or drop it here',
    action: 'Convert to PDF',
    busy: 'Converting…',
    ready: 'Your PDF is ready',
    outputLabel: '1 PDF',
  },
};

export function copyFor(slug: string, toolName: string): ToolCopy {
  return (
    COPY[slug] ?? {
      noun: 'files',
      nounOne: 'file',
      select: 'Select files',
      drop: 'or drop files here',
      action: toolName,
      busy: 'Working…',
      ready: 'Your file is ready',
      outputLabel: '1 file',
    }
  );
}
