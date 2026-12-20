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
| [roadmap.md](roadmap.md) | Issues #1 to #20, the admin website issues #39 to #58, the analytics issues #96 to #108, and their status |
| [admin-website-plan.md](admin-website-plan.md) | Plan and security model for the separate admin website in `prompy_admin/` (staff sign-in decided: email code, superadmin) |
| [analytics-plan.md](analytics-plan.md) | First-party analytics (issues #96 to #108): design, event catalog, metric definitions, privacy limits, order of work |
| [chat.md](chat.md) | Dated digest of the project conversation and what was decided |

Deeper references that already live next to the code:

- `prompy/docs/authentication.md`: Better Auth setup, flows, what is public
- `prompy/docs/backend-contract.md`: data and authorization boundaries, API surface
- `prompy/docs/taxonomy-admin.md`: rules for the separate admin website (hubs, tags)
- `prompy/docs/analytics.md`: analytics events, what is stored and for how long, the collection endpoint
- `prompy/docs/admin-database.md`: the admin website's database role and every grant
- `prompy/prisma/README.md`: database setup, tables, rules that live in SQL, migrations

## Keeping this folder current

This is a standing task on **every** pull request, not a one-off (rule 4 in
[rules.md](rules.md)). The PR template (`.github/pull_request_template.md`)
carries the checklist, and the root `CLAUDE.md` tells Claude sessions the same.

| When this happens | Update |
| --- | --- |
| An issue's PR opens or merges, or an issue closes | `roadmap.md` |
| A decision, rule or preference is made | `decisions.md`, plus `rules.md` or `security.md` if it is a standing rule |
| A migration, table, env var, service or deploy step changes | `architecture.md` (env vars by name only) |
| A review finds a new class of bug | `security.md` checklist |
| Anything worth remembering from the conversation | `chat.md`, dated |

- Never put secrets, tokens, connection strings or personal emails in these files.
  Environment variables are listed by name only.
- Status snapshot: these files were written on 2026-12-13 against `main` at
  commit `d90bf50` (PR #28 merged). Statements marked **(unverified)** could not
  be confirmed from the repository or GitHub.
