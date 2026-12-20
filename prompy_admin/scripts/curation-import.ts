// Usage (run locally by the owner, never on Vercel):
//   IMPORT_DATABASE_URL="<owner connection string>" npm run curation:import -- \
//     --file ./prompts.csv --source "prompts.chat" --license cc0-1.0 \
//     --source-url https://github.com/f/prompts.chat --body-field prompt --title-field act
//
// Reads a CSV or JSON file of prompts from an open-licence source and adds them to the curation
// queue as "waiting". Nothing becomes public: reviewers accept or reject each one on the admin
// website's Curation page first. Only these licences are accepted: cc0-1.0, mit, apache-2.0,
// bsd-2-clause, bsd-3-clause, cc-by-4.0. Run with --dry-run to see the counts without writing.
// Prompts whose text already exists on Prompy, or in the queue, are skipped.
// Like admin:bootstrap, this is a local script with the owner connection; the site never uses it.
import { readFileSync } from "node:fs";
import { parseArgs } from "node:util";
import pg from "pg";

import { checkSource, readRecords, summarise, toCandidates } from "../lib/curation/import";

const { values } = parseArgs({
  options: {
    file: { type: "string" },
    format: { type: "string" },
    source: { type: "string" },
    license: { type: "string" },
    "source-url": { type: "string" },
    credit: { type: "string" },
    "body-field": { type: "string", default: "prompt" },
    "title-field": { type: "string" },
    "input-field": { type: "string" },
    "output-field": { type: "string" },
    "about-field": { type: "string" },
    "id-field": { type: "string" },
    "credit-field": { type: "string" },
    "tags-field": { type: "string" },
    "language-field": { type: "string" },
    "dry-run": { type: "boolean", default: false },
  },
});

const fail = (message: string): never => {
  console.error(message);
  process.exit(1);
};

if (!values.file || !values.source || !values.license) {
  fail("Usage: npm run curation:import -- --file <csv|json> --source <name> --license <id> [--source-url https://...] [--body-field prompt] [--title-field act] [--dry-run]");
}
const problem = checkSource({ name: values.source!, license: values.license!, url: values["source-url"] });
if (problem) fail(problem);

const format = values.format ?? (values.file!.toLowerCase().endsWith(".json") ? "json" : "csv");
if (format !== "csv" && format !== "json") fail("--format must be csv or json.");

const records = readRecords(readFileSync(values.file!, "utf8"), format as "csv" | "json");
const bodyField = values["body-field"]!;
if (records.length > 0 && !(bodyField in records[0]!)) {
  fail(`The file has no "${bodyField}" column. Columns found: ${Object.keys(records[0]!).join(", ")}. Use --body-field to name the one with the prompt text.`);
}
const { candidates, skipped } = toCandidates(records, {
  body: bodyField, title: values["title-field"], input: values["input-field"], output: values["output-field"], about: values["about-field"],
  id: values["id-field"], credit: values["credit-field"], tags: values["tags-field"], language: values["language-field"],
});
for (const line of summarise(records.length, candidates.length, skipped)) console.log(line);
if (values["dry-run"]) {
  console.log("Dry run: nothing was written.");
  process.exit(0);
}

const connectionString = process.env.IMPORT_DATABASE_URL?.trim();
if (!connectionString) fail("Set IMPORT_DATABASE_URL to the owner connection string of the database to change.");
console.log(`Writing to ${new URL(connectionString!).hostname.replace(/^[^.]+/, "<id>")}`);

const client = new pg.Client({ connectionString });
await client.connect();
let added = 0;
let alreadyThere = 0;
try {
  await client.query("BEGIN");
  for (const item of candidates) {
    const result = await client.query(
      `INSERT INTO "curation_item" ("source_name", "source_url", "external_id", "license", "credit", "title", "about", "body",
                                   "example_input", "example_output", "language", "tags", "content_hash")
       SELECT $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12::jsonb, "prompy_curation_hash"($8)
        WHERE NOT EXISTS (SELECT 1 FROM "prompt_revision" WHERE "content_hash" = "prompy_curation_hash"($8))
       ON CONFLICT DO NOTHING
       RETURNING "id"`,
      [values.source, values["source-url"] ?? null, item.externalId, values.license, item.credit ?? values.credit ?? null, item.title, item.about,
       item.body, item.exampleInput, item.exampleOutput, item.language, JSON.stringify(item.tags)],
    );
    if (result.rowCount) added += 1;
    else alreadyThere += 1;
  }
  await client.query("COMMIT");
} catch (error) {
  await client.query("ROLLBACK").catch(() => {});
  throw error;
} finally {
  await client.end();
}
console.log(`Added ${added} to the queue. ${alreadyThere} were already on Prompy or in the queue.`);
