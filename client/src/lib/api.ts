/**
 * Browser-side API client. Every call sends cookies (guest session or sign-in) and turns the
 * API's error envelope { success: false, error: { code, message, details } } into ApiError.
 */
import type {
  Account,
  BillingInterval,
  BillingPlans,
  PublicShare,
  ShareLink,
  Subscription,
  Catalogue,
  HistoryPage,
  Task,
  TaskStatus,
  ThemePreference,
  Tool,
  UploadedFile,
  User,
} from './types';

export type TaskOptions = Record<string, string | number[]>;

export const API_URL = (process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:5000/api/v1').replace(
  /\/+$/,
  ''
);

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly details?: unknown
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

const NETWORK_ERROR = new ApiError(
  0,
  'NETWORK_ERROR',
  'We could not reach OmniConvert. Check your connection and try again.'
);

async function parse<T>(response: Response): Promise<T> {
  if (response.status === 204) return undefined as T;
  const body = await response.json().catch(() => null);
  if (!response.ok || !body?.success) {
    const error = body?.error ?? {};
    throw new ApiError(
      response.status,
      error.code ?? 'UNEXPECTED_ERROR',
      error.message ?? 'Something went wrong on our side. Please try again.',
      error.details
    );
  }
  return body as T;
}

export async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`${API_URL}${path}`, {
      credentials: 'include',
      ...init,
      headers: {
        Accept: 'application/json',
        ...(init.body && !(init.body instanceof FormData)
          ? { 'Content-Type': 'application/json' }
          : {}),
        ...init.headers,
      },
    });
  } catch {
    throw NETWORK_ERROR;
  }
  return parse<T>(response);
}

export const api = {
  catalogue: () => request<Catalogue>('/tools'),
  tool: (slug: string) => request<{ plan: Catalogue['plan']; tool: Tool }>(`/tools/${slug}`),
  me: () => request<Account>('/auth/me'),
  login: (email: string, password: string) =>
    request<{ user: User }>('/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    }),
  register: (email: string, password: string, name?: string) =>
    request<{ user: User }>('/auth/register', {
      method: 'POST',
      body: JSON.stringify({ email, password, ...(name ? { name } : {}) }),
    }),
  logout: () => request<void>('/auth/logout', { method: 'POST' }),
  logoutEverywhere: () => request<void>('/auth/logout-all', { method: 'POST' }),
  deleteFile: (id: string) => request<void>(`/files/${id}`, { method: 'DELETE' }),
  createTask: (tool: string, fileIds: string[], options: TaskOptions) =>
    request<{ task: Task }>(`/tools/${tool}/tasks`, {
      method: 'POST',
      body: JSON.stringify({ fileIds, options }),
    }),
  task: (id: string) => request<{ task: Task }>(`/tasks/${id}`),
  deleteTask: (id: string) => request<void>(`/tasks/${id}`, { method: 'DELETE' }),
  downloadUrl: (id: string) => `${API_URL}/tasks/${id}/download`,
  history: (query: { page?: number; limit?: number; tool?: string; status?: TaskStatus }) => {
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(query)) {
      if (value !== undefined && value !== '') params.set(key, String(value));
    }
    const search = params.toString();
    return request<HistoryPage>(`/history${search ? `?${search}` : ''}`);
  },
  deleteHistory: (id: string) => request<void>(`/history/${id}`, { method: 'DELETE' }),
  clearHistory: () => request<{ removed: number }>('/history', { method: 'DELETE' }),

  // Phase 13: sign-in methods, Google, passwords and share links
  providers: () =>
    request<{ providers: { password: boolean; google: boolean } }>('/auth/providers'),
  /** A full-page navigation, not fetch: Google's pages must open in the browser itself. */
  googleStartUrl: (next?: string) =>
    `${API_URL}/auth/google/start${next ? `?redirect=${encodeURIComponent(next)}` : ''}`,
  changePassword: (newPassword: string, currentPassword?: string) =>
    request<{ user: User }>('/account/password', {
      method: 'POST',
      body: JSON.stringify({ newPassword, ...(currentPassword ? { currentPassword } : {}) }),
    }),
  shareTask: (taskId: string) =>
    request<{ share: ShareLink }>(`/tasks/${taskId}/share`, { method: 'POST' }),
  stopSharing: (taskId: string) => request<void>(`/tasks/${taskId}/share`, { method: 'DELETE' }),
  share: (token: string) => request<{ share: PublicShare }>(`/shares/${encodeURIComponent(token)}`),
  shareDownloadUrl: (token: string) => `${API_URL}/shares/${encodeURIComponent(token)}/download`,

  // Phase 14: Premium
  billingPlans: () => request<BillingPlans>('/billing/plans'),
  subscription: () =>
    request<{ plan: User['plan']; billingAvailable: boolean; subscription: Subscription | null }>(
      '/billing/subscription'
    ),
  checkout: (interval: BillingInterval) =>
    request<{ url: string }>('/billing/checkout', {
      method: 'POST',
      body: JSON.stringify({ interval }),
    }),
  billingPortal: () => request<{ url: string }>('/billing/portal', { method: 'POST' }),
  mockComplete: (interval: BillingInterval) =>
    request<{ result: string }>('/billing/mock/complete', {
      method: 'POST',
      body: JSON.stringify({ interval }),
    }),
  mockCancel: () => request<{ result: string }>('/billing/mock/cancel', { method: 'POST' }),
  updateAccount: (changes: { name?: string | null; themePreference?: ThemePreference }) =>
    request<{ user: User }>('/account', { method: 'PATCH', body: JSON.stringify(changes) }),
  deleteAccount: (confirmEmail: string) =>
    request<void>('/account', { method: 'DELETE', body: JSON.stringify({ confirmEmail }) }),
};

/**
 * Uploads one file with progress events (fetch has no upload progress), so the tile can show
 * a progress ring (OC-UXD-001 §5.4 "Uploading").
 */
export function uploadFile(
  tool: string,
  file: File,
  onProgress: (fraction: number) => void,
  signal?: AbortSignal
): Promise<UploadedFile> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', `${API_URL}/files`);
    xhr.withCredentials = true;
    xhr.setRequestHeader('Accept', 'application/json');
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable) onProgress(event.loaded / event.total);
    };
    xhr.onerror = () => reject(NETWORK_ERROR);
    xhr.onabort = () => reject(new ApiError(0, 'ABORTED', 'Upload cancelled.'));
    xhr.onload = () => {
      let body: { success?: boolean; file?: UploadedFile; error?: Record<string, unknown> } | null =
        null;
      try {
        body = JSON.parse(xhr.responseText);
      } catch {
        // handled below
      }
      if (xhr.status === 201 && body?.success && body.file) {
        resolve(body.file);
        return;
      }
      const error = (body?.error ?? {}) as { code?: string; message?: string; details?: unknown };
      reject(
        new ApiError(
          xhr.status,
          error.code ?? 'UPLOAD_FAILED',
          error.message ?? 'This file could not be uploaded. Please try again.',
          error.details
        )
      );
    };
    signal?.addEventListener('abort', () => xhr.abort());
    const form = new FormData();
    form.append('tool', tool);
    form.append('file', file, file.name);
    xhr.send(form);
  });
}
