# Omniconvert

A professional full-stack PDF conversion platform (an I Love PDF clone) built with React, Node.js, Express, and PostgreSQL.

## Tech Stack

| Layer | Technology |
|---|---|
| Frontend | React.js (Vite) + Tailwind CSS + React Router + Axios |
| Backend | Node.js + Express.js |
| Database | PostgreSQL (Neon.tech) |
| Auth | JWT + bcrypt |

## MVP Features

- User authentication (register / login / logout, protected routes)
- Merge PDF
- Image → PDF
- Personal conversion history dashboard

## Project Structure

```
omniconvert/
├── client/            # React (Vite) frontend — scaffolded in Phase 5
│   └── src/
│       ├── assets/        # Static resources (images, fonts, icons)
│       ├── components/    # Reusable UI components
│       ├── context/       # React context providers (auth state, toasts)
│       ├── hooks/         # Custom React hooks
│       ├── layouts/       # Page shells (navbar + content wrappers)
│       ├── pages/         # Route-level page components
│       ├── routes/        # Route definitions and guards
│       ├── services/      # Axios API client modules
│       └── utils/         # Pure helper functions (formatters, validators)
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
| 6 | Frontend foundation & premium design system | ⬜ |
| 7 | Frontend core flow (upload → workspace → processing → result) | ⬜ |
| 8 | Accounts UI, dashboard & trust pages | ⬜ |
| 9 | MVP hardening, QA & launch | ⬜ |

## Getting Started

Requires Node.js 20+ (see `.nvmrc`).

1. Install dependencies from the repository root: `npm install`
2. Copy `server/.env.example` to `server/.env` and fill in the values (never commit `server/.env`).
3. Create or update the database tables: `npm run migrate:up -w server`
4. Start the API in development: `npm run dev`, then open `/api/v1/health` on the port set in `server/.env`.
5. In a second terminal, start the worker that processes tasks: `npm run dev:worker`. It reads the same `server/.env`.
6. For Word → PDF, start the Office engine with Docker Desktop running: `docker compose up -d gotenberg`, and set `GOTENBERG_URL=http://localhost:3001` in `server/.env`. It listens on this computer only.

Other scripts (run from the root): `npm test`, `npm run lint`, `npm run format`. New migrations: `npm run migrate:create -w server -- <name>` (SQL files in `server/migrations`).
