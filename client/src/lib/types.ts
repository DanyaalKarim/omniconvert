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

/** An option with one value per input file, in file order (e.g. rotation per image). */
export interface ToolFileOption {
  key: string;
  label: string;
  values: number[];
  default: number;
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
  fileOptions?: ToolFileOption[];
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
  options: Record<string, string | number[]>;
  notes: TaskNote[];
  error: { code: string; message: string } | null;
  createdAt: string;
  startedAt: string | null;
  finishedAt: string | null;
  expiresAt: string | null;
}

export type ThemePreference = 'system' | 'light' | 'dark';

export interface User {
  id: string;
  email: string;
  name: string | null;
  plan: Plan;
  themePreference?: ThemePreference;
  createdAt?: string;
}

/** Plan limits and 24-hour usage, from GET /auth/me (SRS §3.9.1, FR-HIS-07). */
export interface Account {
  user: User;
  limits: {
    maxFileBytes: number;
    maxFilesPerTask: number;
    tasksPer24h: number;
    maxTaskBytes: number;
    historyDays: number;
    [key: string]: unknown;
  };
  usage: { tasksLast24h: number; tasksRemaining: number };
}

export interface HistoryPage {
  items: Task[];
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}
