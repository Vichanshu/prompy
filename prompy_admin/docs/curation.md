# Curation: collected prompts

How prompts from open-licence sources get from a file to the Prompy site. Nothing collected is
public until an admin publishes it.

## The flow

1. **Import.** The owner runs `npm run curation:import` locally with a CSV or JSON file from an
   open-licence source. Each usable row becomes a **Waiting** candidate. Rows that are too short,
   mostly symbols, repeated in the file, or already on Prompy (same text) are skipped and counted.
2. **Review** on `/curation` (any staff member). One prompt shows at a time with its source and
   licence. The reviewer can change the title, About, prompt text, example input and output, hub,
   language, "works best with", tags and tools (untick a chip to remove it, pick from the list or
   type new ones), and the usage, requirements, limitations and credit. The three buttons at the
   bottom decide it: **Accept**, **Reject**, **Needs a second glance**. The next prompt appears at
   once. **Save changes** keeps the edits without deciding. Accepting needs a hub and an About text.
   Under the Prompt box, **Copy prompt** and **Try in Claude / ChatGPT / Perplexity / Grok** let the
   reviewer run what is in the box (unsaved edits included) on their own account at that site. A
   prompt too long for a link is copied instead and the site opens empty. Nothing is sent to Prompy.
3. **Lists** on `/curation/batch`: Accepted, Needs a second glance, Rejected, Published. A rejected
   prompt can be put back in the queue. Lists page 100 at a time; Accepted shows the oldest first (the publish order), with prompts that failed to publish last. A second-glance prompt shows under `/curation?view=second_look`.
4. **Publish** (admin or superadmin) on the Accepted list: choose an official account, tick the
   confirmation, press the button. Up to 50 accepted prompts become normal public prompts of that
   account, through the same approval as any prompt (a review decision and audit entry are
   written). A prompt that cannot be published stays Accepted with the reason shown, and is tried again after the ones not yet tried. Attribution (credit, source, licence, link) must fit in 300 characters, or the prompt is refused with that reason.

## Importing

```bash
IMPORT_DATABASE_URL="<owner connection string>" npm run curation:import -- \
  --file ./prompts.csv --source "prompts.chat" --license cc0-1.0 \
  --source-url https://github.com/f/prompts.chat --body-field prompt --title-field act
```

Add `--dry-run` first to see the counts without writing. Other options: `--input-field`,
`--output-field` (an example), `--about-field`, `--id-field`, `--credit-field`, `--tags-field`,
`--language-field`, `--credit`, `--format csv|json`. Use the connection string of the database you
mean to change, and never commit it. The script is local only; the admin site never inserts rows
itself.

### Licences

Allowed: `cc0-1.0`, `mit`, `apache-2.0`, `bsd-2-clause`, `bsd-3-clause`, `cc-by-4.0`. Everything
else (non-commercial, no-derivatives, share-alike, GPL, unknown, none) is refused by the script and
by a database check. Check the licence on the source's own page first; a tag on a mirror or dataset
card is the uploader's claim. Sites whose terms forbid collecting (21st.dev, Reddit, Instagram) are
not sources.

## What a published prompt shows

The prompt's attribution field reads: the credit (if any), the source name with its licence, and
the source link. Placeholders written as `{name}` are detected from the text.
