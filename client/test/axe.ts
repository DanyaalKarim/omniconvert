import axe from 'axe-core';

/** Runs axe on a container and returns readable violations (WCAG 2.2 AA rules). */
export async function axeViolations(container: Element) {
  const result = await axe.run(container, {
    runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] },
    rules: { 'color-contrast': { enabled: false } }, // jsdom has no layout or computed colours
  });
  return result.violations.map((v) => `${v.id}: ${v.help} (${v.nodes.length})`);
}
