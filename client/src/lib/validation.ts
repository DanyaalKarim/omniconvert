/**
 * Checks files in the browser before uploading (SRS FR-CORE-04/05, OC-UXD-001 §10.4):
 * wrong type, too large, too many — each with a reason the user can act on. The API checks
 * again (by content, not name); this only saves a pointless upload.
 */
import type { FileTypeInfo, ToolLimits } from './types';
import { formatBytes, joinLabels } from './format';

export interface Rejection {
  name: string;
  reason: string;
}

export interface ValidationResult {
  accepted: File[];
  rejected: Rejection[];
}

function extensionOf(name: string) {
  const dot = name.lastIndexOf('.');
  return dot === -1 ? '' : name.slice(dot).toLowerCase();
}

export function acceptAttribute(accepts: FileTypeInfo[]): string {
  return [...new Set(accepts.flatMap((type) => [...type.extensions, type.mimeType]))].join(',');
}

export function validateFiles(
  files: File[],
  {
    accepts,
    limits,
    existingCount,
    existingBytes,
  }: { accepts: FileTypeInfo[]; limits: ToolLimits; existingCount: number; existingBytes: number }
): ValidationResult {
  const allowed = new Set(accepts.flatMap((type) => type.extensions));
  const typeLabel = joinLabels(accepts.map((type) => type.label));
  const accepted: File[] = [];
  const rejected: Rejection[] = [];
  let count = existingCount;
  let bytes = existingBytes;

  for (const file of files) {
    if (!allowed.has(extensionOf(file.name))) {
      rejected.push({ name: file.name, reason: `Not a ${typeLabel} file.` });
    } else if (file.size === 0) {
      rejected.push({ name: file.name, reason: 'This file is empty.' });
    } else if (file.size > limits.maxFileBytes) {
      rejected.push({
        name: file.name,
        reason: `Larger than the ${formatBytes(limits.maxFileBytes)} limit for your plan.`,
      });
    } else if (count >= limits.maxFiles) {
      rejected.push({
        name: file.name,
        reason:
          limits.maxFiles === 1
            ? 'This tool takes one file at a time.'
            : `You can add up to ${limits.maxFiles} files.`,
      });
    } else if (bytes + file.size > limits.maxTaskBytes) {
      rejected.push({
        name: file.name,
        reason: `All files together must stay under ${formatBytes(limits.maxTaskBytes)}.`,
      });
    } else {
      accepted.push(file);
      count += 1;
      bytes += file.size;
    }
  }
  return { accepted, rejected };
}

/** "PDF · 2–20 files · up to 25 MB each" (OC-UXD-001 §5.4). */
export function limitsLine(accepts: FileTypeInfo[], limits: ToolLimits): string {
  const types = accepts.map((type) => type.label).join(', ');
  const files =
    limits.maxFiles === 1
      ? '1 file'
      : limits.minFiles > 1
        ? `${limits.minFiles}–${limits.maxFiles} files`
        : `up to ${limits.maxFiles} files`;
  return `${types} · ${files} · up to ${formatBytes(limits.maxFileBytes)} each`;
}

/** Spoken version for the upload button's accessible description. */
export function limitsSpoken(accepts: FileTypeInfo[], limits: ToolLimits): string {
  const types = joinLabels(accepts.map((type) => type.label));
  const files =
    limits.maxFiles === 1
      ? 'one file'
      : limits.minFiles > 1
        ? `${limits.minFiles} to ${limits.maxFiles} files`
        : `up to ${limits.maxFiles} files`;
  return `Accepts ${types}, ${files}, up to ${formatBytes(limits.maxFileBytes)} each.`;
}
