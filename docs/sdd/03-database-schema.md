# 3. Database schema (as built)

Source of truth: `server/db/schema.sql` at commit `75c4625` plus the repository-layer change. SQLite through sql.js (`server/db/index.js`), in memory by default, on disk when `DB_PATH` is set.
Diagram: [`diagrams/er.mmd`](diagrams/er.mmd) → `diagrams/er.png`.

For readability the ER diagram draws only the main relations from `users`. These user foreign keys exist but have no line: `reviews.reviewer_id` / `reviewee_id`, `messages.sender_id`, `attachments.uploader_id`, `milestone_events.actor_id`, `message_reads.user_id`.

## Facts for the write-up

- 13 tables. The SRS (Milestone 2) showed 8; the 5 added since are `portfolio_items`, `packages`, `messages`, `message_reads`, `attachments`. `notifications` gained `link` and is now read in the app; `jobs` gained `package_id` and `paused`; `milestones.status` gained `cancelled`.
- Personal data stays off-chain. The contract holds only milestone amount, status, flag, reason, appeal flag and timestamps. The database mirrors the contract's status after every action (`sync()` in `server/routes/milestones.js`).
- Money amounts are stored as decimal ETH strings and summed in wei (`toWei()` in `server/routes/util.js`, summed in `server/repositories/milestones.js`) so totals are exact.
- Uploaded files are not stored in the database. `attachments.stored_name` is a random 32-hex name in the `uploads/` folder.

## Table dictionary

| Table | Holds | Key columns and rules | Written by |
|---|---|---|---|
| `users` | Accounts for all three roles | `email` unique (stored lower-case), `role` ∈ client / freelancer / arbiter, `password_hash` (scrypt + salt), `wallet_address` unique. `dev_wallet_index`, `dev_risk_profile`: development stand-ins (FR5, FR9) | `routes/auth.js`, `seed.js` |
| `jobs` | A piece of work between one client and one freelancer | `status` ∈ open / in_progress / completed / cancelled; `escrow_address` = the job's own contract; `package_id` set when bought as a package; `arbiter_id` assigned on accept or buy; `paused` = copy of the contract's pause flag, for display only (money actions still check the contract) | `routes/jobs.js`, `routes/market.js`, `routes/milestones.js` |
| `proposals` | A freelancer's bid on an open job | unique (`job_id`, `freelancer_id`); `status` ∈ pending / accepted / rejected | `routes/jobs.js` |
| `portfolio_items` | Work shown on a freelancer's public profile | `link` must be http(s); at most 30 per freelancer | `routes/market.js` |
| `packages` | Fixed offers a client buys directly | `cases` 1–12; `price_eth` total; `active` 0/1; at most 10 active | `routes/market.js` |
| `milestones` | One escrowed payment inside a job | unique (`job_id`, `chain_index`); `status` mirrors the contract, plus `cancelled` (DB only, never funded); `risk_flagged`, `appealed`, `review_deadline` mirrored from the contract | `routes/milestones.js`, `routes/market.js` |
| `risk_assessments` | Every AI score for a milestone | `score` 0–1, `band`, `action`, plain-language `reason`, `audit_hash` linking to the hash-chained log | `routes/milestones.js` |
| `milestone_events` | History of a milestone | `event` (created, funded, submitted, risk_scored, risk_flagged, changes_requested, appealed, approved_released, disputed, arbiter_released, arbiter_refunded, cancelled), `actor_id` NULL = risk engine, `tx_hash` | `routes/milestones.js`, `routes/arbiter.js` |
| `reviews` | Ratings after a completed job | unique (`job_id`, `reviewer_id`); `rating` 1–5 | `routes/jobs.js` |
| `messages` | Job chat | `body` may be empty when a file is attached | `routes/jobs.js` |
| `message_reads` | Last message each user saw per job | primary key (`job_id`, `user_id`); drives unread counts | `routes/jobs.js` |
| `attachments` | Files on a milestone or in the chat | `milestone_id` or `message_id` (each optional); `mime` from an allow-list; `size` ≤ 10 MB; `stored_name` unique | `routes/attachments.js`, `routes/jobs.js` |
| `notifications` | In-app notifications (bell) | `link` to the page it is about; `is_read` | `services/notifications.js` |

## Open points for the team

- Decide whether the SDD shows all 13 tables in one ER diagram or splits it (core payment tables vs. marketplace tables).
- The ETH columns (`budget_eth`, `price_eth`, `amount_eth`) would change if the supervisor asks for EGP. Keep the name of this decision in the "Design constraints" section.
