# 2. Module design (as built)

As of commit `75c4625` plus the repository-layer change (not yet committed). Line counts from `wc -l`. "FR" = requirement in the Milestone 2 SRS; "new" = built after the SRS and not yet given an FR number (see [05-traceability.md](05-traceability.md)).
Lifecycle of a milestone: [`diagrams/milestone-states.mmd`](diagrams/milestone-states.mmd). Class view: [`diagrams/class.mmd`](diagrams/class.mmd) (routers → services → repositories → SQLite). It replaces the Milestone 2 `docs/diagrams/class.mmd`, which the committee said called the database for every action.

## Smart contract

| Module | Lines | Responsibility | Public interface | Tests |
|---|---|---|---|---|
| `contracts/MilestoneEscrow.sol` | 323 | Holds each milestone's money and enforces who may move it | `addMilestone`, `fundMilestone`, `submitWork`, `flagRisk`, `appealFlag`, `approveMilestone`, `requestChanges` (new), `disputeMilestone`, `arbiterRelease`, `arbiterRefund`, `pause` / `unpause`, `setRiskOracle`, views `getMilestone`, `getReviewInfo`, `milestoneCount`; 13 events; custom errors incl. `ReleaseHeldForReview`, `NotUnderReview` | `test/MilestoneEscrow.test.js`, `test/Security.test.js` (26 tests) |
| `contracts/MaliciousClient.sol` | 37 | Test-only attacker for the reentrancy test | — | Security test |

## Server: API layer (`server/routes/`) and app set-up

| Module | Lines | Responsibility | Routes | Depends on | Requirements |
|---|---|---|---|---|---|
| `auth.js` | 103 | Register, log in, profile, notifications list / unread / read | 7 | passwords, chain (dev wallet), users and conversations repositories | FR1, FR2, FR16 |
| `jobs.js` | 205 | Jobs, proposals, accept (deploys escrow), reviews, job chat, search on Find work; job page embeds milestone risk, history and files | 10 | chain, notifications, jobs / milestones / conversations repositories | FR3–FR5, FR17, FR20, new: search |
| `market.js` | 175 | Public freelancer directory and profile (no login), portfolio, packages, buying a package | 10 | chain, notifications, milestoneState, market / users / jobs repositories | new: portfolios, packages, search |
| `milestones.js` | 261 | Add, fund, submit (risk check), approve, request changes, dispute, appeal, cancel, close job, history | 10 | chain, risk, notifications, milestoneState, milestones / jobs repositories | FR6–FR12, FR15, new: request changes |
| `arbiter.js` | 66 | Review queue, release, refund, pause / unpause (stores the new paused flag) | 5 | chain, milestoneState, milestones / jobs repositories | FR13, FR14 |
| `attachments.js` | 120 | Upload (raw bytes, allow-list, 10 MB) and download (access check, forced download) | 2 | `uploads/` folder | new: attachments |
| `util.js` | 50 | Shared helpers: `wrap`, `cleanEth`, `toWei` / `fromWei`, `cleanText`, `isWebUrl`, `publicUser` | — | — | NFR1 (input checks) |
| `chainErrors.js` | 18 | Turns contract errors into one clear message and HTTP status (423 when paused, 502 otherwise) | — | — | NFR1 |
| `middleware/auth.js` | 34 | JWT sign / verify, `requireAuth`, `requireRole` | — | jsonwebtoken | FR1, NFR1 |
| `app.js` | 49 | Builds the repositories and services, then the Express app; JSON errors; 404 for unknown API routes | `/api/health` | all routers | NFR11 |
| `index.js` | 36 | Starts chain, database, risk worker, seeds demo data, listens on 3000 | — | — | — |
| `seed.js` | 73 | Demo accounts, portfolios, packages, one open job | — | passwords, chain | — |

## Server: service layer (`server/services/`)

