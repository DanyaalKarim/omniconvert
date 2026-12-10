/* The API's own catalogue modules (CommonJS), used as the offline fallback. */
declare module '@omniconvert/server/src/config/catalogue' {
  export const CATALOGUE: readonly { slug: string; category: string }[];
  export const CATEGORIES: readonly { key: string; label: string }[];
}
declare module '@omniconvert/server/src/controllers/toolController' {
  import type { Tool } from '@/lib/types';
  export function describeTool(entry: unknown, tier: 'guest' | 'free' | 'premium'): Tool;
}
