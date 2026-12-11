/**
 * worker/src/pageGeometry.js
 * Where things go on a page. The website and the tools describe positions the way people see
 * the page: from its top-left corner, with the page's rotation applied, either in points or as
 * fractions of the page (0–1, independent of zoom). PDF drawing works in "user space": from the
 * bottom-left of the unrotated page. These helpers convert between the two, using the crop box
 * (what viewers show) — the same convention as pdf.js viewports.
 */

const { degrees } = require('pdf-lib');

/** @param {import('pdf-lib').PDFPage} page */
function geometry(page) {
  const box = page.getCropBox();
  const rotation = (((page.getRotation().angle ?? 0) % 360) + 360) % 360;
  const turned = rotation === 90 || rotation === 270;
  return {
    rotation,
    x1: box.x,
    y1: box.y,
    x2: box.x + box.width,
    y2: box.y + box.height,
    /** Width and height as shown. */
    width: turned ? box.height : box.width,
    height: turned ? box.width : box.height,
  };
}

/** A point as shown (points from the top-left) → user space. */
function toUser(g, dx, dy) {
  switch (g.rotation) {
    case 90:
      return { x: g.x1 + dy, y: g.y1 + dx };
    case 180:
      return { x: g.x2 - dx, y: g.y1 + dy };
    case 270:
      return { x: g.x2 - dy, y: g.y2 - dx };
    default:
      return { x: g.x1 + dx, y: g.y2 - dy };
  }
}

/** A rectangle as shown (points) → the same rectangle in user space (x, y bottom-left). */
function rectToUser(g, { x, y, w, h }) {
  const a = toUser(g, x, y);
  const b = toUser(g, x + w, y + h);
  return {
    x: Math.min(a.x, b.x),
    y: Math.min(a.y, b.y),
    width: Math.abs(b.x - a.x),
    height: Math.abs(b.y - a.y),
  };
}

/** A rectangle given as fractions of the shown page → points as shown. */
function fractionToShown(g, { x, y, w, h }) {
  return { x: x * g.width, y: y * g.height, w: w * g.width, h: h * g.height };
}

/**
 * Where to start a line of text so it reads upright as shown: its baseline-left point in user
 * space and the rotation to give it.
 */
function textOrigin(g, dx, baselineDy) {
  return { ...toUser(g, dx, baselineDy), rotate: degrees(g.rotation) };
}

module.exports = { geometry, toUser, rectToUser, fractionToShown, textOrigin };
