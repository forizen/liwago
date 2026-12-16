# LiwaGo: Desert Passport

Tatweer Hackathon 2026, Track 2: Community (From visitors to opportunity).

LiwaGo is a game-like guide to Liwa and Al Dhafra. Visitors collect stamps in a desert passport and earn XP when they visit places or buy something from a local business. XP raises their level, and a higher level gets them a bigger discount at partner shops. The idea is simple: give people who came for the festival a reason to come back.

Live app: [liwago.aradxb.com](https://liwago.aradxb.com). Open it in a phone browser. You don't need to sign up or install anything; each phone gets its own player.

## How the loop works

```mermaid
flowchart TD
    A[Visit a place and check in by GPS] --> X[XP]
    B[Buy at a local shop and upload the receipt] --> X
    X --> L[Higher level]
    L --> D[Bigger discount at partner shops]
    D --> R[Come back to Liwa]
    R -.-> A
    R -.-> B
```

## What works today

Visitors can:
- browse a map of 39 places in Liwa and Al Dhafra and follow 5 day routes along real roads (legs over sand are marked 4×4);
- check in by GPS at a place to get a stamp and XP;
- photograph a receipt from a local shop, which an AI model reads, matches to the business and converts into XP;
- climb 10 levels, where each level unlocks discounts set by partners;
- show a card QR at the till (it refreshes every 2 minutes);
- take on challenges, collect stickers and partner coupons, rate places and routes in a seasonal top, add friends and leave comments;
- use the app in Arabic (right to left) or English.

Businesses get a cabinet where the owner sets discounts by level (up to 5 steps, from 1 to 50 %), picks the colour of their pin on the map, invites cashiers and sees receipts and returning guests. At the till the cashier scans the guest's card QR with an ordinary phone camera and sees the guest's level, discount and coupons. There is no terminal to buy and nothing to configure.

The team runs an admin panel at `/panel` for places, routes, challenges and rewards, and for moderating receipts, photos and comments.

To keep the game fair, the server checks GPS position and travel speed, card QR codes expire, duplicate receipts are caught, and requests are rate limited.

Every game number (XP, levels, limits, season dates) is in one file, [`backend/rules.toml`](backend/rules.toml).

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
| Auth | Supabase (anonymous players who can link Google later). `AUTH_MODE=dev` is for local work and the test server |
| Receipts | The reader is chosen with `RECEIPT_EXTRACTOR`: `fake`, `openai`, `gemini` or `claude` |
| Deploy | Today: nginx, systemd and Cloudflare Tunnel on SQLite. Prepared: Docker Compose with Postgres |

## Repository layout

```
backend/           FastAPI app
  app/routers/     HTTP endpoints, mounted under /api/v1
  app/services/    game and business logic (progress, cards, receipts, stats, media)
  app/models.py    database models
  migrations/      Alembic migrations (Postgres)
  admin_panel/     static admin panel served at /panel
  seed/            places, routes, challenges and rewards for a new database
  scripts/         seeding, admin roles, SQLite to Postgres transfer
  rules.toml       game rules
frontend/          React PWA
  src/api/         API client (http) and an in-browser mock
  src/pages/       screens
  src/i18n/        translations
deploy/            current server deploy (deploy.sh, nginx, systemd, tunnel)
deploy/docker/     Docker deploy (nginx, env templates, backups)
docker-compose.yml Postgres, API and web
docs/              submission, proofs and business model (PDF)
videos/            promo videos
```

## Running it locally

Backend (you need [uv](https://docs.astral.sh/uv/)):

```bash
cd backend
cp .env.example .env              # SQLite and dev auth; works as is
uv sync
uv run python -m scripts.seed     # demo content
uv run uvicorn app.main:app --reload --port 8000
```

Frontend (Node 20 or newer):

```bash
cd frontend
cp .env.example .env.local        # set VITE_API_MODE=http to talk to the backend
npm ci
npm run dev                       # http://localhost:5173
```

Vite forwards `/api`, `/media` and `/panel` to the backend on port 8000. If you leave `VITE_API_MODE=mock`, the app runs on mock data in the browser and you don't need the backend at all.

In dev mode any `Bearer dev:<name>` token counts as a player. The seed also creates a demo admin, `dev:moderator`, which you can use in the admin panel at `http://localhost:5173/panel/`.

## Deploy

The live server uses `deploy/deploy.sh`. It copies the code to the server, runs the API under systemd behind nginx and publishes it through Cloudflare Tunnel. The env template is `deploy/backend.env.template`.

The Docker setup is ready but hasn't run in production yet. `docker compose up -d --build` starts Postgres, the API (which applies migrations on start) and nginx with the built frontend. Env templates are in `deploy/docker/`, and `backend/scripts/sqlite_to_postgres.py` moves the content over from SQLite.

Keys and passwords live only in `.env` files on the server. They are not in this repository.

## Team

Artem (backend, product, partners), Edward (app, video), Sergey (content, partners, business cabinet).

## Documents

- [Submission](docs/LiwaGo-submission.pdf)
- [Proofs: how we built the partner network](docs/LiwaGo-proofs.pdf)
- [Business model](docs/LiwaGo-business-model.pdf)
