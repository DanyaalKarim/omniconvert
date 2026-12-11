/**
 * worker/src/engines/ooxml.js
 * Writes Word (.docx) and Excel (.xlsx) files: the Office Open XML parts packed with JSZip.
 * Only what PDF → Word and PDF → Excel need: headings, paragraphs, list items, page breaks and
 * page images for Word; text and number cells for Excel. Writing these few parts directly keeps
 * the output small and predictable (no document parser is involved — SRS CR-11).
 */

const JSZip = require('jszip');

const TWIPS_PER_POINT = 20;
const EMU_PER_POINT = 12700;

/** XML text: escaped, and without the control characters XML does not allow. */
function xmlText(value) {
  return (
    String(value)
      // eslint-disable-next-line no-control-regex -- removing characters XML cannot carry
      .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]/g, '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
  );
}

const XML_HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';

const RELS_ROOT = (target, type) =>
  `${XML_HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
  `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/${type}" Target="${target}"/>` +
  `</Relationships>`;

// ---------------------------------------------------------------------------------------------
// Word

const WORD_STYLES =
  `${XML_HEAD}<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">` +
  `<w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:cs="Calibri" w:eastAsia="Calibri"/>` +
  `<w:sz w:val="22"/><w:szCs w:val="22"/></w:rPr></w:rPrDefault>` +
  `<w:pPrDefault><w:pPr><w:spacing w:after="120" w:line="264" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>` +
  `<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>` +
  [1, 2, 3]
    .map(
      (level) =>
        `<w:style w:type="paragraph" w:styleId="Heading${level}"><w:name w:val="heading ${level}"/>` +
        `<w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/>` +
        `<w:pPr><w:keepNext/><w:spacing w:before="${level === 1 ? 360 : 240}" w:after="120"/><w:outlineLvl w:val="${level - 1}"/></w:pPr>` +
        `<w:rPr><w:b/><w:sz w:val="${[36, 30, 26][level - 1]}"/><w:szCs w:val="${[36, 30, 26][level - 1]}"/></w:rPr></w:style>`
    )
    .join('') +
  `<w:style w:type="paragraph" w:styleId="ListParagraph"><w:name w:val="List Paragraph"/><w:basedOn w:val="Normal"/>` +
  `<w:qFormat/><w:pPr><w:ind w:left="720" w:hanging="360"/></w:pPr></w:style>` +
  `</w:styles>`;

/** A simple bordered table; the first row is repeated on each page as a header. */
function wordTable(block) {
  const columns = Math.max(...block.rows.map((row) => row.length));
  const border = (side) => `<w:${side} w:val="single" w:sz="4" w:space="0" w:color="BFBFBF"/>`;
  const rows = block.rows
    .map(
      (row, index) =>
        `<w:tr>${index === 0 ? '<w:trPr><w:tblHeader/></w:trPr>' : ''}` +
        Array.from({ length: columns }, (_, c) => {
          const text = row[c] ?? '';
          return (
            `<w:tc><w:tcPr><w:tcW w:w="0" w:type="auto"/></w:tcPr><w:p><w:pPr><w:spacing w:after="0"/></w:pPr>` +
            (text ? `<w:r><w:t xml:space="preserve">${xmlText(text)}</w:t></w:r>` : '') +
            '</w:p></w:tc>'
          );
        }).join('') +
        '</w:tr>'
    )
    .join('');
  const table =
    `<w:tbl><w:tblPr><w:tblW w:w="0" w:type="auto"/><w:tblBorders>` +
    ['top', 'left', 'bottom', 'right', 'insideH', 'insideV'].map(border).join('') +
    `</w:tblBorders><w:tblCellMar><w:left w:w="80" w:type="dxa"/><w:right w:w="80" w:type="dxa"/></w:tblCellMar></w:tblPr>` +
    `<w:tblGrid>${'<w:gridCol/>'.repeat(columns)}</w:tblGrid>${rows}</w:tbl>`;
  // A page break before a table needs a paragraph to carry it; Word also needs one after.
  return (
    (block.breakBefore
      ? '<w:p><w:pPr><w:pageBreakBefore/><w:spacing w:after="0"/></w:pPr></w:p>'
      : '') +
    table +
    '<w:p/>'
  );
}

