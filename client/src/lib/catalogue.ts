/**
 * Server-side catalogue loader (SRS FR-SYS-06). The page shell is built from GET /api/v1/tools,
 * cached for a few minutes. If the API cannot be reached (for example during a build), the
 * API's own catalogue modules are used instead, so pages still render with the same data.
 * Per-user details (plan limits) are fetched again in the browser with the user's cookie.
 */
import { cacheLife } from 'next/cache';
import { CATALOGUE, CATEGORIES } from '@omniconvert/server/src/config/catalogue';
import { describeTool } from '@omniconvert/server/src/controllers/toolController';
import type { Catalogue, Tool } from './types';

const SERVER_API_URL = (
  process.env.API_URL ??
  process.env.NEXT_PUBLIC_API_URL ??
  'http://localhost:5000/api/v1'
).replace(/\/+$/, '');

function bundledCatalogue(): Catalogue {
  return {
    plan: 'guest',
    categories: [...CATEGORIES],
    tools: CATALOGUE.map((entry) => describeTool(entry, 'guest')),
  };
}

export async function getCatalogue(): Promise<Catalogue> {
  'use cache';
  cacheLife('minutes');
  try {
    const response = await fetch(`${SERVER_API_URL}/tools`, {
      signal: AbortSignal.timeout(3000),
      headers: { Accept: 'application/json' },
    });
    if (!response.ok) throw new Error(`status ${response.status}`);
    const body = (await response.json()) as Catalogue & { success: boolean };
    if (!body.success || !Array.isArray(body.tools)) throw new Error('unexpected body');
    return { plan: body.plan, categories: body.categories, tools: body.tools };
  } catch {
    return bundledCatalogue();
  }
}

export async function getTool(slug: string): Promise<Tool | null> {
  const catalogue = await getCatalogue();
  return catalogue.tools.find((tool) => tool.slug === slug) ?? null;
}

/** Every tool slug, for prerendering tool pages at build time. */
export function allToolSlugs(): string[] {
  return CATALOGUE.map((entry) => entry.slug);
}
