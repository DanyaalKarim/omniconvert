# Omniconvert

A professional full-stack PDF conversion platform (an I Love PDF clone) built with Next.js, Node.js, Express, and PostgreSQL.

## Tech Stack

| Layer | Technology |
|---|---|
| Frontend | Next.js 16 (App Router) + Tailwind CSS 4 + Lucide icons (CR-14: replaces React + Vite) |
| Backend | Node.js + Express.js |
| Database | PostgreSQL (Neon.tech) |
| Auth | JWT + bcrypt |

## Features

- Accounts (register / login / logout, Sign in with Google, password change, sign out
  everywhere) and guest use without an account
- Share links (private, 128-bit, deleted with the files) and Premium plans (Paddle; a test
  checkout in development)
- Command palette: Ctrl/⌘+K or "/" finds tools by what you want to do ("combine", "shrink")
- All 32 SRS tools:
  - Organize: Merge, Split, Organize (reorder, turn, copy, remove pages), Rotate, Compare
  - Optimize: Compress, Repair, OCR (Tesseract), PDF/A
  - Convert to PDF: Image, Word, Excel, PowerPoint, HTML, Scan (phone camera)
  - Convert from PDF: JPG, Word, PowerPoint, Excel (best effort), Markdown
  - Edit and security: Edit (text and boxes), Forms, Page numbers, Watermark, Crop, Redact
    (content really removed), Protect, Unlock
  - Workflows: several tools in one task (e.g. Merge → Compress → Page numbers → PDF/A)
  - Sign PDF: drawn, typed or uploaded signature placed on the pages, plus a digital
    (certificate) signature that readers check
  - AI Summarizer (OpenAI, Gemini or Anthropic) and Translate PDF (DeepL or Google), both
    switched on with keys (`AI_*`, `TRANSLATE_*` in server/.env.example)
- Import from Google Drive and Dropbox (buttons appear once their keys are set)
- Personal conversion history dashboard; files deleted automatically after 2 hours

Engines (all inside the worker unless noted): pdf-lib, sharp, qpdf (WebAssembly), pdf.js with
@napi-rs/canvas, Tesseract.js (English data bundled, offline), pptxgenjs, and Gotenberg in its
own container: LibreOffice for Office files and PDF/A, Chromium for HTML. Signing uses
@signpdf with node-forge; AI and translation services are called over HTTPS only when set up.

## Project Structure

```
omniconvert/
├── client/            # Next.js web app (Phase 6)
│   ├── src/app/           # Routes: landing, /tools/[slug], /login, /register
│   ├── src/components/    # ui/ (design system), layout/, home/, tool/, auth/
│   ├── src/lib/           # API client, catalogue loader, validation, formatting
│   └── test/              # Vitest + Testing Library + axe
├── server/            # Express backend — scaffolded in Phase 3/4
│   ├── src/
│   │   ├── config/        # Env loading, DB connection (db.js)
│   │   ├── controllers/   # HTTP request handlers (thin layer)
│   │   ├── database/      # Migrations, schema SQL, query helpers
│   │   ├── middleware/    # authMiddleware.js, error handlers, upload guards
│   │   ├── routes/        # Express routers mapping URLs → controllers
│   │   ├── services/      # Business logic: PDF merge, image→PDF conversion
│   │   ├── utils/         # Backend helpers (token signing, file cleanup)
│   │   └── validators/    # Request body / file validation schemas
│   └── uploads/           # Temporary upload scratch space (gitignored)
├── ARCHITECTURE.md    # Phase 1 blueprint — the governing spec
└── .gitignore
```

## Development Lifecycle

Requirements are governed by **OC-SRS-001 v1.1** (the single source of truth; see the amendment note in [ARCHITECTURE.md](ARCHITECTURE.md)). The MVP is delivered in these phases of the Master Implementation Plan:

