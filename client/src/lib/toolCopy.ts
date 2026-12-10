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
  /** Files are combined in order, so tiles are numbered and can be dragged (Merge, Image→PDF). */
  combines?: boolean;
  /** Replaces the line under the workspace heading. */
  workspaceHint?: string;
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
    combines: true,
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
    combines: true,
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
  'excel-to-pdf': {
    noun: 'spreadsheets',
    nounOne: 'spreadsheet',
    select: 'Select Excel file',
    drop: 'or drop it here',
    action: 'Convert to PDF',
    busy: 'Converting…',
    ready: 'Your PDF is ready',
    outputLabel: '1 PDF',
  },
  'powerpoint-to-pdf': {
    noun: 'presentations',
    nounOne: 'presentation',
    select: 'Select PowerPoint file',
    drop: 'or drop it here',
    action: 'Convert to PDF',
    busy: 'Converting…',
    ready: 'Your PDF is ready',
    outputLabel: '1 PDF',
  },
  'split-pdf': {
    noun: 'PDFs',
    nounOne: 'PDF',
    select: 'Select PDF file',
    drop: 'or drop it here',
    action: 'Split PDF',
    busy: 'Splitting…',
    ready: 'Your files are ready',
    outputLabel: 'PDFs',
    workspaceHint: 'Choose the pages to keep in the panel.',
  },
  'compress-pdf': {
    noun: 'PDFs',
    nounOne: 'PDF',
    select: 'Select PDF files',
    drop: 'or drop PDFs here',
    action: 'Compress PDF',
    busy: 'Compressing…',
    ready: 'Your PDF is smaller',
    outputLabel: 'smaller PDF',
    workspaceHint: 'Pick how much to compress in the panel.',
  },
  'pdf-to-jpg': {
    noun: 'PDFs',
    nounOne: 'PDF',
    select: 'Select PDF file',
    drop: 'or drop it here',
    action: 'Convert to JPG',
    busy: 'Converting…',
    ready: 'Your images are ready',
    outputLabel: 'JPG images',
    workspaceHint: 'Every page becomes one JPG image.',
  },
  'rotate-pdf': {
    noun: 'PDFs',
    nounOne: 'PDF',
    select: 'Select PDF files',
    drop: 'or drop PDFs here',
    action: 'Rotate PDF',
    busy: 'Rotating…',
    ready: 'Your PDF is ready',
    outputLabel: 'rotated PDF',
    workspaceHint: 'Turn each file with the rotate buttons on its tile.',
  },
  'protect-pdf': {
    noun: 'PDFs',
    nounOne: 'PDF',
    select: 'Select PDF file',
    drop: 'or drop it here',
    action: 'Protect PDF',
    busy: 'Protecting…',
    ready: 'Your PDF is protected',
    outputLabel: 'protected PDF',
    workspaceHint: 'Choose a password in the panel. Keep it safe: we can’t recover it.',
  },
  'unlock-pdf': {
    noun: 'PDFs',
    nounOne: 'PDF',
    select: 'Select PDF file',
    drop: 'or drop it here',
    action: 'Unlock PDF',
    busy: 'Unlocking…',
    ready: 'Your PDF is unlocked',
    outputLabel: 'unlocked PDF',
    workspaceHint:
      'Restrictions are removed straight away. A password to open it is needed only if the file asks for one.',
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
