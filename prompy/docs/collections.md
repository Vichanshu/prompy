# Task collections

`lib/collections/definitions.ts` owns the ordered collection themes, stable
slugs, descriptions and topic-tag rules. These are **curated themes with
automatic membership**, not hand-picked endorsements of individual prompts.

A prompt belongs when its **published revision** has at least one matching
topic-tag slug. AI-tool tags do not match. The same rule is combined with
`publicPromptWhere` for overview counts, previews and detail pages: public,
published, a published revision and date, no active creator ban, and the
deployment's sample-content setting. A prompt may belong to several themes.
Broad tags such as `planning`, `practice`, `strategy` and `workflow` alone do
not qualify: they cross too many tasks.

Queries run at request time without a persistent cache. Publication, approved
tag changes, takedowns and sample visibility changes appear on the next page
load; an already open browser tab is not pushed live updates. A new matching
prompt needs no code change. A new unrelated tag does not create a theme or
automatically extend its rule. Rule changes and new themes are reviewed in a
PR with relevant content checked first.

Results are newest first, with ID as a deterministic tie-breaker and keyset
pagination (24 per page). The overview previews three current titles, labels
sample previews, and counts all eligible matches. A repeatable-read snapshot
keeps each preview/count pair and each detail/count pair consistent. Changes
between separate page loads can legitimately change a count or membership.

Empty themes are hidden from the overview and homepage. Their stable detail
URLs remain valid and explain that matching prompts are not available yet.
Unknown slugs return not-found. The original `exam-week`, `clearer-workdays`
and `build-with-care` URLs are retained. Shared prompt cards keep creator,
sample, access, image and star behavior consistent with Explore; no prompt
body is selected by the collection queries.

The existing `Collection` / `CollectionItem` tables are not used for these
rule-based views: they represent explicit membership and would need a writer
or synchronization job. There is no new schema, job, migration, dependency,
environment variable, or admin UI. Private folders and profile collection
tabs are separate features.

Initial themes were checked against existing published titles and topic
tags on 2026-12-26: study/recall, work planning, web design/code review,
content creation, finance research and careers. Financial copy describes
research and preparation, not promised investment outcomes.