function wordParagraph(block) {
  if (block.kind === 'table') return wordTable(block);
  const breakBefore = block.breakBefore ? '<w:pageBreakBefore/>' : '';
  if (block.kind === 'image') {
    const cx = Math.round(block.widthPt * EMU_PER_POINT);
    const cy = Math.round(block.heightPt * EMU_PER_POINT);
    return (
      `<w:p><w:pPr>${breakBefore}<w:spacing w:after="0"/><w:jc w:val="center"/></w:pPr><w:r><w:drawing>` +
      `<wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${cx}" cy="${cy}"/>` +
      `<wp:docPr id="${block.id}" name="Page ${block.id}" descr="${xmlText(block.alt ?? '')}"/>` +
      `<a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">` +
      `<a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture">` +
      `<pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture">` +
      `<pic:nvPicPr><pic:cNvPr id="${block.id}" name="page-${block.id}.jpg"/><pic:cNvPicPr/></pic:nvPicPr>` +
      `<pic:blipFill><a:blip r:embed="${block.relId}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>` +
      `<pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm>` +
      `<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic>` +
      `</a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>`
    );
  }
  const style =
    block.kind === 'heading'
      ? `<w:pStyle w:val="Heading${block.level}"/>`
      : block.kind === 'list'
        ? '<w:pStyle w:val="ListParagraph"/>'
        : '';
  const marker = block.kind === 'list' ? (block.ordered ? '' : '•\t') : '';
  const size =
    block.kind === 'paragraph' && block.sizePt
      ? `<w:rPr><w:sz w:val="${Math.round(block.sizePt * 2)}"/></w:rPr>`
      : '';
  return (
    `<w:p>${style || breakBefore ? `<w:pPr>${style}${breakBefore}</w:pPr>` : ''}<w:r>${size}` +
    `<w:t xml:space="preserve">${xmlText(marker + block.text)}</w:t></w:r></w:p>`
  );
}

/**
 * @param {{ blocks: object[], images: { name: string, data: Buffer }[],
 *   page: { widthPt: number, heightPt: number, marginPt: number }, title?: string }} doc
 *   blocks: { kind: 'heading'|'paragraph'|'list'|'table'|'image', breakBefore?, ... }; image
 *   blocks refer to `images` by index (`imageIndex`); table blocks carry `rows` of text.
 * @returns {Promise<Buffer>}
 */
async function writeDocx({ blocks, images = [], page, title = '' }) {
  const zip = new JSZip();
  const imageRels = images.map((image, index) => ({
    id: `rIdImg${index + 1}`,
    target: `media/${image.name}`,
  }));
  let drawingId = 1;
  const body = blocks
    .map((block) =>
      block.kind === 'image'
        ? wordParagraph({ ...block, id: drawingId++, relId: imageRels[block.imageIndex].id })
        : wordParagraph(block)
    )
    .join('');
  const margin = Math.round(page.marginPt * TWIPS_PER_POINT);
  const sectPr =
    `<w:sectPr><w:pgSz w:w="${Math.round(page.widthPt * TWIPS_PER_POINT)}" w:h="${Math.round(page.heightPt * TWIPS_PER_POINT)}"` +
    `${page.widthPt > page.heightPt ? ' w:orient="landscape"' : ''}/>` +
    `<w:pgMar w:top="${margin}" w:right="${margin}" w:bottom="${margin}" w:left="${margin}" w:header="0" w:footer="0" w:gutter="0"/></w:sectPr>`;

  zip.file(
    '[Content_Types].xml',
    `${XML_HEAD}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
      `<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>` +
      `<Default Extension="xml" ContentType="application/xml"/>` +
      `<Default Extension="jpg" ContentType="image/jpeg"/>` +
      `<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>` +
      `<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>` +
      `<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>` +
      `</Types>`
  );
  zip.file(
    '_rels/.rels',
    `${XML_HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
      `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>` +
      `<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>` +
      `</Relationships>`
  );
  zip.file(
    'docProps/core.xml',
    `${XML_HEAD}<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" ` +
      `xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>${xmlText(title)}</dc:title>` +
      `<dc:creator>OmniConvert</dc:creator></cp:coreProperties>`
  );
  zip.file('word/styles.xml', WORD_STYLES);
  zip.file(
    'word/_rels/document.xml.rels',
    `${XML_HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
      `<Relationship Id="rIdStyles" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>` +
      imageRels
        .map(
          (rel) =>
            `<Relationship Id="${rel.id}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="${rel.target}"/>`
        )
        .join('') +
      `</Relationships>`
  );
  for (const image of images) zip.file(`word/media/${image.name}`, image.data);
  zip.file(
    'word/document.xml',
    `${XML_HEAD}<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" ` +
      `xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" ` +
      `xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing">` +
      `<w:body>${body || '<w:p/>'}${sectPr}</w:body></w:document>`
  );
  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
}

