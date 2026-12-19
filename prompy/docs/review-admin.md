# Reviewing prompts from the admin website

> **The screens exist (issue #47).** On the admin website, `/review` is the
> queue and `/review/<version>` is the review page: details, full prompt text
> (each open is audited as `revision.body_view`), a diff against the live
> version for updates, possible duplicates, the creator's summary and history,
> and the three decisions. Reviewers, admins and the superadmin can use them.
> The read-only views behind them are `admin_review_detail`,
> `admin_review_variants`, `admin_review_examples`, `admin_review_duplicates`
> and `admin_creator_summary` (migration `20261215050000_admin_review_views`).
> The old `/moderation` page in this app was removed.

Prompy's review decisions are made on the separate admin website, which shares
this app's Neon database. This app has no review screens and no route that
publishes, approves, rejects or takes a prompt down. Every decision goes through
the database functions below, added by migration
`20261215000000_publishing_workflow` (issue 11). The database refuses any other
way of making these changes, whoever sends them.

## What creators do in this app

| Creator action | Status change | Route |
| --- | --- | --- |
| Submit a draft | `draft` → `submitted` (visibility becomes `public`, still unlisted) | `POST /api/me/prompts/<id>/submit` |
| Withdraw before a decision | `submitted` → `draft` | `POST /api/me/prompts/<id>/withdraw` |
| Resubmit after changes were requested | `changes_requested` → `submitted` | `POST /api/me/prompts/<id>/submit` |
| Start, or discard, an update of a live prompt | new `editing` version; the prompt stays `published` | `POST` / `DELETE /api/me/prompts/<id>/update` |
| Archive their own prompt | `published` → `archived` | `POST /api/me/prompts/<id>/archive` |
| Restore their own archive | `archived` → `published` (not after a staff takedown) | `POST /api/me/prompts/<id>/restore` |

Limits: 20 submissions a day and 10 versions waiting at once, per person. Paid
prompts need a public preview (`locked_preview`, up to 1,000 characters) before
they can be submitted.

## Reading the queue

- `review_queue`: one row per version waiting for a decision (`state =
  'submitted'`), oldest `submitted_at` first is the fair order. `is_update` is
  true for an update of a live prompt. `access`, `price_minor` and `currency`
  show what the prompt will cost once approved (a proposed price change is
  included). `owner_banned` flags creators who are banned right now.
- The prompt text is in `prompt_revision_body` (and `prompt_variant_body` for
  model-specific versions), keyed by `revision_id`. Examples are in `example`.
- `review_history`: every decision, with the reviewer, the note shown to the
  creator (`note_to_author`) and the staff-only `internal_note`.

## Making a decision

All functions take the reviewer's user id (`user.id`). The reviewer must have
the `admin` role, must not be actively banned and must not own the prompt.

| Function | Effect |
| --- | --- |
| `prompy_review_approve(revision_id, reviewer_id, note default null)` | The optional note is stored as `note_to_author` on the decision (approval notes are not shown to creators today; `internal_note` stays empty). First version: the prompt becomes `published` and listed. Update: the new version replaces the live one (the old one becomes `superseded`), and a proposed price takes effect. The first publish date is kept. Returns the prompt's status. |
| `prompy_review_request_changes(revision_id, reviewer_id, note_to_author, internal_note default null)` | The creator sees the note and can edit and resubmit. An update leaves the live version up. |
| `prompy_review_reject(revision_id, reviewer_id, note_to_author, internal_note default null)` | Final. A first version becomes `rejected` (the creator can only delete it). A rejected update leaves the live version up; the creator may start a new update. |
| `prompy_moderation_archive(prompt_id, reviewer_id, reason)` | Takes a published prompt down (`archived`, `archived_by_staff = true`). Only a published prompt: an archived one (the owner's, or an earlier takedown) is refused as stale. The creator sees the reason and cannot restore it or start an update. |
| `prompy_moderation_restore(prompt_id, reviewer_id)` | Lists a staff takedown again. |

Notes to the creator are required for request changes, reject and takedowns,
and are limited to 2,000 characters (reasons: 500). Each call writes a
`review_decision` row (except takedowns) and an `audit_log` row.

Each function locks the prompt, then the version, so two reviewers, or a
reviewer and a withdrawing creator, cannot both win. Show these errors as plain
messages instead of retrying:

| Error message starts with | Meaning |
| --- | --- |
| `prompy_review_stale` | Someone else already decided, or the creator withdrew it. Reload the queue. |
| `prompy_review_not_found` | No such version or prompt. |
| `prompy_review_not_staff` | The reviewer id is not an unbanned admin. |
| `prompy_review_self` | A reviewer cannot decide on their own prompt. An admin or the superadmin can (migration `20261219020000_admin_self_review`); the audit entry then carries `ownPrompt: true`. |
| `prompy_review_note_required` / `prompy_review_note_too_long` | Fix the note. |

## Database role for the admin website

The admin website's role, `prompy_admin_site`, is created and granted by
migration `20261215010000_admin_database_role`; see
[admin-database.md](admin-database.md) for every grant. For reviews it can read
`review_queue` and `review_history` and run the five functions above. It
cannot read the body tables directly: the full text of a version, with each
model variant, comes from `prompy_admin_read_revision_body(revision, actor)`,
which checks that the actor is an unbanned `admin` or `reviewer` and writes a
`revision.body_view` row to `audit_log` on every read. Nothing here can update
`prompt` or `prompt_revision`: only the functions make those changes.

## Rules the database enforces for everyone

- Only these prompt moves: `draft` → `submitted`, `submitted` → `draft`,
  `changes_requested` → `submitted`, `published` ↔ `archived` by the owner
  (not after a staff takedown); reviewer moves only inside the functions above.
  A new prompt must start as a draft.
- Only these version moves: `editing` → `submitted` → `editing` (withdraw),
  `changes_requested` → `submitted`; approve, request changes, reject and
  supersede only inside the functions. A new version starts as `editing`.
- At most one open version (editing, submitted or changes requested) per prompt.
- A `review_decision` row must match the version's state and can only be
  written by the functions.
- Search rows, star rules and counts follow every move automatically.
