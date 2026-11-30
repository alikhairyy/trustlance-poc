# 1. System architecture (as built)

As of commit `75c4625` plus the repository-layer change (not yet committed). Diagrams in [`diagrams/`](diagrams/): `context.mmd`, `architecture.mmd`, `class.mmd`, `submit-sequence.mmd`, `milestone-states.mmd` (each also rendered as `.png` for Overleaf).

## Architecture style (the guidelines ask to name it)

- **Client–server**: a browser single-page app talks to one Node.js server over a JSON REST API.
- **Layered** inside the server: API layer (Express routers) → service layer → data-access layer (repositories) → data and integration layer. Routers never call ethers.js or Python directly (they go through `chain.js` and `risk.js`) and never write SQL (they go through `server/repositories/`).
- **Hybrid on-chain / off-chain**: money and the rules about moving it live in a smart contract (one `MilestoneEscrow` per job). Everything else — accounts, jobs, chat, files, AI scores — lives off-chain.
- **Dependency injection**: `createApp({ db, chain, risk, jwtSecret, uploadDir })` in `server/app.js` receives its services, so tests swap the AI engine for a stand-in and the database for an in-memory one.

## Components and what each talks to

| Layer | Component | Talks to | Protocol |
|---|---|---|---|
| Presentation | `web/` single-page app (no framework, no build step) | API | HTTP JSON (localhost:3000 for now) with `Authorization: Bearer <JWT>`; file upload as raw bytes; polling every 4 s (chat) and 15 s (bell) |
| API | 6 route files plus `util.js` helpers; 45 routes (including `/api/health` in `app.js`) | services, database, file store | in-process calls |
| API | `middleware/auth.js` | every protected route | JWT (8 h), role check; reads only the token, no database call |
| Data access | `server/repositories/` (users, jobs, milestones, market, conversations) | SQLite | in-process function calls; the only place with SQL |
| Service | `chain.js` | `MilestoneEscrow` contracts | ethers.js transactions on Hardhat's in-process chain |
| Service | `risk.js` | Python worker `predict_cli.py --serve` | one JSON line per request over stdin/stdout; falls back to a one-off process |
| Service | `notifications.js` | conversations repository | in-process |
| Service | `milestoneState.js` | chain service, milestones and jobs repositories | copies a milestone's state from the contract into the database; closes the job when all is paid |
| Data | SQLite via sql.js | — | in memory, or file at `DB_PATH` |
| Data | `uploads/` | — | files under random names, served only as downloads |
| On-chain | `MilestoneEscrow.sol` | — | Solidity 0.8.24 |
| AI | `risk-engine/` (engine, wallet model, audit log) | `audit/decisions.jsonl` | logistic regression trained once at worker start |

## Runtime (what runs when you type `npm run dev`)

1. `scripts/compile.js` compiles the contract.
2. Hardhat starts an in-process test chain with 20 funded test accounts.
3. `server/index.js` opens the database, seeds demo data (4 users, portfolios, 3 packages, 1 open job), starts the Python worker in the background and listens on port 3000.

## Key design decisions (facts; the reasoning paragraphs are the team's)

- One contract per job instead of one shared contract: a bug or pause affects one job only.
- The AI never moves money. It can only call `flagRisk`; holds end after `REVIEW_WINDOW` = 7 days.
- The arbiter can settle only flagged or disputed milestones (`NotUnderReview` otherwise), except during an emergency pause.
- Scoring happens before `submitWork` so a payment is never on-chain as Submitted without its flag (see `submit-sequence.mmd`).
- The database is a mirror of the contract for money state; the chain is the source of truth. Before any money action the server reads the milestone from the contract again (`sync`), so a stale copy never decides a payment.
- Each page needs a fixed number of SQL statements however many rows it shows: lists use grouped queries (`GROUP BY`, one `LEFT JOIN` for unread counts) instead of one query per row. The API test "pages run the same number of SQL statements…" counts statements with `db.statements` to prove it.
- The job page returns each milestone with its risk result, history and files in one response (4 statements), instead of one request per milestone.
- The public freelancer directory is cached in memory and rebuilt only after a write (`db.writes` changes), so repeat visits run 0 statements.
- The paused flag is stored in `jobs.paused` when the arbiter pauses or unpauses, so lists show it without asking the chain; the contract still enforces the pause.
- SQLite runs inside the server process (sql.js), so a query is a function call, not a network round trip.
- Files are always sent with `Content-Disposition: attachment` and `nosniff`, so an uploaded file cannot run in a browser.

## Open points for the team

- Ethereum vs. EGP is waiting on the supervisor. In every diagram, keep "Ethereum test chain" as one box, so a "payment provider + ledger" box can replace it.
- Decide whether to present Hardhat's in-process chain as the deployment for now and a public test network as the target (FR18 / next milestones).