// ---------------------------------------------------------------------------------------------
// Excel

/** 0 → A, 25 → Z, 26 → AA */
function columnName(index) {
  let name = '';
  for (let n = index + 1; n > 0; n = Math.floor((n - 1) / 26)) {
    name = String.fromCharCode(65 + ((n - 1) % 26)) + name;
  }
  return name;
}

/** "1,234.50", "-12", "45%" → numbers Excel can sum; anything else stays text. */
function asNumber(text) {
  const trimmed = text.trim();
  if (!/^-?[\d,]*\.?\d+%?$/.test(trimmed) || /,\d{1,2}$/.test(trimmed)) return null;
  if (/^-?0\d/.test(trimmed)) return null; // codes such as 007 keep their zeros
  const percent = trimmed.endsWith('%');
  const value = Number(trimmed.replace(/[,%]/g, ''));
  if (!Number.isFinite(value)) return null;
  return percent ? value / 100 : value;
}

/** Excel sheet names: 31 characters, no []:*?/\, unique. */
function sheetNames(names) {
  const used = new Set();
  return names.map((raw) => {
    const base = (raw.replace(/[[\]:*?/\\]/g, ' ').trim() || 'Sheet').slice(0, 28);
    let name = base;
    for (let n = 2; used.has(name.toLowerCase()); n += 1) name = `${base} ${n}`;
    used.add(name.toLowerCase());
    return name;
  });
}

/**
 * @param {{ name: string, rows: string[][] }[]} sheets
 * @returns {Promise<Buffer>}
 */
async function writeXlsx(sheets) {
  const zip = new JSZip();
  const names = sheetNames(sheets.map((sheet) => sheet.name));
  zip.file(
    '[Content_Types].xml',
    `${XML_HEAD}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
      `<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>` +
      `<Default Extension="xml" ContentType="application/xml"/>` +
      `<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>` +
      `<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>` +
      sheets
        .map(
          (_, i) =>
            `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`
        )
        .join('') +
      `</Types>`
  );
  zip.file('_rels/.rels', RELS_ROOT('xl/workbook.xml', 'officeDocument'));
  zip.file(
    'xl/workbook.xml',
    `${XML_HEAD}<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" ` +
      `xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>` +
      names
        .map((name, i) => `<sheet name="${xmlText(name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`)
        .join('') +
      `</sheets></workbook>`
  );
  zip.file(
    'xl/_rels/workbook.xml.rels',
    `${XML_HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
      sheets
        .map(
          (_, i) =>
            `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`
        )
        .join('') +
      `<Relationship Id="rId${sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>` +
      `</Relationships>`
  );
  zip.file(
    'xl/styles.xml',
    `${XML_HEAD}<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">` +
      `<fonts count="1"><font><sz val="11"/><name val="Calibri"/></font></fonts>` +
      `<fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills>` +
      `<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>` +
      `<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>` +
      `<cellXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/></cellXfs>` +
      `</styleSheet>`
  );

  sheets.forEach((sheet, sheetIndex) => {
    const widths = [];
    const rowsXml = sheet.rows
      .map((row, r) => {
        const cells = row
          .map((value, c) => {
            const text = String(value ?? '');
            if (text === '') return '';
            widths[c] = Math.min(60, Math.max(widths[c] ?? 8, text.length + 2));
            const ref = `${columnName(c)}${r + 1}`;
            const number = asNumber(text);
            return number === null
              ? `<c r="${ref}" t="inlineStr"><is><t xml:space="preserve">${xmlText(text)}</t></is></c>`
              : `<c r="${ref}"><v>${number}</v></c>`;
          })
          .join('');
        return `<row r="${r + 1}">${cells}</row>`;
      })
      .join('');
    const cols = widths.length
      ? `<cols>${Array.from(widths, (w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w ?? 8}" customWidth="1"/>`).join('')}</cols>`
      : '';
    zip.file(
      `xl/worksheets/sheet${sheetIndex + 1}.xml`,
      `${XML_HEAD}<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">` +
        `${cols}<sheetData>${rowsXml}</sheetData></worksheet>`
    );
  });
  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
}

module.exports = { writeDocx, writeXlsx, xmlText, columnName, asNumber, sheetNames };
