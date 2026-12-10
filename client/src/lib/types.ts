/** Shapes returned by the OmniConvert API (OC-SRS-001 v1.1 §6.2.1). */

export type Plan = 'guest' | 'free' | 'premium';

export interface FileTypeInfo {
  type: string;
  label: string;
  mimeType: string;
  extensions: string[];
}

export interface ToolOption {
  key: string;
  label: string;
  values: string[];
  default: string;
}

export interface ToolLimits {
  minFiles: number;
  maxFiles: number;
  maxFileBytes: number;
  maxTaskBytes: number;
}

export interface Tool {
  id: string;
  slug: string;
  name: string;
  summary: string;
  category: string;
  release: 'MVP' | 'v1' | 'v2' | 'Future';
  priority: string;
  minPlan: Plan | null;
  status: 'available' | 'coming_soon';
  canUse: boolean;
  accepts: FileTypeInfo[];
  options: ToolOption[];
  limits: ToolLimits | null;
}

export interface Category {
  key: string;
  label: string;
}

export interface Catalogue {
  plan: Plan;
  categories: Category[];
  tools: Tool[];
}

export interface UploadedFile {
  id: string;
  name: string;
  mimeType: string;
  sizeBytes: number;
  pageCount: number | null;
  expiresAt: string;
}

export type TaskStatus = 'queued' | 'processing' | 'success' | 'failed' | 'cancelled' | 'expired';

export interface TaskOutput {
  id: string;
  name: string;
  mimeType: string;
  sizeBytes: number;
  pageCount: number | null;
}

export interface TaskNote {
  code: string;
  message: string;
  fonts?: { requested: string; replacement: string | null }[];
}

export interface Task {
  id: string;
  tool: string;
  status: TaskStatus;
  stage: 'queued' | 'processing' | 'finished';
  progress: number;
  inputFiles: { name: string; sizeKb: number; pages: number | null }[];
  outputs: TaskOutput[];
  options: Record<string, string>;
  notes: TaskNote[];
  error: { code: string; message: string } | null;
  createdAt: string;
  startedAt: string | null;
  finishedAt: string | null;
  expiresAt: string | null;
}

export interface User {
  id: string;
  email: string;
  name: string | null;
  plan: Plan;
}
