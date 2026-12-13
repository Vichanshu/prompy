# Prompy project context

Everything a new person or a new Claude session needs to get up to speed on
Prompy from the repository alone. Read these in order:

| File | What it holds |
| --- | --- |
| [context.md](context.md) | What Prompy is: product spec, users, goals, core features |
| [rules.md](rules.md) | Standing working rules. Follow them on every change |
| [security.md](security.md) | Security rules and a review checklist built from past review findings |
| [architecture.md](architecture.md) | Stack, repo layout, data model, auth, deploys, environment variables (names only) |
| [decisions.md](decisions.md) | Decision log: date, decision, reason |
| [roadmap.md](roadmap.md) | Issues #1 to #20 and their status |
| [chat.md](chat.md) | Dated digest of the project conversation and what was decided |

Deeper references that already live next to the code:

- `prompy/docs/authentication.md`: Better Auth setup, flows, what is public
- `prompy/docs/backend-contract.md`: data and authorization boundaries, API surface
- `prompy/docs/taxonomy-admin.md`: rules for the separate admin website (hubs, tags, DB role)
- `prompy/prisma/README.md`: database setup, tables, rules that live in SQL, migrations

## Keeping this folder current

- Update `roadmap.md` when an issue's PR opens or merges.
- Add a line to `decisions.md` (and `chat.md` when useful) when a decision is made.
- Never put secrets, tokens, connection strings or personal emails in these files.
  Environment variables are listed by name only.
- Status snapshot: these files were written on 2026-12-13 against `main` at
  commit `d90bf50` (PR #28 merged). Statements marked **(unverified)** could not
  be confirmed from the repository or GitHub.