| Module | Lines | Responsibility | Notes |
|---|---|---|---|
| `chain.js` | 137 | All contract calls through ethers.js; maps contract errors to names; reads milestone state back | Dev wallets: each user signs with a funded Hardhat account (FR5 stand-in) |
| `risk.js` | 142 | Asks the Python engine for a score | Keeps one worker process alive (`--serve`), warmed at start-up; queue of pending requests; 60 s timeout; falls back to a one-off run |
| `notifications.js` | 10 | `notify(userId, message, link)` through the conversations repository | 17 call sites, each with a link to the job |
| `milestoneState.js` | 22 | `sync(milestone, job)` reads the contract and copies the state into the database; `finishIfDone(job)` closes the job when nothing is open and the budget is paid | Used before every money action |
| `passwords.js` | 16 | scrypt hash and verify | NFR3 |
| `walletFeatures.js` | 18 | Picks the dataset wallet that stands in for a user's history | FR9 stand-in; users cannot change it |

## Data-access layer (`server/repositories/`)

Routers and services call these functions; none of them writes SQL itself.

| Module | Lines | Responsibility | Main functions |
|---|---|---|---|
| `index.js` | 19 | `makeRepositories(db)` builds all five | — |
| `users.js` | 40 | Accounts and profiles | `byId`, `byEmail`, `create`, `updateProfile`, `allFreelancers`, `arbiterWithFewestJobs` |
| `jobs.js` | 84 | Jobs and proposals | `byId`, `mine`, `openWithClientName`, `create`, `createFromPackage`, `createProposal`, `acceptProposal` (one transaction), `setPaused`, `markCompleted` |
| `milestones.js` | 109 | Milestones, history, AI results | `forJob`, `create`, `mirrorChainState`, `logEvent`, `historyForJob`, `assessmentsForJob`, `plannedWei`, `paidWei`, `openCount`, `reviewQueue` |
| `market.js` | 101 | Portfolios, packages, ratings, public directory | `directoryRows` (5 grouped queries, cached until the next write), `featuredPackages`, `ratingOf`, `reviewsReceived` |
| `conversations.js` | 121 | Reviews, chat, read markers, files, notifications | `unreadByJob` (one grouped query for all jobs), `messagesForJob`, `markSeen`, `milestoneFilesForJob`, `addNotification` |

## Database

| Module | Lines | Responsibility |
|---|---|---|
| `server/db/index.js` | 109 | sql.js wrapper with `prepare().run/get/all` and `transaction()`; counts statements and writes (`db.statements`, `db.writes`) for the cache and the query-count test; saves to disk after each write when a file path is set |
| `server/db/schema.sql` | 163 | 13 tables (see [03-database-schema.md](03-database-schema.md)) |

## AI risk engine (`risk-engine/`)

| Module | Lines | Responsibility |
|---|---|---|
| `wallet_model.py` | 194 | Loads the Kaggle Ethereum fraud dataset (8,731 wallets after de-duplication), trains logistic regression, returns per-feature contributions |
| `engine.py` | 63 | Score → band and action (thresholds 0.35 / 0.65); writes the plain-language reason from the top 3 factors |
| `audit_log.py` | 74 | Hash-chained decision log (`audit/decisions.jsonl`); inputs stored only as digests |
| `predict_cli.py` | 85 | One-off mode (stdin → stdout) and `--serve` mode (one JSON line per request) |
| `benchmark.py`, `fetch_real_data.py` | 96, 38 | Benchmark and dataset download (not used at runtime) |
| `test_engine.py` | 97 | 12 Python tests |

## Presentation (`web/`)

| Module | Lines | Responsibility |
|---|---|---|
| `index.html` | 21 | Shell: top bar, `#view`, toast |
| `app.js` | 892 | Hash router and all screens: landing, login, freelancer directory and profile, client home, Find work, My jobs, job page (milestones, files, reviews, chat), arbiter queue, portfolio & packages, profile; bell menu; upload / download helpers |
| `styles.css` | 198 | Layout and components; works at phone width (no sideways scroll) |

## Tests (58 in total)

| Suite | Count | Command |
|---|---|---|
| Contract (`test/MilestoneEscrow.test.js`, `test/Security.test.js`) | 26 | `npm run test:contracts` |
| API (`test/api/api.test.js`, real contract, stand-in AI; includes the SQL statement-count test) | 20 | `npm run test:api` |
| Python (`risk-engine/test_engine.py`) | 12 | `npm run test:risk` |
