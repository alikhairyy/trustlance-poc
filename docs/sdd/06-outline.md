# 6. SDD outline and presentation plan (Milestone 3)

From the course guidelines (Graduation Project Guidelines, Fall 2026, Milestone 3, 30 marks, week 12, 12–16 Dec, exact date to be announced):

- **System Design Document**: convert the SRS into System Architecture, Module Design, Database Schema, UI Wireframes.
- **Core code**: architecture, database schema set up, initial functional components, 40% of the code.
- **Deliverables**: SDD document, SDD presentation, the code.

> The bullets below are facts and pointers, not finished text. Write the paragraphs yourselves, in your own words. The Milestone 2 SRS page on Moodle gives an automatic zero to documentation with more than 30% AI-generated writing; check whether the Milestone 3 page says the same.

## A. SDD document: suggested sections

| § | Section | What goes in it (facts) | Ready-made material |
|---|---|---|---|
| 1 | Introduction and design scope | Purpose of the SDD; it refines the Milestone 2 SRS; scope = the web app, API, database, contract, risk engine as built at `75c4625` plus the repository layer | — |
| 2 | System overview | Actors (visitor, client, freelancer, arbiter, risk engine); main components; high-level interactions | `diagrams/context.mmd` |
| 3 | System architecture | Client–server + layered + hybrid on-chain/off-chain; dependency injection; runtime start-up | [01-architecture.md](01-architecture.md), `diagrams/architecture.mmd` |
| 4 | Module design | 6 route files (45 routes), 5 services, contract, risk engine, web app; responsibilities and dependencies | [02-module-design.md](02-module-design.md), `diagrams/milestone-states.mmd`, `diagrams/submit-sequence.mmd`, `docs/diagrams/class.mmd` (update it) |
| 5 | Data design / database schema | 13 tables, keys and rules; what is on-chain vs. off-chain; money in wei | [03-database-schema.md](03-database-schema.md), `diagrams/er.mmd` |
| 6 | UI design and wireframes | Screens and routes; user flows per role; 4 wireframes | [04-ui-design.md](04-ui-design.md), `diagrams/flow-*.mmd`, `wireframes/*` |
| 7 | Design constraints and assumptions | Contract cannot run ML → off-chain model + one oracle address; test chain, test ETH; 512-byte on-chain text; 10 MB files; dataset wallets stand in for history; ETH vs. EGP pending the supervisor | SRS Chapter 7 |
| 8 | Traceability | SRS → SDD → code → tests | [05-traceability.md](05-traceability.md) |
| 9 | Code status (40%) | 16/20 FRs done, 2 partial, 2 planned; 8 features beyond the SRS; 58 tests | [05-traceability.md](05-traceability.md) |

## B. SDD presentation: the 10 slides the guidelines list

| # | Slide (from the guidelines) | Content to use | Visual |
|---|---|---|---|
| 1 | Title slide (project, team, supervisor) | Trustlance; 5 members; Dr. Raghda Essam | — |
| 2 | Introduction & design scope | What the SDD covers; what changed since the SRS | — |
| 3 | System overview (design perspective) | Main components and how they interact | `context.png` |
| 4 | Architectural design diagram (name the style) | Client–server, layered, hybrid on-chain/off-chain | `architecture.png` |
| 5 | Component design (modules breakdown) | Route files, services, contract, risk engine, web app | module table (shortened) |
| 6 | Data design | 13 tables, on-chain vs. off-chain | `er.png` |
| 7 | UI / UX design (start → action → next screen) | One flow per role | `flow-client.png` + a wireframe |
| 8 | Design constraints & assumptions | ML off-chain, 7-day cap, test network, ETH vs. EGP | — |
| 9 | Traceability (one simple mapping table) | 6–8 rows from the traceability table | table |
| 10 | Demo of the code up to 40% | Buy Karim's "Landing page design" package (his dataset wallet scores high) → fund → submit with a file → risk hold → appeal → arbiter releases → review. Omar's packages score low, so use one of them to show a normal payment. Each step was tested separately; run the whole path once before the presentation | live app |

## C. Still to decide (team and supervisor)

1. ETH vs. EGP: the supervisor's answer changes slides 4, 6 and 8 and the money columns.
2. Whether the post-SRS features get FR numbers in the SRS (see [05-traceability.md](05-traceability.md)).
3. The Milestone 3 Moodle page: exact due date, required format, and the AI-writing rule.
4. Who presents which slide (10 slides, 5 people: 2 each works).
