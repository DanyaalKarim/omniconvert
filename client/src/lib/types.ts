/** Shapes returned by the OmniConvert API (OC-SRS-001 v1.1 §6.2.1). */

export type Plan = 'guest' | 'free' | 'premium';

export interface FileTypeInfo {
  type: string;
  label: string;
  mimeType: string;
  extensions: string[];
}

/** A choice between fixed values (shown as a segmented control). */
export interface ChoiceOption {
  type: 'choice';
  key: string;
  label: string;
  values: string[];
  default: string;
}

/** Free text checked against a pattern, e.g. page ranges "1-3, 5". */
export interface TextOption {
  type: 'text';
  key: string;
  label: string;
  pattern: string;
  maxLength: number;
  hint?: string;
  required: boolean;
  /** Required (and shown) only while another option has this value. */
  requiredWhen: { option: string; value: string } | null;
}

/** A password: sent once to start the task, never stored or shown again. */
export interface SecretOption {
  type: 'secret';
  key: string;
  label: string;
  minLength: number;
  maxLength: number;
  required: boolean;
}

/** Settings made on the page in an editor: areas, text placed on pages, page order… */
export interface StructuredOption {
  type: 'structured';
  key: string;
  label: string;
  editor: 'edit' | 'redact' | 'crop' | 'pages' | 'form' | 'workflow' | 'sign';
  required: boolean;
}

export type ToolOption = ChoiceOption | TextOption | SecretOption | StructuredOption;

/** A tool a workflow may use (T29), where it may stand, and its own options. */
export interface WorkflowStepTool {
  slug: string;
  name: string;
  position: 'first' | 'any' | 'last';
  options: ToolOption[];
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
  /** `unavailable`: built, but its engine is not running on this server (OFFICE_TOOLS_DISABLED). */
  status: 'available' | 'coming_soon' | 'unavailable';
  canUse: boolean;
  accepts: FileTypeInfo[];
  options: ToolOption[];
  fileOptions?: ToolFileOption[];
  /** At least one file must have a non-default value for this per-file option. */
  requireChange?: { option: string; message: string } | null;
  /** At least one of these options must be given (Redact: areas or words). */
  requireAny?: { options: string[]; message: string } | null;
  workflowSteps?: WorkflowStepTool[] | null;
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
  options: Record<string, unknown>;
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
  /** How this account can sign in (Phase 13). */
  signInMethods?: { password: boolean; google: boolean };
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

/** A share link, returned once when created (SRS FR-SHR-01). */
export interface ShareLink {
  token: string;
  url: string;
  expiresAt: string;
}

/** What a share page may show: the file, never the owner (FR-SHR-02). */
export interface PublicShare {
  file: { name: string; mimeType: string; sizeBytes: number; pageCount: number | null };
  expiresAt: string;
}

export type BillingInterval = 'month' | 'year';

export interface PlanLimits {
  maxFileBytes: number;
  maxTaskBytes: number;
  maxFilesPerTask: number;
  tasksPer24h: number;
  concurrentTasks: number;
  processingTimeoutSeconds: number;
  historyDays: number;
  shareLinks: boolean;
}

/** GET /billing/plans — prices are placeholders until launch (SRS §3.9.1). */
export interface BillingPlans {
  billingAvailable: boolean;
  prices: {
    currency: string;
    month: { amount: number; perMonth: number; label: string };
    year: { amount: number; perMonth: number; label: string };
  };
  plans: Record<'guest' | 'free' | 'premium', PlanLimits>;
}

export interface Subscription {
  status: 'active' | 'trialing' | 'past_due' | 'paused' | 'canceled';
  interval: BillingInterval | null;
  currentPeriodEnd: string | null;
  cancelAtPeriodEnd: boolean;
}

export interface HistoryPage {
  items: Task[];
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}
