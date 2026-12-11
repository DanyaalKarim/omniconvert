/**
 * worker/src/engines/layout.js
 * Turns the positioned text pieces of a page (engines/pdfjs.js pageText) into structure:
 * lines, paragraphs, headings, list items and table cells. Used by PDF → Word, PDF → Excel,
 * PDF → Markdown and Compare. PDFs store text as placed glyphs, not as paragraphs, so this is
 * best effort (SRS FR-T18-03): it reads ordinary single- and multi-column documents well, and
 * never invents text that is not on the page.
 */

const BULLET = /^\s*([•●▪◦‣∙·\-–*])\s+/;
const NUMBERED = /^\s*(\d{1,3}|[a-z])[.)]\s+/i;

const median = (values) => {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
};

/**
 * Groups items into lines: pieces whose baselines are within half a font size of each other,
 * read left to right. Vertical text is left out (rare in documents; it confuses the order).
 * @returns {{ text: string, x: number, top: number, bottom: number, right: number, size: number, items: object[] }[]}
 */
function toLines(items) {
  const horizontal = items
    .filter((item) => !item.vertical && item.str.trim() !== '')
    .map((item) => ({ ...item, baseline: item.top + item.size }))
    .sort((a, b) => a.baseline - b.baseline || a.x - b.x);

  const lines = [];
  for (const item of horizontal) {
    const line = lines.find(
      (candidate) =>
        Math.abs(candidate.baseline - item.baseline) <= Math.min(candidate.size, item.size) * 0.5 &&
        // a second column on the same baseline is a different line
        (item.x >= candidate.right - item.size * 0.5
          ? item.x - candidate.right < item.size * 4
          : item.x + item.width > candidate.x)
    );
    if (line) {
      line.items.push(item);
      line.baseline = Math.max(line.baseline, item.baseline);
      line.right = Math.max(line.right, item.x + item.width);
      line.size = Math.max(line.size, item.size);
    } else {
      lines.push({
        baseline: item.baseline,
        size: item.size,
        right: item.x + item.width,
        items: [item],
      });
    }
  }

  return lines
    .map((line) => {
      const parts = line.items.sort((a, b) => a.x - b.x);
      let text = '';
      let end = null;
      for (const part of parts) {
        const gap = end === null ? 0 : part.x - end;
        if (
          end !== null &&
          gap > part.size * 0.15 &&
          !text.endsWith(' ') &&
          !part.str.startsWith(' ')
        )
          text += ' ';
        text += part.str;
        end = part.x + part.width;
      }
      return {
        text: text.replace(/\s+/g, ' ').trim(),
        baseline: line.baseline,
        x: parts[0].x,
        top: Math.min(...parts.map((p) => p.top)),
        bottom: line.baseline,
        right: line.right,
        size: median(parts.map((p) => p.size)),
        items: parts,
      };
    })
    .filter((line) => line.text !== '')
    .sort((a, b) => a.top - b.top || a.x - b.x);
}

/**
 * Orders lines for reading: when the page clearly has two columns (most lines sit wholly in
 * the left or right half), the left column is read before the right one.
 */
function readingOrder(lines, pageWidth) {
  const middle = pageWidth / 2;
  const left = lines.filter((line) => line.right <= middle + 4);
  const right = lines.filter((line) => line.x >= middle - 4);
  const spanning = lines.filter((line) => !left.includes(line) && !right.includes(line));
  const twoColumns = left.length >= 6 && right.length >= 6 && spanning.length <= lines.length * 0.2;
  if (!twoColumns) return mergeRows(lines);
  const firstColumnTop = Math.min(...left.map((l) => l.top), ...right.map((l) => l.top));
  const header = spanning.filter((line) => line.top < firstColumnTop);
  const footer = spanning.filter((line) => line.top >= firstColumnTop);
  return [...header, ...left, ...right, ...footer];
}

/**
 * Joins pieces of text that sit on the same baseline into one line whose `cells` keep the
 * pieces apart: a table row ("North | 1,200 | 1,350.50") rather than three short lines.
 */
function mergeRows(lines) {
  const rows = [];
  for (const line of [...lines].sort((a, b) => a.baseline - b.baseline || a.x - b.x)) {
    const row = rows.find(
      (candidate) =>
        Math.abs(candidate.baseline - line.baseline) <= Math.min(candidate.size, line.size) * 0.5
    );
    if (row) row.parts.push(line);
    else rows.push({ baseline: line.baseline, size: line.size, parts: [line] });
  }
  return rows.map(({ parts }) => {
    if (parts.length === 1) return parts[0];
    parts.sort((a, b) => a.x - b.x);
    return {
      text: parts.map((part) => part.text).join(' '),
      baseline: Math.max(...parts.map((part) => part.baseline)),
      x: parts[0].x,
      top: Math.min(...parts.map((part) => part.top)),
      bottom: Math.max(...parts.map((part) => part.bottom)),
      right: Math.max(...parts.map((part) => part.right)),
      size: median(parts.map((part) => part.size)),
      items: parts.flatMap((part) => part.items),
      cells: parts.map((part) => ({ text: part.text, x: part.x })),
    };
  });
}

