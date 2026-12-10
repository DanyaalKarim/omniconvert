/** Tool glyphs (OC-UXD-001 §4.5): a Lucide line icon per tool, depicting the action. */
import {
  Archive,
  Code,
  Combine,
  Crop,
  EyeOff,
  FileCode,
  FileImage,
  FileSpreadsheet,
  FileText,
  GitCompare,
  Images,
  Languages,
  LayoutGrid,
  ListOrdered,
  Lock,
  LockOpen,
  Minimize2,
  PenLine,
  Presentation,
  RotateCw,
  ScanLine,
  ScanText,
  Sheet,
  Signature,
  Sparkles,
  Split,
  Stamp,
  TextCursorInput,
  Workflow,
  Wrench,
  type LucideIcon,
} from 'lucide-react';

export const TOOL_ICONS: Record<string, LucideIcon> = {
  'merge-pdf': Combine,
  'image-to-pdf': FileImage,
  'split-pdf': Split,
  'compress-pdf': Minimize2,
  'pdf-to-jpg': Images,
  'rotate-pdf': RotateCw,
  'protect-pdf': Lock,
  'unlock-pdf': LockOpen,
  'organize-pdf': LayoutGrid,
  'page-numbers': ListOrdered,
  'watermark-pdf': Stamp,
  'word-to-pdf': FileText,
  'powerpoint-to-pdf': Presentation,
  'excel-to-pdf': Sheet,
  'html-to-pdf': Code,
  'repair-pdf': Wrench,
  'crop-pdf': Crop,
  'pdf-to-word': FileText,
  'pdf-to-powerpoint': Presentation,
  'pdf-to-excel': FileSpreadsheet,
  'ocr-pdf': ScanText,
  'pdf-to-pdfa': Archive,
  'edit-pdf': PenLine,
  'compare-pdf': GitCompare,
  'redact-pdf': EyeOff,
  'pdf-forms': TextCursorInput,
  'scan-to-pdf': ScanLine,
  'pdf-to-markdown': FileCode,
  workflows: Workflow,
  'sign-pdf': Signature,
  'ai-summarizer': Sparkles,
  'translate-pdf': Languages,
};

const SIZES = {
  sm: { tile: 'size-10 rounded-[10px]', icon: 20 },
  md: { tile: 'size-12 rounded-[12px]', icon: 24 },
  lg: { tile: 'size-16 rounded-[18px]', icon: 32 },
} as const;

/** 48 px rounded tile in the category tint with the tool's glyph. Decorative. */
export function ToolGlyph({
  slug,
  category,
  size = 'md',
  className = '',
}: {
  slug: string;
  category: string;
  size?: keyof typeof SIZES;
  className?: string;
}) {
  const Icon = TOOL_ICONS[slug] ?? FileText;
  const { tile, icon } = SIZES[size];
  return (
    <span
      aria-hidden="true"
      className={`inline-grid shrink-0 place-items-center ${tile} ${className}`}
      style={{
        backgroundColor: `var(--cat-${category}-bg)`,
        color: `var(--cat-${category}-fg)`,
      }}
    >
      <Icon size={icon} strokeWidth={1.75} />
    </span>
  );
}
