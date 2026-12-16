# LiwaGo — Desert Passport

**Tatweer Hackathon 2026 · Track 2: Community · From visitors to opportunity**

LiwaGo is a gamified guide to Liwa and Al Dhafra. Visitors collect stamps in a desert passport, earn XP for visiting places and buying from local businesses, level up, and unlock bigger discounts at partner businesses. One festival visit becomes a reason to come back to Liwa.

**Live app:** [liwago.aradxb.com](https://liwago.aradxb.com). Open it on a phone; no sign-up and nothing to install.

## The loop

```mermaid
flowchart LR
    A[Visit a place] --> B[Check in by GPS]
    C[Buy from a local business] --> D[Photo of the receipt]
    B --> E[XP]
    D --> E
    E --> F[Level up]
    F --> G[Bigger partner discount]
    G --> H[Come back to Liwa]
    H --> A
```

## What works today

**For visitors**
- A map of 39 places in Liwa and Al Dhafra, plus 5 day routes along real roads, with 4×4 sand legs flagged.
- GPS check-ins that give a passport stamp and XP.
- Receipts: an AI model reads a receipt photo, matches it to the business and turns it into XP.
- 10 levels; each level opens discounts at partner businesses.
- A card QR shown at the till. It changes every 2 minutes.
- Challenges, stickers and partner coupons; a seasonal top of places and routes; friends and comments.
- Arabic (right-to-left) and English.

**For businesses and the team**
- Business cabinet: discounts by level (up to 5 steps, 1–50 %), the business's colour on the map, cashiers, and stats on receipts and returning guests.
- Till: the cashier scans the guest's card QR with any phone camera and sees the guest's level, discount and coupons. No terminal, no setup.
- Admin panel at `/panel`: places, routes, challenges, rewards, and moderation of receipts, photos and comments.
- Anti-cheat: server-side GPS and travel-speed checks, expiring QR codes, duplicate-receipt detection, rate limits.

All game values (XP, levels, limits, season dates) live in one file: [`backend/rules.toml`](backend/rules.toml).

## Architecture

```mermaid
flowchart LR
    P[Phone browser / PWA] --> N[nginx]
    N --> W[React app]
    N --> API[FastAPI /api/v1]
    N --> ADM[Admin panel /panel]
    API --> DB[(SQLite or Postgres)]
    API --> AI[AI receipt reader]
    API -. JWT .-> SB[Supabase Auth]
    P -. sign-in .-> SB
```

| Part | Stack |
|---|---|
| Frontend | React 18, TypeScript, Vite, Tailwind CSS v4, TanStack Query, MapLibre GL, react-i18next, PWA |
| Backend | Python 3.12+, FastAPI, async SQLAlchemy 2, Alembic (Postgres), Pillow |
| Auth | Supabase (anonymous players, Google linking); `AUTH_MODE=dev` for local work and the test server |
| Receipts | Pluggable AI reader: `fake`, `openai`, `gemini` or `claude` (`RECEIPT_EXTRACTOR`) |
| Deploy | nginx + systemd + Cloudflare Tunnel on SQLite (current), or Docker Compose with Postgres |

## Repository layout

```
backend/           FastAPI app
  app/routers/     HTTP endpoints, mounted under /api/v1
  app/services/    business logic (progress, cards, receipts, stats, media…)
  app/models.py    database models
  migrations/      Alembic migrations (Postgres)
  admin_panel/     static admin panel served at /panel
  seed/            places, routes, challenges and rewards for a fresh database
  scripts/         seed, admin roles, SQLite→Postgres transfer, tools
  rules.toml       all game rules in one place
frontend/          React PWA
  src/api/         API client (http) and in-browser mock
  src/pages/       screens
  src/i18n/        translations
deploy/            current server deploy (deploy.sh, nginx, systemd, tunnel)
deploy/docker/     Docker deploy (nginx, env templates, backups)
docker-compose.yml Postgres + API + web
docs/              submission, proofs and business model (PDF)
videos/            promo videos
```

## Run locally

**Backend** (needs [uv](https://docs.astral.sh/uv/)):

```bash
cd backend
cp .env.example .env              # SQLite + dev auth, nothing to change
uv sync
uv run python -m scripts.seed     # demo content
uv run uvicorn app.main:app --reload --port 8000
```

**Frontend** (Node 20+):

```bash
cd frontend
cp .env.example .env.local        # then set VITE_API_MODE=http to use the backend
npm ci
npm run dev                       # http://localhost:5173
```

Vite proxies `/api`, `/media` and `/panel` to the backend on port 8000. With `VITE_API_MODE=mock` the app runs on in-browser mock data and needs no backend.

In dev mode any `Bearer dev:<name>` token is a player. The seed also creates a demo admin, `dev:moderator`, for the admin panel at `http://localhost:5173/panel/`.

## Deploy

- **Current (SQLite):** `deploy/deploy.sh` syncs the code to the server, runs the API under systemd behind nginx, and exposes it through Cloudflare Tunnel. Env template: `deploy/backend.env.template`.
- **Docker (Postgres):** `docker compose up -d --build` runs Postgres, the API (applies migrations on start) and nginx with the built app. Env templates: `deploy/docker/`. Content moves from SQLite with `backend/scripts/sqlite_to_postgres.py`. This setup is prepared but not yet used in production.

Secrets go only into `.env` files on the server and are never committed.

## Team

Artem (backend, product, partners) · Edward (app, video) · Sergey (content, partners, business cabinet)

## More

- [Submission](docs/LiwaGo-submission.pdf)
- [Proofs: how we built the partner network](docs/LiwaGo-proofs.pdf)
- [Business model](docs/LiwaGo-business-model.pdf)
