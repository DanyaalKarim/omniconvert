# Golden corpus (SRS FR-T12-05)

Real Office documents and the PDFs Microsoft Office itself exported from them. The golden test
converts each document through Gotenberg and compares the result with Office's PDF.

## What to collect

At least **60** documents that look like what users will upload:

- Word: letters, CVs, invoices, reports with tables and images, multi-column layouts, headers
  and footers, footnotes, tracked changes, right-to-left text (Urdu, Arabic), uncommon fonts.
- Excel: wide sheets, print areas, charts, many sheets.
- PowerPoint: picture-heavy decks, speaker notes, 4:3 and 16:9.

Only use documents you may store: your own, or ones made for this. Never customer files.

## How to add one

1. Put the document in this folder, for example `invoice.docx`.
2. Open it in Microsoft Word (or Excel / PowerPoint), choose **File → Save As → PDF**, and save
   it next to it as `invoice.word.pdf`.
3. Add it to `manifest.json` (copy `manifest.example.json` the first time):

   ```json
   [{ "source": "invoice.docx", "reference": "invoice.word.pdf" }]
   ```

The tool is worked out from the extension; add `"tool": "word-to-pdf"` to override it.

## Run it

```powershell
docker compose up -d gotenberg
```

```powershell
$env:GOTENBERG_URL = "http://localhost:3001"; npm run test:golden
```

Pass mark: page count equal on every document, and at least 95 % of pages scoring 0.95 or more
(`GOLDEN_THRESHOLD` changes the score). Word documents must also convert in 20 s or less.

The documents in this folder are not committed (see `.gitignore`), so private test files never
reach GitHub. To run it in CI, keep the corpus in private storage and point `GOLDEN_CORPUS_DIR`
at a copy.
