# Omniconvert — Architecture & Requirements Blueprint

> **Project:** Omniconvert — a professional full-stack file-conversion platform (I Love PDF clone)
> **Phase:** 1 — Planning & Requirements
> **Status:** FINALIZED BLUEPRINT — this document governs all subsequent phases (2–12).
> **Last updated:** 2026-11-05

---

## 1. Tech Stack Overview

| Layer | Technology | Notes |
|---|---|---|
| Frontend | React.js (Vite), Tailwind CSS, React Router, Axios | SPA, client-side routing, component-based UI |
| Backend | Node.js, Express.js | REST API, stateless design |
| Database | PostgreSQL (Neon.tech) | Serverless, connection via pooled SSL |
| Auth | JWT (access tokens) + bcrypt (password hashing) | HttpOnly cookie or `Authorization: Bearer` header |
| File Processing | `pdf-lib` (merge), `pdfkit` + `sharp` (image → PDF) | Pure-JS pipeline; no external conversion services in MVP |
| File Storage | Temporary disk storage (`/tmp/omniconvert`) | Cleaned after processing; MVP does **not** persist file bytes |

### Architecture at a glance

```
[ React SPA (Vite + Tailwind) ]
        │  HTTPS / JSON (Axios)
        ▼
[ Express REST API ]
   ├── Auth middleware (JWT verify)
   ├── Validation layer (zod/express-validator)
   ├── Conversion service (pdf-lib / pdfkit)
   └── DB layer (pg Pool → Neon PostgreSQL)
                     │
        [ users ]  [ history ]   ← only two MVP tables
```

Design principle: **stateless API**. Files are processed in-memory/on-temp-disk and deleted immediately; only metadata (filenames, sizes, status) is written to `history`. This keeps the MVP secure, cheap, and simple.

---

## 2. Finalized Features List (MVP Scope)

### 2.1 In scope — MVP

| # | Feature | Description |
|---|---|---|
| F1 | **User Registration** | Email + password sign-up; bcrypt-hashed passwords; duplicate email rejected. |
| F2 | **User Login / Logout** | JWT issued on login; logout clears token client-side (and cookie). |
| F3 | **Protected Routes** | Dashboard, history, and conversions require an authenticated session. |
| F4 | **Merge PDF** | Upload 2–20 PDFs, reorder them, merge into a single downloadable PDF. |
| F5 | **Image to PDF** | Upload 1–30 images (JPG / PNG / WEBP), reorder, optionally choose page size/orientation, output one PDF. |
| F6 | **User History Dashboard** | Per-user list of past conversions: tool used, input file count/names, output size, status, timestamp; re-download not included in MVP (files are deleted) — history is a record, not a vault. |
| F7 | **Basic Error UX** | Inline validation, toast notifications, friendly failure states on every API error. |

### 2.2 Explicitly out of scope for MVP (Phase backlog)

Split PDF, compress PDF, PDF → Word, Word → PDF, PDF → JPG, per-file download of past results (requires object storage), password-protected PDFs, sharing links, billing/premium tiers, rate limiting dashboard, i18n.

> These are logged so Phase 2 (schema design) and Phase 6+ (feature work) never drift scope silently.

---

## 3. User Journeys

### Journey A — New user: sign-up → first conversion

```
1. Lands on homepage → sees tool cards (Merge PDF, Image to PDF).
2. Clicks "Merge PDF" → prompted to sign in (guest use not supported in MVP).
3. Registers (email, password) → auto-login → redirected back to Merge page.
4. Drag-and-drops 3 PDF files → thumbnails/list appear.
5. Reorders files by drag → clicks "Merge".
6. Progress state → success state → "Download merged.pdf".
7. Lands on Dashboard → new history row visible.
```

### Journey B — Returning user: dashboard → repeat tool

```
1. Opens app → session restored (valid JWT) → Dashboard shows history.
2. Reviews recent conversions (tool, files, date, status).
3. Clicks "Image to PDF" quick-action card.
4. Uploads 8 photos → selects A4 portrait → converts → downloads.
5. History row appended automatically.
```

### Journey C — Returning user: login with expired session

```
1. Token expired → API returns 401.
2. Axios interceptor clears stale session → redirects to /login.
3. Re-authenticates → returns to the page they were on (redirect param).
```