/** The most common text size on the page or document, weighted by characters. */
function bodySize(lines) {
  const counts = new Map();
  for (const line of lines) {
    const key = Math.round(line.size * 2) / 2;
    counts.set(key, (counts.get(key) ?? 0) + line.text.length);
  }
  let best = 0;
  let bestCount = -1;
  for (const [size, count] of counts) {
    if (count > bestCount) [best, bestCount] = [size, count];
  }
  return best || 11;
}

/**
 * Lines → blocks: { kind: 'heading'|'paragraph'|'list', level?, ordered?, text, size, top }.
 * A new block starts at a larger gap, a change of size, or a list marker. Headings are short
 * blocks noticeably larger than the body text; the largest sizes get the highest levels.
 * @param {number} [body] the document's body size, so headings rank across pages
 */
function toBlocks(lines, body = bodySize(lines), headingSizes = null) {
  const blocks = [];
  let current = null;
  for (const line of lines) {
    if (line.cells && line.cells.length >= 2) {
      const gap = current ? line.top - current.bottom : 0;
      if (current?.kind === 'table' && gap < line.size * 1.5) {
        current.rows.push(line.cells);
        current.bottom = line.bottom;
      } else {
        current = {
          kind: 'table',
          rows: [line.cells],
          size: line.size,
          x: line.x,
          top: line.top,
          bottom: line.bottom,
        };
        blocks.push(current);
      }
      continue;
    }
    const listMatch = line.text.match(BULLET) ?? line.text.match(NUMBERED);
    const gap = current ? line.top - current.bottom : 0;
    const sameSize = current && Math.abs(line.size - current.size) <= current.size * 0.12;
    const continues =
      current &&
      current.kind !== 'table' &&
      !listMatch &&
      sameSize &&
      gap < line.size * 0.9 &&
      gap > -line.size &&
      !(current.kind === 'list' && line.x < current.x - 2);
    if (continues) {
      current.text += current.text.endsWith('-') ? '' : ' ';
      current.text = current.text.replace(/-$/, '') + line.text;
      current.bottom = line.bottom;
      continue;
    }
    current = {
      kind: listMatch ? 'list' : 'paragraph',
      ordered: listMatch ? !BULLET.test(line.text) : undefined,
      text: listMatch && BULLET.test(line.text) ? line.text.replace(BULLET, '') : line.text,
      size: line.size,
      x: line.x,
      top: line.top,
      bottom: line.bottom,
    };
    blocks.push(current);
  }

  const sizes =
    headingSizes ??
    [...new Set(blocks.filter((b) => b.size >= body * 1.15).map((b) => Math.round(b.size)))]
      .sort((a, b) => b - a)
      .slice(0, 3);
  for (const block of blocks) {
    if (block.kind === 'table') block.rows = alignCells(block.rows);
    const rank = sizes.indexOf(Math.round(block.size));
    if (block.kind === 'paragraph' && rank !== -1 && block.text.length <= 160) {
      block.kind = 'heading';
      block.level = rank + 1;
    }
  }
  return blocks;
}

/** Heading sizes for a whole document (largest three sizes clearly above the body text). */
function documentHeadingSizes(pagesOfLines) {
  const all = pagesOfLines.flat();
  const body = bodySize(all);
  const sizes = [
    ...new Set(
      all
        .filter((line) => line.size >= body * 1.15 && line.text.length <= 160)
        .map((line) => Math.round(line.size))
    ),
  ]
    .sort((a, b) => b - a)
    .slice(0, 3);
  return { body, sizes };
}

/** Lines cells up into columns by where they start (8 pt tolerance), left to right. */
function alignCells(rows) {
  const starts = rows
    .flat()
    .map((cell) => cell.x)
    .sort((a, b) => a - b);
  const columns = [];
  for (const x of starts) {
    const last = columns[columns.length - 1];
    if (last !== undefined && x - last.max <= 8) last.max = x;
    else columns.push({ min: x, max: x });
  }
  const columnOf = (x) => {
    let best = 0;
    for (const [index, column] of columns.entries()) if (x >= column.min - 8) best = index;
    return best;
  };
  return rows.map((cells) => {
    const row = new Array(columns.length).fill('');
    for (const cell of cells) {
      const index = columnOf(cell.x);
      row[index] = row[index] ? `${row[index]} ${cell.text}` : cell.text;
    }
    return row;
  });
}

/**
 * Splits each line into cells at wide gaps, then lines the cells up into columns by where they
 * start. Returns rows of cell text (empty strings where a row has no cell in a column).
 */
function toTable(lines) {
  const rows = lines.map((line) => {
    const cells = [];
    let cell = null;
    for (const item of line.items) {
      const gap = cell ? item.x - cell.right : Infinity;
      if (cell && gap < item.size * 1.2) {
        cell.text += gap > item.size * 0.15 && !cell.text.endsWith(' ') ? ` ${item.str}` : item.str;
        cell.right = item.x + item.width;
      } else {
        cell = { x: item.x, right: item.x + item.width, text: item.str };
        cells.push(cell);
      }
    }
    return cells.map((c) => ({ ...c, text: c.text.replace(/\s+/g, ' ').trim() }));
  });

  return alignCells(rows);
}

module.exports = {
  toLines,
  readingOrder,
  toBlocks,
  toTable,
  mergeRows,
  alignCells,
  bodySize,
  documentHeadingSizes,
  median,
};
