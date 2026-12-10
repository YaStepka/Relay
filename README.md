# RELAY

Swap skills, products and audiences to win your first 100 customers.

The app is one page (`public/index.html`) talking to a small Node server that stores everything in SQLite.
There are no npm dependencies: it uses Node's built-in `node:http`, `node:sqlite` and `node:crypto`.

## Run

Needs Node 22.13 or newer.

```
npm start            # http://localhost:3000
npm run dev          # restarts on file changes
npm test             # API tests (spins up its own server and database)
```

Data lives in `data/relay.db` and uploaded files in `data/uploads/`. Delete the `data` folder to start over.

| Variable | Default | What it does |
|---|---|---|
| `PORT` | `3000` | Port to listen on |
| `RELAY_DATA` | `./data` | Where the database and uploads go |
| `COOKIE_SECURE` | off | Set to `1` behind HTTPS: marks the session cookie `Secure` and sends HSTS |
| `TRUST_PROXY` | off | Set to `1` behind a reverse proxy so rate limits use `X-Forwarded-For` |
| `RELAY_BOT_DELAY` | `1` | Speeds up or slows down the sample profiles' automatic replies |

## How it works

**Accounts.** Email and password, hashed with scrypt. Login creates a random session token, kept in an
`HttpOnly`, `SameSite=Lax` cookie; the database only stores its SHA-256 hash. Sessions last 30 days.
Wrong email and wrong password give the same message and take the same time.

**Demo.** "Explore the demo" creates a private copy of the sample account (Alex, a beginner founder)
for that visitor only. Demo accounts see only the sample profiles, cannot reach real members, and are
deleted after 24 hours.

**People.** The twelve original sample people are seeded as profiles with no login (`kind = 'seed'`).
They reply to messages, confirm agreements and offer a "Preview: they accept" button, so the flow can be
tried alone. Real members see each other in Discover once they finish onboarding; ratings and completed
collaborations come from real data. Emails are never sent to other users.

**Collaborations** are shared records between two users. Each side sees them from their own point of
view: what *I* give and get, whether it is *incoming* or *outgoing*. The flow is
`proposed → agreement → active → done` (or `declined`); a counteroffer flips who is waiting. Both sides
must confirm the agreement before work starts. Messages, tasks and files belong to the collaboration;
only its two members can read them or download its files.

**Rules the server enforces** (not just the UI): beginners can send proposals only after scoring 4/5 on a
role test, and tests are graded on the server; you can only accept or counter proposals waiting for you;
tasks and files only while active; completion only when all tasks are done; limits on text length,
proposals per day (30), open offers (50) and file size (5 MB).

**Live updates.** Each open app keeps a Server-Sent Events connection (`/api/events`). When something
changes for a user (a new proposal, a message, a confirmation), the server sends a nudge and the app
re-fetches its state. It also re-syncs when the tab becomes visible again.

**Security.** Every write needs an `X-Relay: 1` header (a cross-site page cannot send it without a CORS
preflight, which the server never allows) on top of the `SameSite` cookie. Responses carry a strict
Content-Security-Policy, `nosniff` and `X-Frame-Options: DENY`. Uploaded files are always served as
downloads (`application/octet-stream`, `Content-Disposition: attachment`). Login and sign-up are
rate-limited per IP.

## API

Every response to a change returns `{ state }`, the caller's whole view, so the app never drifts from the
server.

| Method | Path | |
|---|---|---|
| POST | `/api/auth/signup` · `/login` · `/demo` · `/logout` | Accounts |
| GET | `/api/state` | Everything for the current user (`state: null` when logged out) |
| GET | `/api/events` | Live update stream |
| PATCH | `/api/me` | Profile, roles, offers and needs, beginner mode, pledge, onboarding |
| POST | `/api/me/reset` | Demo accounts only: back to the sample |
| POST | `/api/tests/:key` | Send answers, get the graded result |
| POST | `/api/reads` · `/api/missions/:id` | Beginner guide progress, manual missions |
| POST / DELETE | `/api/swipes` · `/api/swipes/undo` | Swipe, rewind, start over |
| POST / DELETE | `/api/offers` · `/api/offers/:id` | Publish and close offers |
| POST / DELETE | `/api/customers` · `/api/customers/:id` | Log and remove customers |
| POST | `/api/collabs` | Send a proposal |
| POST | `/api/collabs/:id/accept` · `decline` · `counter` · `confirm` · `complete` · `rate` | The collaboration flow |
| POST | `/api/collabs/:id/simulate-accept` | Sample profiles only |
| POST / PATCH | `/api/collabs/:id/tasks` · `/tasks/:taskId` | Add and tick tasks |
| POST | `/api/collabs/:id/messages` · `/files` | Chat and file sharing (raw body, `X-File-Name` header) |
| GET | `/api/files/:id` | Download, members only |

## Layout

```
server/index.js   HTTP server, routing, static files, limits, housekeeping
server/api.js     Route handlers, validation, the per-user state view, live updates
server/auth.js    Passwords, sessions, cookies, rate limiter
server/db.js      SQLite schema
server/seed.js    Sample profiles and the demo template
public/content.js Roles, tags, tests, missions: shared by the page and the server
public/index.html The app
test/api.test.js  End-to-end API tests
```

## Not done yet

- Apple and Google sign-in, password reset and email verification (all need an email or OAuth provider).
- Notifications outside the app (email or push).
- Running more than one server process: the rate limiter and the live update hub live in memory.
