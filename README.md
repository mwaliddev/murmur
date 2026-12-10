# Murmur

Murmur is a real-time, room-based chat application with room-specific colour identities, offline message sending, search, invitations, presence, and live member updates.

## Requirements

- Node.js 24+
- npm 11+
- Linux, macOS, or another environment supported by the bundled embedded PostgreSQL package

## Local development

Install dependencies:

```bash
npm install
```

Start PostgreSQL and Redis, apply migrations, and seed demo accounts:

```bash
npm run dev:services
```

In a second terminal, start the API and web client:

```bash
npm run dev
```

Open http://localhost:5173.

Demo accounts use the password `murmur-demo-pass-123`:

- `alice@murmur.local`
- `bob@murmur.local`
- `carol@murmur.local`

The development services script resets the temporary local PostgreSQL data directory when it starts.

## Validation

```bash
npm run lint
npm run typecheck
npm run build
npm run test:unit
npm run test:integration
npm run test:e2e
npm run test:load
npm run audit
```

## Production configuration

Copy `.env.example` to `.env` and configure PostgreSQL, Redis, allowed origins, and cookie settings for your deployment. The server can serve the built web application when `SERVE_WEB=true` and `WEB_DIST` points to `apps/web/dist`.

Key scripts:

- `npm run migrate` — apply database migrations
- `npm run migrate:rollback` — roll back the latest migration
- `npm run seed` — seed demo users, rooms, and messages
- `npm start -w @murmur/server` — start the API server
- `npm run preview -w @murmur/web` — preview the built web application
