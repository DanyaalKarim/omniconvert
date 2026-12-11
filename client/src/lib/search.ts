/**
 * Tool search with synonyms (SRS FR-NAV-03): people type what they want done ("combine",
 * "shrink", "docx"), not our tool names. Shared by the command palette.
 */
import type { Tool } from './types';

export const SYNONYMS: Record<string, string[]> = {
  'merge-pdf': ['combine', 'join', 'append', 'put together', 'unite'],
  'image-to-pdf': ['jpg to pdf', 'png to pdf', 'photo', 'picture', 'image', 'jpeg', 'heic', 'webp'],
  'split-pdf': ['separate', 'extract pages', 'cut', 'divide', 'break apart'],
  'compress-pdf': ['shrink', 'reduce', 'smaller', 'make smaller', 'size', 'optimize', 'optimise'],
  'pdf-to-jpg': ['pdf to image', 'pdf to png', 'export images', 'jpeg', 'picture'],
  'rotate-pdf': ['turn', 'flip', 'sideways', 'landscape', 'upside down'],
  'protect-pdf': ['password', 'lock', 'encrypt', 'secure'],
  'unlock-pdf': ['decrypt', 'remove password', 'open locked', 'unprotect'],
  'organize-pdf': ['reorder', 'sort pages', 'delete pages', 'rearrange'],
  'page-numbers': ['number pages', 'pagination', 'footer numbers'],
  'watermark-pdf': ['stamp', 'confidential', 'draft', 'logo'],
  'word-to-pdf': ['docx', 'doc', 'microsoft word', 'document'],
  'powerpoint-to-pdf': ['pptx', 'ppt', 'slides', 'presentation', 'keynote'],
  'excel-to-pdf': ['xlsx', 'xls', 'spreadsheet', 'sheet', 'csv'],
  'html-to-pdf': ['web page', 'website', 'url'],
  'repair-pdf': ['fix', 'broken', 'corrupt', 'damaged'],
  'crop-pdf': ['trim', 'margins'],
  'pdf-to-word': ['docx', 'edit text', 'editable'],
  'pdf-to-powerpoint': ['pptx', 'slides'],
  'pdf-to-excel': ['xlsx', 'table', 'spreadsheet'],
  'ocr-pdf': ['scan', 'searchable', 'recognize text', 'recognise text'],
  'pdf-to-pdfa': ['archive', 'long term'],
  'edit-pdf': ['annotate', 'add text', 'draw'],
  'compare-pdf': ['diff', 'differences', 'versions'],
  'redact-pdf': ['black out', 'hide', 'censor', 'remove text'],
  'pdf-forms': ['fill', 'form', 'fields'],
  'sign-pdf': ['signature', 'e-sign', 'esign'],
  'translate-pdf': ['language'],
  'ai-summarizer': ['summary', 'summarise', 'summarize', 'tl;dr'],
};

/** Higher is better; 0 means no match. */
export function scoreTool(tool: Pick<Tool, 'slug' | 'name' | 'summary'>, query: string): number {
  const q = query.trim().toLowerCase();
  if (!q) return 1;
  const name = tool.name.toLowerCase();
  if (name === q) return 100;
  if (name.startsWith(q)) return 80;
  if (name.split(/\s+/).some((word) => word.startsWith(q))) return 70;
  if (name.includes(q)) return 60;
  const synonyms = SYNONYMS[tool.slug] ?? [];
  if (synonyms.some((word) => word === q)) return 55;
  if (synonyms.some((word) => word.startsWith(q) || q.includes(word))) return 45;
  if (tool.summary.toLowerCase().includes(q)) return 20;
  return 0;
}

export function searchTools<T extends Pick<Tool, 'slug' | 'name' | 'summary' | 'status'>>(
  tools: T[],
  query: string
): T[] {
  return tools
    .map((tool, index) => ({
      tool,
      index,
      score: scoreTool(tool, query) + (tool.status === 'available' ? 5 : 0),
    }))
    .filter((entry) => entry.score > 5)
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .map((entry) => entry.tool);
}
