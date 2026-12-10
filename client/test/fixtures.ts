import { CATALOGUE, CATEGORIES } from '@omniconvert/server/src/config/catalogue';
import { describeTool } from '@omniconvert/server/src/controllers/toolController';
import type { Catalogue, Tool } from '@/lib/types';

/** The real catalogue, as a guest sees it — the same data the API serves. */
export const catalogue: Catalogue = {
  plan: 'guest',
  categories: [...CATEGORIES],
  tools: CATALOGUE.map((entry) => describeTool(entry, 'guest')),
};

export const toolBySlug = (slug: string): Tool =>
  catalogue.tools.find((tool) => tool.slug === slug) as Tool;

export const fileOf = (name: string, size: number, type = '') =>
  new File([new Uint8Array(size)], name, { type });