### Journey D — Failure paths (must be designed for)

- Oversized file (>25 MB) or wrong MIME type → rejected client-side **and** server-side.
- Merge of 0 or 1 files → validation error before any processing.
- Conversion crash (corrupt PDF) → job marked `failed` in history, user sees retry CTA.

---

## 4. Database Design (PostgreSQL / Neon)

Two tables in MVP. `snake_case` naming, `id` as `uuid`, timestamps in UTC.

### 4.1 `users`

| Column | Type | Constraints | Notes |
|---|---|---|---|
| `id` | `uuid` | PK, default `gen_random_uuid()` | Used in JWT `sub` claim |
| `email` | `citext` | UNIQUE, NOT NULL | Case-insensitive; login identity |
| `password_hash` | `text` | NOT NULL | bcrypt, cost factor 12 |
| `display_name` | `varchar(80)` | NULL | Optional, set at signup |
| `created_at` | `timestamptz` | NOT NULL, default `now()` | |
| `updated_at` | `timestamptz` | NOT NULL, default `now()` | Trigger-maintained |

```sql
CREATE EXTENSION IF NOT EXISTS citext;
CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE users (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email         citext UNIQUE NOT NULL,
  password_hash text NOT NULL,
  display_name  varchar(80),
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now()
);
```

### 4.2 `history`

| Column | Type | Constraints | Notes |
|---|---|---|---|
| `id` | `uuid` | PK, default `gen_random_uuid()` | |
| `user_id` | `uuid` | FK → `users(id)` ON DELETE CASCADE, NOT NULL | |
| `tool` | `varchar(32)` | NOT NULL, CHECK (`merge_pdf`, `image_to_pdf`) | Extensible enum for future tools |
| `status` | `varchar(16)` | NOT NULL, CHECK (`success`, `failed`) | |
| `input_files` | `jsonb` | NOT NULL | `[{ "name": "a.pdf", "size_kb": 213 }, ...]` |
| `output_filename` | `varchar(255)` | NULL | Set only on success |
| `output_size_kb` | `integer` | NULL | Set only on success |
| `error_message` | `text` | NULL | Set only on failure |
| `created_at` | `timestamptz` | NOT NULL, default `now()` | Dashboard sorts on this |

```sql
CREATE TABLE history (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id          uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  tool             varchar(32) NOT NULL CHECK (tool IN ('merge_pdf','image_to_pdf')),
  status           varchar(16) NOT NULL CHECK (status IN ('success','failed')),
  input_files      jsonb NOT NULL,
  output_filename  varchar(255),
  output_size_kb   integer,
  error_message    text,
  created_at       timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_history_user_created ON history (user_id, created_at DESC);
```

**Retention note:** only metadata is stored — never raw file bytes. Passwords are never logged. This is a privacy-by-design decision for Phase 1 and must be revisited before adding per-user file storage.

---

## 5. API Endpoints (REST)

Base URL: `/api/v1`. All request/response bodies are JSON; file uploads use `multipart/form-data`. Authenticated endpoints require `Authorization: Bearer <jwt>`.

### 5.1 Auth

| Method | Endpoint | Auth | Body | Success response | Key errors |
|---|---|---|---|---|---|
| `POST` | `/auth/register` | — | `{ email, password, displayName? }` | `201 { user, token }` | `409` email taken, `400` validation |
| `POST` | `/auth/login` | — | `{ email, password }` | `200 { user, token }` | `401` bad credentials |
| `POST` | `/auth/logout` | ✔ | — | `204` | — |
| `GET` | `/auth/me` | ✔ | — | `200 { user }` | `401` invalid/expired token |

### 5.2 Tools

| Method | Endpoint | Auth | Request | Success response | Key errors |
|---|---|---|---|---|---|
| `POST` | `/tools/merge-pdf` | ✔ | `multipart`: `files[]` (2–20 PDFs, ≤25 MB each, ≤80 MB total) | `200` binary `application/pdf` + header `X-History-Id` | `400` count/type/size, `422` corrupt PDF, `500` |
| `POST` | `/tools/image-to-pdf` | ✔ | `multipart`: `files[]` (1–30 images), fields `pageSize` (`a4`/`letter`/`fit`), `orientation` (`portrait`/`landscape`) | `200` binary PDF + header `X-History-Id` | `400` type/size, `422` unreadable image, `500` |

