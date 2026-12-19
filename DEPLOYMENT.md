# OmniConvert — Production Deployment Guide

Document: OC-DEP-001 · Implements OC-SRS-001 v1.1 §2.4, §5, Appendix D

There are two ways to put OmniConvert online:

- **§A — Free (current):** everything on Render's free plan, no card and no custom domain.
- **§1–§5 — Paid, with your own domain:** Render paid plans and Vercel (`deploy/render-paid.yaml`).

---

## A. Free deployment: Render only (no card)

| Part                     | Where                                     | Notes                                                       |
| ------------------------ | ----------------------------------------- | ----------------------------------------------------------- |
| Website (`client/`)      | Render free web service `omniconvert-web` | Also forwards `/api/v1/*` to the API (same address)          |
| API + worker             | Render free web service `omniconvert-api` | Worker runs inside the API process (`EMBEDDED_WORKER=true`) |
| Office engine            | Render free web service `omniconvert-office` | `docker/office-light`, 512 MB (§A.5)                     |
| Database / queue / files | Neon · Upstash Redis · Backblaze B2       | Already set up (free plans, no card)                        |

```
 Browser ──https──▶ omniconvert-web.onrender.com ──/api/v1──▶ omniconvert-api.onrender.com
                     (Next.js, SEO pages, proxy)                (Express API + worker)
                                                                  │        │        │
                                                                Neon   Upstash   Backblaze B2
```

**What works:** all 32 tools once `omniconvert-office` runs (§A.5); AI Summarizer and Translate PDF also
need a key (§2.6). `docker/office-light` runs LibreOffice and headless Chromium one job at a time, so
it fits a free service's 512 MB, where Gotenberg does not. Without it, set
`OFFICE_TOOLS_DISABLED=true` on the API and the website: the five tools (Word, Excel, PowerPoint and
HTML → PDF, PDF → PDF/A) are then shown as temporarily unavailable.

**Open to everyone:** `ALL_TOOLS_OPEN=true` on both services lets visitors use every tool without an
account. Without it, Edit PDF, PDF Forms, Sign PDF and HTML → PDF need a free account, and seven tools
need Premium, which nobody can buy until Paddle is set up.

**Why the website forwards the API.** `onrender.com` is on the Public Suffix List, so browsers treat
`omniconvert-web.onrender.com` and `omniconvert-api.onrender.com` as unrelated sites and refuse the
API's sign-in and guest cookies. With `API_PROXY_TARGET` set, the browser only talks to the website;
`client/src/app/api/v1/[...path]/route.ts` streams each request to the API (uploads, downloads,
redirects and cookies included). The visitor's address is passed on in a header that the API trusts
only with the shared `WEB_PROXY_KEY`.

**Limits of the free plan**

- Free services sleep after 15 minutes without visitors; the first visit after that takes about a
  minute while both wake up. While the API sleeps, its worker sleeps too: queued work and the 2-hour
  clean-up resume when it wakes. The Backblaze lifecycle rule (1 day) is the safety net.
- 750 free instance hours a month are shared by all three services; sleeping keeps them within it.
- One job of each kind runs at a time (`WORKER_*_CONCURRENCY=1`). Measured locally: the API and
  worker together use about 130 MB idle and about 155 MB while compressing and converting.
- Production shares the Neon database, Upstash database and Backblaze bucket used in development.

### A.1 Accounts (you)

| Account                 | Used for                        | Card? |
| ----------------------- | ------------------------------- | ----- |
| GitHub                  | Code; Render deploys from it    | No    |
| Render                  | Website, API and worker         | No (sign up with GitHub) |
| Neon, Upstash, Backblaze| Database, queue, files          | No (already created) |

### A.2 Create the services on Render (you, about 15 minutes)

1. Merge the deployment pull request into `main`.
2. Sign in at <https://dashboard.render.com> with GitHub and allow access to the `omniconvert`
   repository.
3. **New → Blueprint →** pick `omniconvert`, branch `main`. Render reads `render.yaml` and lists
   `omniconvert-api`, `omniconvert-office` and `omniconvert-web`.