| Phase | Deliverable | Status |
|---|---|---|
| 0 | Repository, tooling & alignment fixes (`/api/v1/health`, env validation, logging, CI) | ✅ Done |
| 1 | Database migrations (extended `history`, `files`, `guest_sessions`, `usage_events`) | ✅ Done |
| 2 | Auth & guest sessions API | ✅ Done |
| 3 | Object storage (Backblaze B2, S3 API), upload API & 2-hour retention | ✅ Done |
| 4 | Async task engine (Redis/BullMQ worker) & 2-hour retention | ✅ Done |
| 5 | Conversion framework + Merge PDF, Image → PDF | ✅ Done |
| 5A | Worker containers + Gotenberg + high-fidelity Word → PDF (CR-12) | 🟡 Built; live Gotenberg check pending |
| 6 | Frontend foundation & premium design system (Next.js, CR-14) | ✅ Done |
| 7 | Frontend core flow (upload → workspace → processing → result) | ✅ Done (PDF previews, per-image rotate) |
| 8 | Accounts UI, dashboard & trust pages | ✅ Done (dashboard, account settings, security page) |
| 9 | MVP hardening, QA & launch | ✅ Hardening done; launch follows [DEPLOYMENT.md](DEPLOYMENT.md) |
| 10 | Redis-backed rate limits, light / heavy / office queues, sealed task passwords | ✅ Done |
| 11 | Excel and PowerPoint → PDF (Gotenberg) with the fidelity check | 🟡 Built; tested against a Gotenberg stand-in, live check pending |
| 12 | Split, Compress, PDF → JPG, Rotate, Protect, Unlock | ✅ Done |
| 13 | Share links, Sign in with Google, password change, command palette | ✅ Built; Google needs your OAuth keys |
| 14 | Premium plan: Paddle checkout, signed webhooks, upgrade UI, Pricing page | ✅ Built; test checkout until Paddle keys are set |
| 15 | OWASP ASVS L2 review, Sentry, load tests, golden-corpus harness ([SECURITY.md](SECURITY.md)) | 🟡 Done; golden corpus needs documents and Gotenberg |
| 16 | PDF → Word / Excel / PowerPoint (best effort), OCR, PDF/A | 🟡 Built; PDF/A tested against a Gotenberg stand-in |
| 17 | Edit PDF, PDF Forms, Redact (verified removal), Compare | ✅ Done |
| 18 | Scan to PDF, PDF → Markdown, Workflows, Google Drive / Dropbox import | ✅ Built; Drive and Dropbox need your keys |
| 19 | Remaining v1 tools: Organize, Page numbers, Watermark, HTML → PDF, Repair, Crop | 🟡 Built; HTML → PDF tested against a Gotenberg stand-in |
| — | Former "Future" tools: Sign PDF, AI Summarizer, Translate PDF (CR-15) | 🟡 Built; AI and translation need your keys |

## Getting Started

Requires Node.js 20+ (see `.nvmrc`).

1. Install dependencies from the repository root: `npm install`
2. Copy `server/.env.example` to `server/.env` and fill in the values (never commit `server/.env`).
3. Create or update the database tables: `npm run migrate:up -w server`
4. Start the API in development: `npm run dev`, then open `/api/v1/health` on the port set in `server/.env`.
5. In a second terminal, start the worker that processes tasks: `npm run dev:worker`. It reads the same `server/.env`.
6. In a third terminal, start the website: `npm run dev:client`, then open http://localhost:3000. `CLIENT_URL` in `server/.env` must be `http://localhost:3000`; see `client/.env.example` to point the site at another API.
7. For Word → PDF, start the Office engine with Docker Desktop running: `docker compose up -d gotenberg`, and set `GOTENBERG_URL=http://localhost:3001` in `server/.env`. It listens on this computer only.

To put the site online for free (Render for the website and API, an Oracle Cloud Always Free VM for the worker and Gotenberg), follow [DEPLOYMENT.md §A](DEPLOYMENT.md#a-free-deployment-render--oracle-cloud). A paid setup with your own domain is described there too.

Other scripts (run from the root): `npm test`, `npm run lint`, `npm run typecheck`, `npm run format`, `npm run build:client`. New migrations: `npm run migrate:create -w server -- <name>` (SQL files in `server/migrations`).
