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
| `ANTHROPIC_API_KEY` | none | Turns on chat translation and the extra app languages (needs `npm install`; signing in with `ant auth login` works instead, with `RELAY_TRANSLATE=claude`) |
| `RELAY_TRANSLATE` | auto | `claude` or `off`. Auto means on when `ANTHROPIC_API_KEY` is set |
| `RELAY_TRANSLATE_MODEL` | `claude-opus-5-5` | Model used for translation |

## Put it online

The repo includes `render.yaml` for [Render](https://render.com). Open
https://render.com/deploy?repo=https://github.com/YaStepka/Relay, sign in with GitHub, and Render builds the
app and gives it a public address like `https://relay-xxxx.onrender.com`. Leave `ANTHROPIC_API_KEY` empty or
paste a key to turn on translation. On the free plan the server sleeps when unused (the first visit takes
about a minute) and the database starts empty again after each restart or deploy; add a Render disk and
set `RELAY_DATA` to its path to keep data.

On a phone, open the address and choose "Add to Home Screen": RELAY then opens full screen with its own icon.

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

**Collaborations** have an organizer and up to four more members (five people at most). Shapes: `pair`
(1-1), `squad` (everyone gives to the organizer's project), `relay` (work passes down a line), `pool`
(everyone contributes to one shared result) and `circle` (A helps B, B helps C, C helps A). The flow is
`forming → agreement → active → done` (or `declined`). Each member is `invited`, `countered`, `applied`,
`joined`, `declined` or `left`; open spots can be filled by people who ask to join. Everyone who joined
must agree to the terms before work starts. Tasks can have an owner and wait on another task (the
"baton"); each member marks their own part done, and ratings are per person. Messages, tasks and files
belong to the collaboration; only its members can read them or download its files.

**Proof of work.** Finished projects become verified portfolio cards built from the record itself: who
did what, the result, customers credited to the project, ratings and whether it finished on time. Work
done outside RELAY can be added and confirmed by a partner, or shown as self-reported. Files show on
public pages only when every member allows it. Each real member has a public page at `/u/:id`; demo
accounts have none, and demo activity never counts toward anyone's public record.

**Suggestions.** `/api/suggest` finds trade circles of three or four people (each offers what the next
one needs) and, for each of your needs, the people who could fill it, for building a squad.

**Phone app.** RELAY is built for phones only: full screen on a phone, shown inside a phone frame on a
computer. It can be installed to the home screen (`manifest.webmanifest`, `icon.svg`). People appear as
badge cards with a headline they can write themselves. All collaboration is online.

**Languages.** The app is written in English with a hand-written Czech dictionary
(`server/i18n.js`); with translation on, more than 40 other languages are machine-translated once
and cached. The language button is on the sign-in screen and in the profile. Each person picks a language in their profile. Chat messages are
translated into each reader's language in the background (`server/translate.js`, using Claude with a
JSON schema for the reply); older messages are translated when a chat is opened, and "Show original"
shows what was written. Without a translator the app offers English and Czech and shows chats as written.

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
| POST | `/api/collabs` | Propose a pair or team project (`members`, `spots`, `shape`) |
| POST | `/api/collabs/:id/accept` · `decline` · `counter` · `lock` · `confirm` · `part-done` · `rate` · `leave` · `remove` · `invite` | The collaboration flow; organizers pass `{member}` |
| POST | `/api/collabs/:id/spots/:spot/apply` | Ask to join an open spot |
| PATCH | `/api/collabs/:id/me` | Your own settings in a project (file consent) |
| POST | `/api/collabs/:id/translate` | Translate older messages into your language |
| GET | `/api/suggest` | Trade circles and squad suggestions |
| POST / PATCH / DELETE | `/api/portfolio` · `/api/portfolio/:id` · `/:id/confirm` | Proof of work |
| GET | `/api/public/:id` · `/u/:id` | Public profile as JSON and as a page |
| GET | `/api/i18n/:lang` | Interface labels for a language |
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
server/proof.js   Proof of work, ratings, public profile pages
server/suggest.js Trade circles and squad suggestions
server/translate.js Chat and label translation (Claude)
server/i18n.js    Interface labels: the Czech dictionary
public/content.js Roles, tags, tests, missions: shared by the page and the server
public/index.html The app
test/*.test.js    End-to-end API tests (no real translation calls: tests use a stand-in)
```

## Not done yet

- Apple and Google sign-in, password reset and email verification (all need an email or OAuth provider).
- Notifications outside the app (email or push).
- Running more than one server process: the rate limiter and the live update hub live in memory.