> MVP returns the PDF directly as a streamed response (single round trip). Every tool call — success **or** failure — writes a `history` row; `X-History-Id` lets the client refresh the dashboard row optimistically.

### 5.3 History

| Method | Endpoint | Auth | Query | Success response |
|---|---|---|---|---|
| `GET` | `/history` | ✔ | `?page=1&limit=20&tool=` | `200 { items: [...], page, total, totalPages }` |
| `DELETE` | `/history/:id` | ✔ | — | `204` (row must belong to caller, else `404`) |

### 5.4 System

| Method | Endpoint | Auth | Purpose |
|---|---|---|---|
| `GET` | `/health` | — | Liveness probe: API + DB connectivity check |

**Conventions (bind all later phases):** every error uses `{ "error": { "code", "message", "details?" } }`; validation before processing; JWT expiry 7 days in MVP with secret in `.env` (`JWT_SECRET`, never committed); rate limiting to be introduced in Phase 11 (hardening) — flagged here so endpoint design stays compatible.

---

## 6. Frontend Route Map

| Route | Page | Access |
|---|---|---|
| `/` | Homepage (tool cards) | Public |
| `/login` | Login | Public (redirect if authed) |
| `/register` | Sign-up | Public (redirect if authed) |
| `/dashboard` | User history dashboard | Protected |
| `/tools/merge-pdf` | Merge PDF tool | Protected |
| `/tools/image-to-pdf` | Image to PDF tool | Protected |
| `*` | 404 | Public |

Shared layout: `Navbar` + `ToastHost` + page content. Protected routes wrapped in `<RequireAuth>`. Axios instance with base URL, auth header injection, and 401 → logout interceptor.

---

## 7. UI Wireframes (Text-Based)

### 7.1 Navbar (global)

```
┌──────────────────────────────────────────────────────────────────────┐
│  ◈ Omniconvert          Home   Tools ▾        [Dashboard] [Logout]   │  authed
│  ◈ Omniconvert          Home                       [Log in] [Sign up]│  guest
└──────────────────────────────────────────────────────────────────────┘
```

### 7.2 Dashboard page (`/dashboard`)

```
┌──────────────────────────────────────────────────────────────────────┐
│  Dashboard                                    Hi, <display name> 👋  │
│                                                                      │
│  ┌─ Quick actions ─────────────────────────────────────────────────┐ │
│  │  ┌───────────────┐   ┌───────────────┐                          │ │
│  │  │ ⇲ Merge PDF   │   │ 🖼 → PDF      │   (card buttons → tools) │ │
│  │  │ merge pdfs…   │   │ images → pdf… │                          │ │
│  │  └───────────────┘   └───────────────┘                          │ │
│  └─────────────────────────────────────────────────────────────────┘ │
│                                                                      │
│  Conversion history                          Filter: [All tools ▾]   │
│  ┌────────────────────────────────────────────────────────────────┐  │
│  │ TOOL        │ FILES              │ RESULT        │ STATUS│ ⋅⋅⋅ │  │
│  ├────────────────────────────────────────────────────────────────┤  │
│  │ Merge PDF   │ report.pdf, +2     │ merged_0412…  │ ✅    │  🗑 │  │
│  │             │ (3 files, 4.2 MB)  │ 3.9 MB · 12 Nov│       │     │  │
│  │ Image→PDF   │ IMG_01…IMG_08      │ images_0410…  │ ✅    │  🗑 │  │
│  │             │ (8 files, 11 MB)   │ 6.1 MB · 10 Nov│      │     │  │
│  │ Merge PDF   │ scan-broken.pdf    │ —             │ ❌    │  🗑 │  │
│  │             │ (1 attempt)        │ Failed · 9 Nov│       │     │  │
│  └────────────────────────────────────────────────────────────────┘  │
│                                ‹ 1  2  3 ›     20 per page           │
│                                                                      │
│  [ empty state: "No conversions yet — try Merge PDF" + CTA button ]  │
└──────────────────────────────────────────────────────────────────────┘
```

Key interactions: rows sorted newest-first; `🗑` deletes with confirm; filter re-queries `/history?tool=`; pagination server-side; loading = skeleton rows; 401 = redirect to login.

