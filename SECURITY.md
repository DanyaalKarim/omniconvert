# OmniConvert — Security

## Reporting a problem

Please report security issues privately to the address published on the website's
`/security` page (to be added before launch, see DEPLOYMENT.md §1.3). Do not open a public
GitHub issue. We aim to reply within 3 working days.

---

## OWASP ASVS Level 2 review (Phase 15)

Requirement: SRS OC-SRS-001 NFR-SEC-11 (ASVS Level 2 for authentication, session management,
access control and input validation). Reviewed against OWASP ASVS 5.0 on 10 Dec 2026, by reading
the code and the automated tests listed below. The headings follow ASVS areas; "Test" names the
test file that checks the control.

Legend: ✅ in place · 🔧 fixed in this phase · ⚠️ open (see the table at the end)

### Authentication

| Control | Status | Where | Test |
| --- | --- | --- | --- |
| Passwords at least 8 characters, no maximum below 64; a list of common passwords is refused | ✅ | `authValidators.js` (8 characters to 72 bytes: bcrypt's limit) | `auth.test.js` |
| Passwords stored with bcrypt, cost 12; never returned, logged or stored in task options | ✅ | `userService.js`, migration rule `history_options_no_password` | `auth.test.js`, `migrations.test.js` |
| Login failures give one generic message; unknown emails take as long as wrong passwords | ✅ | `verifyCredentials` (dummy hash) | `auth.test.js` |
| Sign-in attempts rate-limited per IP (10 a minute), shared across API instances | ✅ | `rateLimits.js` (Redis) | `rateLimits.test.js` |
| Users can change their password; the current one is required | 🔧 | `POST /account/password` | `accounts.test.js` |
| Google sign-in: authorization code flow with PKCE, `state` and `nonce` checked, ID token signature, issuer, audience and expiry verified, unverified emails refused | 🔧 | `googleService.js`, `authController.js` | `accounts.test.js` |
| Account pre-hijacking: linking Google to an existing email removes that account's password and ends its sessions, so whoever registered the address first loses access | 🔧 | `findOrCreateGoogleUser` | `accounts.test.js` |
| Redirect after sign-in only to a path on our own site | 🔧 | `safeRedirect` | `accounts.test.js` |
| Password reset and email verification | ⚠️ O-1 | needs an email provider | — |
| Multi-factor sign-in | ⚠️ O-2 | not built yet (deferred from Phase 18) | — |

### Session management

| Control | Status | Where | Test |
| --- | --- | --- | --- |
| Session token in an `HttpOnly`, `SameSite=Lax` cookie, `Secure` in production; never in URLs | ✅ | `cookies.js` | `auth.test.js` |
| Signed tokens (HS256) with key IDs, so the secret can be rotated without signing everyone out | ✅ | `tokenService.js` | `authUnits.test.js` |
| Changing the password ends every other session; this one continues | 🔧 | `sessions_valid_after` | `accounts.test.js` |
| "Sign out of all devices" | 🔧 | `POST /auth/logout-all`, Account → Security | `accounts.test.js` |
| Sign out removes the cookie | ✅ | `POST /auth/logout` | `auth.test.js` |
| Tokens last 7 days with no server-side list; a stolen token works until it expires or the owner signs out everywhere | ⚠️ O-3 | `tokenService.js` | — |

### Access control

| Control | Status | Where | Test |
| --- | --- | --- | --- |
| Every file, task, history and share query is filtered by the owner (account or guest session); anything else answers 404, so IDs cannot be probed | ✅ | `findOwnedTask`, `fileService.js`, `shareService.js` | `tasks.test.js`, `files.test.js`, `shares.test.js` |
| Share links: 128-bit random tokens, only a SHA-256 hash stored, expire with the files, revoked by "Delete now", "Stop sharing" and clearing history; unknown, revoked and malformed tokens answer identically; share pages are never indexed and send no Referer | 🔧 | `shareService.js`, `next.config.ts` | `shares.test.js` |
| Plans change only from payment webhooks whose HMAC signature and timestamp (5 minutes) check out; each event applies once; older events never overwrite newer ones | 🔧 | `billingService.js`, `billing/paddle.js` | `billing.test.js` |
| The development payment stand-in cannot run in production (the API refuses to start) | 🔧 | `config/env.js` | `env.test.js` |
| State-changing requests from other websites refused (Origin check) and CORS limited to the website | ✅ | `originCheck.js`, `app.js` | `auth.test.js` |

### Input validation and files

| Control | Status | Where | Test |
| --- | --- | --- | --- |
| Every JSON body checked against a strict schema (unknown fields refused) | ✅ | `zod` validators | API tests |
| Uploads: type detected from content, size limits per plan, damaged files refused, random storage keys, display names cleaned | ✅ | `fileService.js` | `files.test.js` |
| Raw webhook bodies limited to 1 MB; JSON bodies to 1 MB | ✅ | `app.js` | — |
| Office macros never run (LibreOffice inside Gotenberg, no network) | ⚠️ O-4 | `docker/gotenberg` | live check pending |

### Cryptography and data protection

| Control | Status | Where | Test |
| --- | --- | --- | --- |
| Passwords for Protect / Unlock PDF sealed with AES-256-GCM on their way to the worker | ✅ | `secretBox.js` | `pdfTools.test.js` |
| Files deleted 2 hours after each task (5-minute job, hourly sweep, 1-day bucket rule) | ✅ | `expiryService.js` | `tasks.test.js` |
| Deleting an account deletes its stored files at once, not at the next sweep (found in the Phase 15 live run) | 🔧 | `authController.js` | `shares.test.js` |
| Only payment-provider IDs and status stored; card details never reach OmniConvert | 🔧 | `subscriptions` table | `billing.test.js` |
| Encryption at rest in the bucket | ⚠️ O-5 | Backblaze setting | — |

### Errors, logging and monitoring

| Control | Status | Where | Test |
| --- | --- | --- | --- |
| No stack traces or internal messages to users in production | ✅ | `errorHandler.js` | `health.test.js` |
| Logs never contain cookies, tokens, passwords or file names | ✅ | `logger.js` redaction | — |
| Error tracking (Sentry) on API, worker and website, off unless a DSN is set; reports carry no cookies, headers, bodies, query strings, emails, share tokens or breadcrumbs, and only unexpected errors are sent | 🔧 | `errorTracking.js`, `ErrorTracking.tsx` | `errorTracking.test.js` |

### Configuration

| Control | Status | Where | Test |
| --- | --- | --- | --- |
| The API refuses to start with missing or weak production settings | ✅ | `config/env.js` | `env.test.js` |
| Security headers on the API (helmet) and the website (CSP, frame denial, nosniff, HSTS) | ✅ | `app.js`, `next.config.ts` | `auth.test.js` |
| `npm audit` at 0 advisories; CI fails on moderate or worse | ✅ | CI workflow | CI |

### Open items

| # | Item | Risk | Plan |
| --- | --- | --- | --- |
| O-1 | No password reset or email verification | A user who forgets a password-only account's password cannot recover it | Add an email provider (v1); then reset links (single use, 30 minutes) and verification |
| O-2 | No multi-factor sign-in | Password-only accounts rely on the password | Deferred from Phase 18 (authenticator app, with recovery codes); Google accounts already get Google's |
| O-3 | Stateless 7-day tokens | A stolen cookie works until it expires | "Sign out of all devices" ends it today; shorter tokens with refresh rotation when MFA arrives |
| O-4 | Live macro check against Gotenberg not yet run | A macro could run inside the isolated Gotenberg container | Run the macro test in the deployment smoke test (DEPLOYMENT.md §4) |
| O-5 | Bucket default encryption not confirmed | Files at rest on Backblaze | Turn on SSE-B2 before launch (DEPLOYMENT.md §1.3) |
| O-6 | Registration says when an email is already registered | Someone can test whether an address has an account | Accepted for usability; sign-up is rate-limited |
| O-7 | Account deletion asks for the email, not the password | Someone at an unlocked, signed-in computer could delete the account | Ask for the password (or Google again) before deletion, v1 |
| O-9 | HTML → PDF loads the page's public web resources | A page could make Gotenberg fetch outside addresses | JavaScript is off; private networks, this machine and cloud metadata are blocked by Gotenberg's deny-list (docker-compose.yml, render.yaml); Gotenberg has no other access |
| O-10 | OCR and PDF → Office run on untrusted PDFs | A crafted PDF could exploit pdf.js or Tesseract | Both run in the worker with no secrets beyond its own; pdf.js has eval off; one-hour job limits; keep dependencies updated |
| O-11 | AI Summarizer and Translate PDF send document text to an outside service | The provider sees the text | Premium-only; only text, one task at a time, keys only on the worker, sent in headers over HTTPS; the tool page and /security say so; choose terms that exclude keeping or training (DEPLOYMENT.md §2.6). The document text is wrapped and marked as untrusted in the AI prompt, and the answer is used only as plain text |
| O-12 | Signatures with the self-signed certificate show as "not verified" | Recipients cannot tell who signed from the certificate | Valid and tamper-evident today; add an AATL document-signing certificate (SIGNING_P12_*) for trusted signatures. The signature picture is sealed like a password and never stored |
| O-8 | The website's CSP allows inline scripts | Weakens XSS protection if a bug ever injects HTML | Needed by Next.js streaming; revisit with per-request nonces |

---

## Load and performance checks (Phase 15)

| Command | Checks | Last result (development laptop, 10 Dec 2026) |
| --- | --- | --- |
| `npm run loadtest:api` | NFR-PERF-03: non-processing endpoints ≤ 300 ms p95 (reports p97.5) | 4/4 routes pass, p97.5 26–39 ms at 20 connections |
| `npm run loadtest:processing` | NFR-PERF-04/05 at 1/8 size (`-- --full` for the SRS sizes) | 6/6 tools pass, slowest 0.46 s |
| `npm run test:golden` | FR-T12-05 golden corpus, NFR-PERF-08 (needs Gotenberg and a corpus) | Not yet run: no corpus and no Docker |

Run the API load test against staging too (`npm run loadtest:api -- https://<staging-api>`), never
against production at busy times.