4. In a terminal in the repository, print the values for the form (this shows secrets, so run it
   yourself and paste each value into the matching field):

   ```powershell
   node deploy/production-env.mjs render
   ```

   Leave every other empty field empty: Google, Paddle, Sentry, AI, Translate and signing are
   placeholders (§2.3–2.6).
5. **Apply.** The first builds take about 10 minutes.
6. If Render gave a service a different address (a suffix such as `omniconvert-web-ab12`), run
   `node deploy/production-env.mjs render https://<web>.onrender.com https://<api>.onrender.com`
   and update `CLIENT_URL`, `API_PUBLIC_URL`, `GOTENBERG_URL` (API) and `NEXT_PUBLIC_SITE_URL`, `API_PROXY_TARGET`,
   `API_URL` (website) under each service's **Environment** tab, then **Manual Deploy**.

### A.3 Check the live site

1. `https://<web>/api/v1/health` → `"database":"connected","storage":"connected","queue":"connected"`.
2. Merge two PDFs as a guest; download; *Delete now* → the download link expires.
3. Compress PDF, PDF → JPG, Edit PDF and Word → PDF finish.
4. Sign up, sign out, sign in; the Dashboard lists the tasks.
5. `https://<web>/robots.txt` and `/sitemap.xml` show the live address.

### A.4 Search engines

Add the site to Google Search Console (*URL prefix* property) and submit `https://<web>/sitemap.xml`.

### A.5 The Office engine (`omniconvert-office`)

A third free web service built from `docker/office-light`. A new Blueprint creates it. To add it to
services that already run:

1. **New → Web Service →** this repository, branch `main`, language **Docker**, region Singapore, plan
   **Free**, Dockerfile path `docker/office-light/Dockerfile`, Docker context `docker/office-light`,
   health check `/health`.
