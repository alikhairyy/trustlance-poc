# 4. UI design: user flows and wireframes

User flows (start → action → next screen), one per role, in [`diagrams/`](diagrams/): `flow-client.mmd`, `flow-freelancer.mmd`, `flow-arbiter.mmd`.
Low-fidelity wireframes (grey boxes, no colour) in [`wireframes/`](wireframes/), each as `.svg` and `.png`:

| # | Screen | Route | Who |
|---|---|---|---|
| 1 | Landing page | `#/` (logged out) | Visitor |
| 2 | Freelancer directory and public profile | `#/freelancers`, `#/u/:id` | Everyone; Buy for clients |
| 3 | Job page: milestones, files, risk reason, actions, chat | `#/job/:id` | Client, freelancer; arbiter reads |
| 4 | Arbiter review queue and emergency pause | `#/` (arbiter) | Arbiter |

The wireframes describe the layout of the screens as built. Screenshots of the real screens can sit next to them in the SDD to show the result.

## Screens and routes (as built in `web/app.js`)

| Route | Screen | Role |
|---|---|---|
| `#/` | Landing page | Visitor |
| `#/login` | Log in, demo accounts, create an account | Visitor |
| `#/freelancers` | Directory with search, price and rating filters, sort | Everyone |
| `#/u/:id` | Public profile: portfolio, packages, reviews | Everyone |
| `#/` | My jobs, post a job, recommended freelancers | Client |
| `#/` | Find work with search | Freelancer |
| `#/mine` | My jobs (accepted work), unread message badges | Freelancer |
| `#/portfolio` | Portfolio & packages management | Freelancer |
| `#/` | Review queue, Your jobs with Pause / Unpause | Arbiter |
| `#/job/:id` | Job page | Client, freelancer, arbiter |
| `#/profile` | Profile, wallet balance, notifications list | Everyone logged in |

Shared on every logged-in screen: top bar with role navigation, the notification bell (unread count, menu with links, Mark all as read) and Log out.

## UX rules followed (facts for the write-up)

- One main task per screen for each role (NFR10).
- These actions ask to confirm first: buy a package, close a job, arbiter release, arbiter refund, remove a portfolio item. Fund, Approve and release, and Dispute do not ask (the team may want to add a confirmation to those).
- A risk hold always shows its reason and, while it lasts, the date it ends.
- After an error, buttons turn back on so the user can retry.
- Works at phone width (375 px) with no sideways scroll; the menu wraps under the logo.

## Open points for the team

- If the course expects wireframes drawn in a design tool (Figma, Balsamiq), redraw these four with the same layout.
- Pick which flows go in the slides: the guidelines ask for "user flow from start → action → next screen".
