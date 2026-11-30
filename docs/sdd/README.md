# System Design Document (Milestone 3): working material

Design material for the Milestone 3 SDD, taken from the code as built (commit `75c4625` plus the uncommitted repository-layer change). It is input for the team's own SDD write-up and presentation, not the finished document.

| File | SDD part |
|---|---|
| [01-architecture.md](01-architecture.md) | System architecture: style, components, runtime, key decisions |
| [02-module-design.md](02-module-design.md) | Module design: every file, its responsibility and dependencies |
| [03-database-schema.md](03-database-schema.md) | Database schema: 13 tables, dictionary |
| [04-ui-design.md](04-ui-design.md) | UI: screens, routes, user flows, wireframes |
| [05-traceability.md](05-traceability.md) | SRS → SDD → code → tests |
| [06-outline.md](06-outline.md) | Suggested SDD sections and the 10 presentation slides |

## Diagrams and wireframes

- `diagrams/*.mmd` are Mermaid sources (GitHub shows them as diagrams). `diagrams/*.png` are the same diagrams rendered for Overleaf / LaTeX.
- `wireframes/*.svg` are low-fidelity wireframes; `wireframes/*.png` are the same for LaTeX.
- To re-render after editing a `.mmd` file: `node scripts/render-diagrams.js` (uses the Chrome installed on the machine).

| Diagram | Shows |
|---|---|
| `context` | Actors and the systems Trustlance talks to |
| `architecture` | Layers and modules |
| `submit-sequence` | Submitting work: risk check, flag, approval |
| `milestone-states` | Milestone lifecycle in the contract |
| `er` | Database tables and relations |
| `flow-client`, `flow-freelancer`, `flow-arbiter` | User flows per role |