2. Give it `OFFICE_ENGINE_KEY` (Render's **Generate** button). The address is public; the key keeps
   strangers out.
3. On the API set `GOTENBERG_URL` to the new service's address, the same `OFFICE_ENGINE_KEY`, and
   `OFFICE_TOOLS_DISABLED=false`. On the website set `OFFICE_TOOLS_DISABLED=false`. Redeploy both.

It sleeps like the other two; the first document after a quiet spell waits for it to wake. Pages in
HTML → PDF are printed without scripts or network, so pictures must be inside the file.

### A.6 A bigger machine instead

Needs one machine with at least 2 GB of memory for the worker and Gotenberg. The free options all
need a card for identity checks; Oracle Cloud's Always Free Ampere VM (4 cores, 24 GB) is the best
fit, and `deploy/oracle/` is ready for it:

1. Create the VM: Ubuntu 24.04, shape VM.Standard.A1.Flex (4 OCPUs, 24 GB), public IPv4, and save
   the generated SSH key. No inbound ports are needed: the worker only connects out.
2. `node deploy/production-env.mjs worker`, then replace `TASK_SECRET_KEY` in
   `deploy/oracle/worker.env` with the API's value from Render (**Environment** tab).
3. Copy and start:

   ```powershell
   $ip = "<public IP>"; $key = "$HOME\.ssh\omniconvert-oracle.key"
   scp -i $key deploy/oracle/setup.sh ubuntu@${ip}:~/
   ssh -i $key ubuntu@$ip "sudo mkdir -p /opt/omniconvert/deploy/oracle && sudo chown -R ubuntu /opt/omniconvert"
   scp -i $key deploy/oracle/worker.env ubuntu@${ip}:/opt/omniconvert/deploy/oracle/worker.env
   ssh -i $key ubuntu@$ip "bash setup.sh"
   ```

   The logs (`sudo docker compose -f /opt/omniconvert/deploy/oracle/docker-compose.yml logs worker`)
   should show *Gotenberg reachable* and *OmniConvert worker started*.
4. On Render set `OFFICE_TOOLS_DISABLED=false` on both services and `EMBEDDED_WORKER=false` on the
   API, then redeploy. Oracle may reclaim an Always Free VM that stays almost idle for 7 days;
   upgrading the account to Pay As You Go prevents that.

---

## Paid deployment with your own domain

The sections below use `deploy/render-paid.yaml` and Vercel.

This guide puts OmniConvert online with:

| Part                       | Where                                   | What it runs                                    |
| -------------------------- | --------------------------------------- | ----------------------------------------------- |
| Website (`client/`)        | **Vercel**                              | Next.js site                                    |
| API (`server/`)            | **Render** web service                  | Express API, runs migrations on start           |
| Worker (`worker/`)         | **Render** background worker (Docker)   | Conversions and the 2-hour clean-up jobs        |
| Office engine (Gotenberg)  | **Render** private service (Docker)     | LibreOffice for Word → PDF, never public        |
| Database                   | Neon (PostgreSQL)                       | Already set up                                  |
| Queue                      | Upstash Redis                           | Already set up                                  |
| File storage               | Backblaze B2 (S3-compatible)            | Already set up                                  |

Railway works too; see [Alternative: Railway](#alternative-railway) at the end.

---

## 1. Before you start

### 1.1 You need your own domain

The website and the API **must share one domain**, for example:

- Website: `https://omniconvert.app` (Vercel)
- API: `https://api.omniconvert.app` (Render)

Sign-in and guest sessions use secure cookies set to `SameSite=Lax`. Browsers send those cookies
only between addresses of the same site. `vercel.app` and `onrender.com` are separate public
domains, so a site on `*.vercel.app` talking to an API on `*.onrender.com` **cannot sign anyone
in**, and guests lose their files between requests. Buy a domain first (any registrar works).

### 1.2 Accounts and plans

| Service        | Plan                                                                                    |
| -------------- | --------------------------------------------------------------------------------------- |
| Vercel         | Pro for a commercial site (Hobby is for non-commercial use only)                         |
| Render         | API: Starter · Worker: Starter · Gotenberg: Standard (2 GB, LibreOffice needs it)       |
| Neon           | Free tier is enough at launch                                                            |
| Upstash        | Free tier at launch; watch the monthly command count                                     |
| Backblaze B2   | Pay as you go                                                                            |
| Google Cloud   | Optional, free: an OAuth client for "Continue with Google" (§2.3)                        |
| Paddle         | Optional: Premium payments (§2.4). Check that Paddle supports your country first          |
| Sentry         | Optional, free tier: error tracking (§2.5)                                               |

Check each provider's current prices before you commit.

### 1.3 Security tasks to finish first

- [ ] **New Backblaze key.** The current key was pasted into a chat. Create a new application key
      limited to the `omniconvert-files` bucket only, then delete the old one.
- [ ] **Bucket encryption.** In Backblaze → Buckets → `omniconvert-files` → Encryption, turn on
      **SSE-B2** default encryption. The site promises that files are stored encrypted.
- [ ] **Bucket lifecycle rule** (safety net, SRS FR-STO-03): Lifecycle Settings → custom rule,
      empty file path, "Days till hide" 1, "Days till delete" 1.
- [ ] **Separate production database.** Create a new Neon branch or project for production, so
      testing never touches real users. Use its connection string with `sslmode=verify-full`.
- [ ] **New production secrets.** Never reuse the values in your local `server/.env`. Render
      generates `JWT_SECRET`, `GUEST_SESSION_SECRET` and `TASK_SECRET_KEY` for you (see
      `deploy/render-paid.yaml`).
- [ ] **Open items in [SECURITY.md](SECURITY.md).** Read the ASVS review's open items and decide
      which must be closed before launch.
- [ ] **Security contact.** Add a real reporting address to the "Found a problem?" section of
      `client/src/app/security/page.tsx` (it currently says one will be published).

---

## 2. Deploy the API, worker and Gotenberg on Render

The repository contains `deploy/render-paid.yaml`, a Render **Blueprint** that creates all three services.

1. Push `main` to GitHub (already done if the Phase 9 pull request is merged).
2. In Render: **New → Blueprint**, connect GitHub, choose `DanyaalKarim/omniconvert`.
3. Render lists the three services and asks for every value marked `sync: false`:

   | Variable                    | API | Worker | Value                                                         |
   | --------------------------- | :-: | :----: | ------------------------------------------------------------- |
   | `CLIENT_URL`                |  ✓  |        | `https://omniconvert.app` (your website, https, no `/` at end) |
   | `DATABASE_URL`              |  ✓  |   ✓    | Production Neon URL, pooled host, `sslmode=verify-full`       |
   | `REDIS_URL`                 |  ✓  |   ✓    | Upstash URL starting with `rediss://`                         |
   | `STORAGE_ENDPOINT`          |  ✓  |   ✓    | `https://s3.us-east-005.backblazeb2.com`                      |
   | `STORAGE_BUCKET`            |  ✓  |   ✓    | `omniconvert-files`                                           |
   | `STORAGE_ACCESS_KEY_ID`     |  ✓  |   ✓    | The **new** key ID (step 1.3)                                 |
   | `STORAGE_SECRET_ACCESS_KEY` |  ✓  |   ✓    | The **new** secret                                            |
   | `GOTENBERG_URL`             |  ✓  |   ✓    | `http://omniconvert-gotenberg:3000` (see step 5)              |

   `NODE_ENV=production`, `TRUST_PROXY=1`, `JWT_SECRET`, `GUEST_SESSION_SECRET` and
   `TASK_SECRET_KEY` are set by the Blueprint itself. The worker copies `TASK_SECRET_KEY` from the
   API: it opens the Protect/Unlock passwords the API seals into queue jobs, so both must match.

4. Click **Apply**. The first build takes several minutes; Gotenberg is the slowest (about 1.5 GB).
5. Open **omniconvert-gotenberg → Connect → Internal** and copy its internal address. If it is not
   exactly `omniconvert-gotenberg:3000`, update `GOTENBERG_URL` on the API and the worker to
   `http://<that address>`.
6. **Custom domain for the API:** omniconvert-api → Settings → Custom Domains → add
   `api.omniconvert.app`, then create the DNS record Render shows you. Render issues the
   certificate automatically.

What happens on every deploy:

- The API runs `npm run migrate:up` before it starts, so new tables arrive automatically.
  Migrations take a lock, so this is safe even if two instances start together.
- Render calls `GET /api/v1/health` and only switches traffic once it answers 200
  (database, storage and queue connected).

Sign-in and upload rate limits are counted in Redis (Phase 10), so several API instances share
them. If Redis is unreachable they fail open, and the general per-instance limit still applies.

---

### 2.3 Optional: Sign in with Google

1. Google Cloud Console → APIs & Services → **OAuth consent screen**: app name, support email,
   scopes `openid`, `email`, `profile` only.
2. Credentials → **Create OAuth client ID** → Web application. Authorised redirect URI:
   `https://api.<your-domain>/api/v1/auth/google/callback` (for local testing also
   `http://localhost:5000/api/v1/auth/google/callback`).
3. On `omniconvert-api` set `API_PUBLIC_URL` (`https://api.<your-domain>`), `GOOGLE_CLIENT_ID`
   and `GOOGLE_CLIENT_SECRET`, then redeploy. The website shows the Google button by itself once
   the API reports it is configured; with the values empty there is simply no button.

### 2.4 Optional: Premium payments with Paddle

Without these values upgrades stay off: the Pricing page says payments open soon, and nothing
is charged. Locally, `BILLING_PROVIDER=mock` (the default in development) shows a test checkout
page instead; the API refuses to start with `mock` in production.

1. Create a **sandbox** account at Paddle first. Catalog → Products → "OmniConvert Premium" with
   two prices: monthly and yearly (the Pricing page shows $7 / month and $60 / year; change
   `PREMIUM_PRICES` in `server/src/config/plans.js` if you choose other amounts).
2. Checkout → Checkout settings → **Default payment link**: `https://<your-domain>/pricing`.
3. Developer tools → Authentication → **API key** (server-side).
4. Developer tools → Notifications → **New destination**: URL
   `https://api.<your-domain>/api/v1/billing/webhook`, events `subscription.created`,
   `subscription.updated`, `subscription.activated`, `subscription.canceled`,
   `subscription.past_due`. Copy its **secret key**.
5. On `omniconvert-api`: `BILLING_PROVIDER=paddle`, `PADDLE_ENVIRONMENT=sandbox`,
   `PADDLE_API_KEY`, `PADDLE_WEBHOOK_SECRET`, `PADDLE_PRICE_MONTHLY`, `PADDLE_PRICE_YEARLY`.
6. Test with Paddle's test cards, then repeat steps 1–5 in the live Paddle account and set
   `PADDLE_ENVIRONMENT=production`.

The plan changes only when a signed webhook arrives, so a checkout that never completes never
upgrades anyone. Cancelled subscriptions stay Premium until the paid period ends; the worker's
hourly job then moves them to Free.

### 2.5 Optional: error tracking with Sentry

Create two Sentry projects (Node and Browser). Set `SENTRY_DSN` on the API and worker, and
`NEXT_PUBLIC_SENTRY_DSN` on Vercel. Reports carry no cookies, bodies, query strings, emails or
file names (see SECURITY.md).

### 2.6 Optional: AI Summarizer, Translate PDF and a signing certificate

All on the **worker** (deploy/render-paid.yaml lists them; on the free setup they go in worker.env). Leave a group empty to keep that tool off.

| Variable | Value |
| --- | --- |
| `AI_PROVIDER` | `openai`, `gemini` or `anthropic` |
| `AI_API_KEY` | That service's API key |
| `AI_MODEL` | Optional; defaults `gpt-4o-mini`, `gemini-3.5-flash-lite`, `claude-haiku-5-5` |
| `TRANSLATE_PROVIDER` | `deepl`, `google` or `gemini`; empty with `AI_PROVIDER=gemini` uses the same Gemini key |
| `TRANSLATE_API_KEY` | DeepL key (free keys end in `:fx`) or a Google Cloud Translation API key restricted to that API |
| `SIGNING_P12_BASE64` | Your signing certificate (.p12/.pfx) as base64 |
| `SIGNING_P12_PASSWORD` | Its password |

- **Privacy:** the Security page promises that these services do not keep the text or train on
  it. Choose plans whose terms say so (paid API tiers usually do; some free tiers may use
  submitted content to improve their models). Check before launch.
- **Costs:** both tools are Premium-only, one PDF per Translate task, up to about 120,000
  characters per summary and 300,000 per translation. Set a monthly spending limit with the
  provider.
- **No AI provider in production:** AI Summarizer reports "not available" (development makes a
  labelled basic summary instead). No translation provider: Translate PDF reports "not available".
- **Signing without a certificate** works with a self-signed one made by the worker: the
  signature is valid and detects changes, but readers show the signer as "not verified". For
  "trusted" in Acrobat, buy a document-signing certificate from a CA on the Adobe Approved Trust
  List.

---

## 3. Deploy the website on Vercel

1. In Vercel: **Add New → Project**, import `DanyaalKarim/omniconvert`.
2. **Root Directory:** `client`. Vercel detects Next.js and the npm workspace automatically.
3. **Node.js version** (Settings → General): 24.x.
4. **Environment variables** (Production):

   | Variable              | Value                                   |
   | --------------------- | --------------------------------------- |
   | `NEXT_PUBLIC_API_URL` | `https://api.omniconvert.app/api/v1`    |
   | `API_URL`             | `https://api.omniconvert.app/api/v1`    |

   Optional, for importing from cloud storage (each button appears only when its keys are set;
   the security policy allows those services only then):

   | Variable                            | Where to get it                                         |
   | ----------------------------------- | ------------------------------------------------------- |
   | `NEXT_PUBLIC_GOOGLE_PICKER_API_KEY` | Google Cloud → APIs & Services → Credentials → API key, restricted to the Picker API and your domain |
   | `NEXT_PUBLIC_GOOGLE_CLIENT_ID`      | The same Google OAuth client as Sign in with Google (§2.3); add the website to its JavaScript origins and enable the Google Drive API and Picker API |
   | `NEXT_PUBLIC_DROPBOX_APP_KEY`       | dropbox.com/developers → Create app (Scoped, Full Dropbox or App folder) → App key; add your domain under Chooser/Saver domains |

   Files are downloaded in the browser and uploaded like any other, so the API needs no keys.
   Google asks only for `drive.file` (the files the user picks).

   Set them **before** the first build. The API address is built into the page and into its
   security policy (`connect-src`), so changing it later needs a redeploy.

5. **Deploy**, then Settings → Domains → add `omniconvert.app` (and `www.omniconvert.app`
   redirecting to it). Create the DNS records Vercel shows you.
6. Check that `CLIENT_URL` on the Render API is exactly the website address you chose.

Because the API address is https, the production build also sends HSTS and
`upgrade-insecure-requests`, so browsers always use https.

---

## 4. Check the live site (smoke test)

Run these in order after the first deploy. Use a private browser window.

1. `https://api.omniconvert.app/api/v1/health` → `"success": true` with database, storage and
   queue `connected`.
2. Open the website. In the browser's developer tools (Console), there are no red
   "Content Security Policy" or CORS errors.
3. **Guest flow:** without signing in, merge two PDFs and download the result. Then press
   **Delete now** and check that the download link stops working.
4. **Image to PDF** with one image rotated: page 1 of the result is turned.
5. **Word → PDF:** convert a DOCX with a table and an image. The result keeps both, with the same
   page count as in Word. (This is the first live Gotenberg check; it was skipped locally.)
6. **Accounts:** sign up, check that the dashboard lists your tasks, change the theme, sign out
   and back in, then delete the test account.
7. **Real client IP (`TRUST_PROXY`):** run a guest task from your laptop, then from a phone on
   mobile data. Each should see its own daily count. If both share one count, the proxy setting is
   wrong; contact Render support for the number of proxy hops in front of the service.
8. **Clean-up:** after two hours, the B2 bucket holds none of the smoke-test files.
9. **Macros never run (FR-T12-02):** convert the macro test document from the worker tests; the
   result is a normal PDF and nothing in the logs shows a macro starting.
10. **Share link:** signed in, finish a task, **Create share link**, open it in another browser,
    download, then **Stop sharing**: the link now says it no longer works.
11. **Google** (if set up): "Continue with Google" on the login page signs you in and returns you
    to the page you started from.
12. **Premium** (Paddle sandbox): Pricing → Upgrade → pay with a test card. Within a minute,
    Account → Plan shows Premium. Manage subscription → cancel: Premium stays until the period ends.
13. **Load:** from your laptop, `npm run loadtest:api -- https://api.<your-domain>` at a quiet
    time. Every route passes its 300 ms budget.
14. **Phases 16–19:** as a Premium test account, run OCR on a scanned page (the text becomes
    selectable), PDF → PDF/A (the result says PDF/A-2b in a validator such as veraPDF),
    HTML → PDF on a page that links to `http://169.254.169.254/` (that request is blocked),
    Redact a word (it can no longer be found or copied), and a workflow Merge → Compress →
    Page numbers.
15. **Sign, AI, Translate:** sign a PDF (open it in Acrobat Reader: the signature panel shows it,
    "not verified" with the self-signed certificate); summarise a report (the result names the AI
    service); translate it into Urdu as a PDF (the Urdu text shows correctly).

---

## 5. Operating the service

| Task                     | How                                                                                       |
| ------------------------ | ----------------------------------------------------------------------------------------- |
| Logs                     | Render → service → Logs. Logs never contain file names, passwords or tokens.              |
| Roll back                | Render → service → Events → pick an earlier deploy → Rollback. Vercel → Deployments → Promote. |
| Rotate `JWT_SECRET`      | Copy the current value into `JWT_SECRET_PREVIOUS`, then set a new `JWT_SECRET`. Existing sign-ins keep working until they expire (7 days); then remove `JWT_SECRET_PREVIOUS`. |
| Rotate storage keys      | Create a new B2 key, update both services, redeploy, then delete the old key.            |
| Database backups         | Neon keeps point-in-time history (length depends on the plan).                           |
| Scale conversions        | Raise `WORKER_LIGHT_CONCURRENCY` / `WORKER_HEAVY_CONCURRENCY` / `WORKER_OFFICE_CONCURRENCY`, or the worker's plan. Heavy jobs (Compress, PDF → JPG) use the most memory. |
| Rotate `TASK_SECRET_KEY` | Change it on the API (the worker follows). Password tasks queued at that moment fail with "please try again". |
| Performance checks       | `npm run loadtest:api`, `npm run loadtest:processing` (SECURITY.md has the last results). |
| Office fidelity          | Collect the golden corpus (worker/test/golden/corpus/README.md), then `npm run test:golden` after every Gotenberg or font change. |
| Upstash usage            | Upstash console → Usage. An idle worker (three queues) uses about 150,000 commands a month. |

---

## 6. Security review summary (Phase 9)

Checked in code: authentication and cookies, guest sessions, CSRF origin check, CORS, rate limits,
upload limits and type detection, ownership checks on every file, task and history query, download
headers, error messages, logging redaction, environment validation, dependencies.

Fixed in Phase 9:

| Finding                                                                                         | Fix |
| ----------------------------------------------------------------------------------------------- | --- |
| A guest's simultaneous first uploads created two sessions, so the task refused one of the files | Starting a task now adopts files from a "twin" session: same network, started within 30 seconds, never used for a task, and the browser must already hold the file IDs |
| The website sent no security headers                                                            | Content Security Policy, `X-Frame-Options: DENY`, `nosniff`, Referrer-Policy, Permissions-Policy, and HSTS on https |
| A production `CLIENT_URL` could be plain http or not a URL at all                               | The API refuses to start unless it is a valid https URL in production |
| A production install (`npm ci --omit=dev`) failed, because the Git hook installer was missing   | The hook installer now skips itself where husky is not installed |
| 2 moderate advisories in `nodemon` (development only)                                           | Replaced by Node's built-in `node --watch`; `npm audit` reports 0 issues, and CI now fails on any moderate or worse advisory |

Accepted for the MVP, planned for v1:

- The website's script policy allows inline scripts, because Next.js streams page data that way.
  Moving to per-request nonces would make every page dynamic.

Phase 15 added the full OWASP ASVS Level 2 review, with its fixes and open items, in
[SECURITY.md](SECURITY.md).

---

## Alternative: Railway

Railway runs the same three back-end services from this repository:

1. New Project → Deploy from GitHub repo, three times (one service each), all from the repo root.
2. **API service:** Build command `npm ci --omit=dev -w server`; Start command
   `npm run migrate:up -w server && npm start -w server`; Healthcheck path `/api/v1/health`;
   variables as in §2 plus `NODE_ENV=production`, `TRUST_PROXY=1`, and your own
   `JWT_SECRET` / `GUEST_SESSION_SECRET` / `TASK_SECRET_KEY` (three different values; the
   worker needs the same `TASK_SECRET_KEY`), each generated with:

   ```powershell
   node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"
   ```

3. **Worker service:** variable `RAILWAY_DOCKERFILE_PATH=worker/Dockerfile`, no public domain.
4. **Gotenberg service:** Settings → Root Directory `docker/gotenberg` (its image copies the
   `fonts/` folder next to the Dockerfile), at least 2 GB of memory, no public domain, start
   command as in `deploy/render-paid.yaml` (`dockerCommand`). Set
   `GOTENBERG_URL=http://${{gotenberg.RAILWAY_PRIVATE_DOMAIN}}:3000` on the API and the worker.
   If the worker cannot reach it, check Railway's private-networking settings for the project.
5. Add the custom domain `api.<your-domain>` to the API service. The website stays on Vercel.