### 7.3 Tool page — Merge PDF (`/tools/merge-pdf`)

```
┌──────────────────────────────────────────────────────────────────────┐
│  ⇲ Merge PDF                                                         │
│  Combine multiple PDFs into one document. Order matters.             │
│                                                                      │
│  ┌  ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ┌ │
│    ⬆  Drop PDF files here      or      [ Browse files ]              │
│       PDF only · 2–20 files · max 25 MB each                        │
│  └ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ┘ │
│                                                                      │
│  Selected files                        (drag ⇅ to reorder)           │
│  ┌──────────────────────────────────────────────────────────────┐    │
│  │ ⠿  1. cover.pdf          212 KB        [ ✕ ]                 │    │
│  │ ⠿  2. body.pdf           1.4 MB        [ ✕ ]                 │    │
│  │ ⠿  3. appendix.pdf       890 KB        [ ✕ ]                 │    │
│  └──────────────────────────────────────────────────────────────┘    │
│                                    Total: 2.5 MB                     │
│                                                                      │
│                      [ ⟳ Clear ]   [  Merge PDF  ]   ← primary CTA   │
│                                                                      │
│  ── after click ──                                                   │
│  ⏳ Merging 3 files…  [progress bar]                                 │
│  ✅ Done!  merged.pdf (2.4 MB)     [ ⬇ Download ]  [ Start over ]    │
└──────────────────────────────────────────────────────────────────────┘
```

### 7.4 Tool page — Image to PDF (`/tools/image-to-pdf`)

Same skeleton as 7.3 with two deltas:

```
│  ⬆ Drop images (JPG, PNG, WEBP) · 1–30 files · max 25 MB each        │
│  ┌ Options ────────────────────────────────────────────────────┐     │
│  │ Page size:   ( ) A4   ( ) US Letter   ( ) Fit to image      │     │
│  │ Orientation: ( ) Portrait   ( ) Landscape                   │     │
│  └─────────────────────────────────────────────────────────────┘     │
│  Selected: thumbnail grid (⠿ drag ⇅ to reorder, ✕ to remove)         │
```

States shared by both tool pages: `idle → files selected → uploading/processing → success | error`. Disable CTA when file count is out of range. Errors render inline in a red banner with the server `error.message`; success auto-appends the dashboard history row (via `X-History-Id` refetch or simple time-based refresh).

---

## 8. Security & Non-Functional Requirements (MVP floor)

- **Passwords:** bcrypt cost 12; min 8 chars; never returned in any API response (`password_hash` stripped at DTO layer).
- **JWT:** `sub` = user uuid, 7-day expiry; secret only in env; all `/tools/*` and `/history*` routes behind auth middleware.
- **Uploads:** strict MIME + extension + size checks server-side (client checks are UX only); files processed then deleted within the request lifecycle.
- **DB:** Neon SSL pooled connection; `.env` (`DATABASE_URL`, `JWT_SECRET`, `PORT`, `CLIENT_URL`) gitignored from Phase 2 onward; SQL only via parameterized queries.
- **CORS:** locked to `CLIENT_URL` origin with credentials.
- **History privacy:** deleting an account cascades history; users can delete individual rows.

## 9. 12-Phase Lifecycle — Mapping

| Phase | Deliverable | Governing section of this doc |
|---|---|---|
| 1 | Planning & requirements | ✅ this document |
| 2 | DB schema + migrations | §4 |
| 3 | Backend scaffold (Express, config, middleware) | §1, §5.4 |
| 4 | Auth API (register/login/me) | §5.1 |
| 5 | Frontend scaffold (Vite, Tailwind, Router, Axios) | §6 |
| 6 | Auth UI (login/register, RequireAuth, interceptors) | §3 A/C, §6 |
| 7 | Merge PDF API + service | §5.2, §7.3 |
| 8 | Image → PDF API + service | §5.2, §7.4 |
| 9 | Tool pages UI | §7.3–7.4 |
| 10 | History API + Dashboard UI | §5.3, §7.2 |
| 11 | Hardening (validation, rate limiting, errors) | §8 |
| 12 | Testing, docs, deployment | §8, plus new DEPLOYMENT.md |

Any deviation from this blueprint requires an explicit amendment note here before implementation.
