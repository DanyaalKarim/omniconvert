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

Omniconvert follows a strict 12-phase plan defined in [ARCHITECTURE.md](ARCHITECTURE.md):

| Phase | Deliverable | Status |
|---|---|---|
| 1 | Planning & requirements | ✅ Done |
| 2 | Database design & setup (Neon) | ✅ Done |
| 3 | Project structure & Git setup | 🔄 In progress |
| 4 | Auth API | ⬜ |
| 5 | Frontend scaffold | ⬜ |
| 6 | Auth UI | ⬜ |
| 7 | Merge PDF | ⬜ |
| 8 | Image → PDF | ⬜ |
| 9 | Tool pages UI | ⬜ |
| 10 | History + Dashboard | ⬜ |
| 11 | Hardening | ⬜ |
| 12 | Testing, docs, deployment | ⬜ |

## Getting Started

Nothing is runnable yet — dependencies and app scaffolding arrive in Phases 4–5. Until then this repository contains only the agreed structure and the blueprint.
