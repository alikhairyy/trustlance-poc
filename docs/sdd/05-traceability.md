# 5. Traceability: SRS → SDD → code → tests

As of commit `75c4625` plus the repository-layer change (not yet committed). "SDD part": 1 = architecture, 2 = module design, 3 = database schema, 4 = UI design. Test names are the `it(...)` titles in the test files.

## Functional requirements from the Milestone 2 SRS

| FR | Requirement (short) | SRS status (Nov) | Status now | SDD part | Code | Tests |
|---|---|---|---|---|---|---|
| FR1 | Register, log in with a role | Done | Done | 2, 3 | `routes/auth.js`, `middleware/auth.js`, `services/passwords.js` | API: registers a user…; rejects a wrong password…; requires a token |
| FR2 | Profile and payout wallet | Done | Done | 2, 3, 4 | `routes/auth.js` (`/users/me`) | API: registers a user… (risk profile locked) |
| FR3 | Client posts a job | Done | Done | 2, 3, 4 | `routes/jobs.js` | API: only clients post jobs… |
| FR4 | Browse jobs, send a proposal | Done | Done | 2, 3, 4 | `routes/jobs.js` | API: only clients post jobs… |
| FR5 | Accept a proposal, deploy escrow | Partial | Partial (server signs with dev wallets) | 1, 2 | `routes/jobs.js`, `services/chain.js` | API: accepting a proposal… |
| FR6 | Add milestones | Done | Done (budget cap, cancel unfunded) | 2, 3 | `routes/milestones.js` | API: accepting a proposal… (budget, cancel) |
| FR7 | Fund a milestone | Done | Done | 1, 2 | `routes/milestones.js`, `MilestoneEscrow.fundMilestone` | Contract: funds, submits…; rejects an incorrect funding amount |
| FR8 | Submit work | Done | Done (link and/or files) | 1, 2, 4 | `routes/milestones.js`, `MilestoneEscrow.submitWork` | API: low risk…; attachments… (file-only submission) |
| FR9 | Score the payout wallet | Partial | Partial (dataset wallets stand in) | 1, 2 | `services/risk.js`, `risk-engine/*` | Python: 12 tests |
| FR10 | High risk: flag on-chain, hold ≤ 7 days | Done | Done (scored before submit) | 1, 2 | `routes/milestones.js`, `MilestoneEscrow.flagRisk` | API: high risk…; Contract: holds release during the review window… |
| FR11 | Approve or dispute | Done | Done | 2, 4 | `routes/milestones.js` | API: low risk…; dispute… |
| FR12 | Appeal a flag | Done | Done | 2, 4 | `routes/milestones.js`, `MilestoneEscrow.appealFlag` | Contract: lets the flagged freelancer appeal once… |
| FR13 | Arbiter queue, release or refund | Done | Done (only flagged or disputed) | 1, 2, 4 | `routes/arbiter.js`, `_requireUnderReview` | Contract: records every arbiter decision…; API: low risk… (NotUnderReview) |
| FR14 | Emergency pause | Done | Done | 2, 4 | `routes/arbiter.js` | Contract: blocks new activity while paused…; API: arbiter pause… |
| FR15 | Audit log, milestone history | Done | Done | 2, 3 | `risk-engine/audit_log.py`, `GET /milestones/:id` | Python tests; API: low risk… (history) |
| FR16 | Notifications | Stub | **Done** (bell, links, read state; no email) | 2, 3, 4 | `services/notifications.js`, `routes/auth.js` | API: notifications… |
| FR17 | Ratings after a job | Stub | **Done** | 2, 3, 4 | `routes/jobs.js` (reviews), `routes/market.js` (profile rating) | API: reviews… |
| FR18 | MetaMask signing | Planned | Planned | 1 | — | — |
| FR19 | Freelancer-history risk signals | Planned | Planned | 1 | — | — |
| FR20 | Messaging on a job | Planned | **Done** (arbiter reads only) | 2, 3, 4 | `routes/jobs.js` (messages) | API: messages… |

Count: **16 of 20 done** (was 13), 2 partial (FR5, FR9), 2 planned (FR18, FR19).

## Built after the SRS, with no FR number yet

These need a decision (see the open point below) before the SDD can trace them to the SRS.

| Feature | SDD part | Code | Tests |
|---|---|---|---|
| Public freelancer directory and profile pages | 2, 4 | `routes/market.js`, `web/app.js` | API: anyone can see a freelancer's public profile… |
| Portfolio items | 2, 3, 4 | `routes/market.js` | API: a freelancer adds portfolio work and packages… |
| Packages and buying a package (one milestone per case) | 1, 2, 3, 4 | `routes/market.js` | API: buying a package creates a job… |
| Request changes (revisions) | 1, 2, 4 | `routes/milestones.js`, `MilestoneEscrow.requestChanges` | Contract: lets the client request changes…; API: request changes… |
| Search and filters (freelancers, jobs) | 2, 4 | `routes/market.js`, `routes/jobs.js` | API: search… |
| File attachments (milestones, chat) | 1, 2, 3, 4 | `routes/attachments.js` | API: attachments… |
| Close job / job completes when the budget is paid | 2 | `routes/milestones.js` | API: low risk… (stays open, close) |
| Recommended freelancers on the client home | 4 | `web/app.js` | browser-tested only |

## Non-functional requirements

| NFR | Where it is met | Evidence |
|---|---|---|
| NFR1 Security (roles) | `requireRole`, contract modifiers, `load()` ownership checks, `NotUnderReview` | contract and API role tests |
| NFR2 Reentrancy | `nonReentrant`, effects before transfer | Contract: blocks a malicious client contract… |
| NFR3 Passwords | `services/passwords.js` | API: registers a user… (no hash returned) |
| NFR4 Explainability | `risk-engine/engine.py` reason | Python tests |
| NFR5 Liveness (7 days) | `REVIEW_WINDOW` | Contract: holds release during the review window… |
| NFR6 Privacy | personal data off-chain; public pages show no email or wallet; reviewer first name only | API: anyone can see…; reviews… |
| NFR7 Integrity | `audit_log.py` hash chain | Python tests |
| NFR8 Performance | risk check now about 0.5 s with the warm worker (SRS said 2.3 s); fixed SQL statement count per page, directory cache | measured on 21 Nov with the worker warm; API: pages run the same number of SQL statements however many rows they show (no N+1) |
| NFR9 Model quality | ROC-AUC 0.92, recall 0.61 | `docs/BENCHMARK.md` |
| NFR10 Usability | one dashboard per role | wireframes 1–4 |
| NFR11 Maintainability | layered modules (routes → services → repositories), one command per suite | 58 tests |
| NFR12 Portability | Node 18+, Python 3, sql.js (no native build) | README |

## Open point for the team

Decide whether to add the post-SRS features to the SRS as new requirements (for example FR21 portfolios and directory, FR22 packages, FR23 request changes, FR24 search, FR25 attachments) or to present them in the SDD as design additions. The numbering above is only a suggestion; nothing in the code uses it.
