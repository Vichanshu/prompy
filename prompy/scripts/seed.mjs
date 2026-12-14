// Usage:
//   npm run db:seed                                   hubs only (the starting taxonomy)
//   npm run db:seed -- --samples                      hubs, tags and the sample prompts
//   npm run db:seed -- --samples --owner=<email>      the same, owned by that account instead
//   npm run db:seed -- --remove-samples               delete every sample prompt again
//
// Every sample prompt belongs to one profile. By default that is the official
// "Prompy Samples" account, created here: it has no password or sign-in
// method, so nobody can log in as it, and its profile is the byline on every
// sample. Running with --samples also moves samples seeded earlier under
// another account to this owner, so all samples share one profile. Stars on
// them are kept.
//
// Sample prompts come from lib/catalog.ts. They are published through the real
// lifecycle (editing revision -> body, example, tags -> approved -> published)
// so the database triggers accept them, and every one is marked is_seed = true.
// Listings show them only when SHOW_SAMPLE_CONTENT allows it (on in development,
// off in production by default), always with a "Sample" label.
// Running the script again skips anything that already exists.
import { randomBytes } from "node:crypto";
import { config } from "dotenv";
import pg from "pg";

config({ path: ".env.local", quiet: true });
config({ quiet: true });

const args = process.argv.slice(2);
const flag = (name) => args.includes(`--${name}`);
const option = (name) =>
  args.find((arg) => arg.startsWith(`--${name}=`))?.slice(name.length + 3);

const withSamples = flag("samples");
const removeSamples = flag("remove-samples");
const ownerEmail = option("owner");

if (!process.env.DATABASE_URL) {
  console.error("DATABASE_URL is not set.");
  process.exit(1);
}

// Node strips the TypeScript types; catalog.ts only has type-only imports.
const { catalog, hubs } = await import("../lib/catalog.ts");

/** UUID v7 (time-ordered), matching the ids Prisma creates for Prompy tables. */
function uuidv7() {
  const bytes = randomBytes(16);
  const ms = BigInt(Date.now());
  for (let i = 0; i < 6; i += 1) bytes[i] = Number((ms >> BigInt(8 * (5 - i))) & 0xffn);
  bytes[6] = (bytes[6] & 0x0f) | 0x70;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = bytes.toString("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

const slugify = (text) =>
  text
    .normalize("NFKD")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");

/** {placeholder} names in a prompt body, as [{ key, label }]. */
const placeholders = (body) =>
  [...new Set([...body.matchAll(/\{([a-z0-9_]+)\}/gi)].map((match) => match[1]))].map(
    (key) => ({ key, label: key.replace(/_/g, " ") }),
  );

const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
await client.connect();

async function seedHubs() {
  let added = 0;
  for (const [index, hub] of hubs.entries()) {
    const { rowCount } = await client.query(
      `INSERT INTO hub (id, slug, name, description, image_key, sort_order, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, now())
       ON CONFLICT (slug) DO NOTHING`,
      [uuidv7(), hub.slug, hub.name, hub.description, hub.image.split("/").pop(), index],
    );
    added += rowCount;
  }
  console.log(`Hubs: ${added} added, ${hubs.length - added} already there.`);
}

async function tagId(name, kind) {
  const slug = slugify(name);
  await client.query(
    `INSERT INTO tag (id, slug, name, kind) VALUES ($1, $2, $3, $4)
     ON CONFLICT (slug) DO NOTHING`,
    [uuidv7(), slug, name, kind],
  );
  const { rows } = await client.query("SELECT id FROM tag WHERE slug = $1", [slug]);
  return rows[0].id;
}

/** The account that owns sample prompts. Fixed id, so re-running finds it. */
const SAMPLES_ACCOUNT = {
  id: "prompy-samples",
  name: "Prompy Samples",
  // .invalid is reserved and never delivers mail.
  email: "samples@prompy.invalid",
  handle: "prompy_samples",
  bio: "Sample prompts that show how Prompy works. Labelled Sample everywhere.",
};

/** Creates the Prompy Samples account and its official profile once. */
async function samplesAccountId() {
  const { id, name, email, handle, bio } = SAMPLES_ACCOUNT;
  // Someone could have signed up with this address first; never take it over.
  const { rows: taken } = await client.query(
    'SELECT id FROM "user" WHERE lower(email) = lower($1) AND id <> $2',
    [email, id],
  );
  if (taken.length) {
    throw new Error(
      `${email} is already used by another account (id ${taken[0].id}). ` +
        "Remove that account, or run with --owner=<email of a verified account> instead.",
    );
  }
  await client.query(
    `INSERT INTO "user" (id, name, email, email_verified, role, updated_at)
     VALUES ($1, $2, $3, false, 'user', now())
     ON CONFLICT (id) DO NOTHING`,
    [id, name, email],
  );
  await client.query(
    `INSERT INTO profile (user_id, handle, display_name, bio, is_official, updated_at)
     VALUES ($1, $2, $3, $4, true, now())
     ON CONFLICT (user_id) DO NOTHING`,
    [id, handle, name, bio],
  );
  return id;
}

async function sampleOwnerId() {
  if (!ownerEmail) return samplesAccountId();
  const { rows } = await client.query(
    'SELECT id FROM "user" WHERE lower(email) = lower($1) AND email_verified',
    [ownerEmail],
  );
  if (!rows.length) throw new Error(`No verified account found for ${ownerEmail}.`);
  return rows[0].id;
}

/** Moves every sample to one owner, so all samples share one profile. */
async function relinkSamples(ownerId) {
  const { rowCount } = await client.query(
    "UPDATE prompt SET owner_id = $1, updated_at = now() WHERE is_seed AND owner_id IS DISTINCT FROM $1",
    [ownerId],
  );
  if (rowCount) console.log(`Sample prompts: ${rowCount} moved to the samples owner.`);
}

async function seedSamples() {
  const ownerId = await sampleOwnerId();
  await relinkSamples(ownerId);
  const { rows: hubRows } = await client.query("SELECT id, slug FROM hub");
  const hubIds = new Map(hubRows.map((row) => [row.slug, row.id]));

  let added = 0;
  // Oldest first, so the first catalog entry ends up newest.
  for (const [index, item] of [...catalog].reverse().entries()) {
    const exists = await client.query("SELECT 1 FROM prompt WHERE slug = $1", [item.slug]);
    if (exists.rowCount) continue;

    const promptId = uuidv7();
    const revisionId = uuidv7();
    const paid = item.access === "paid";
    // The catalog never contains paid prompt text, so samples get an honest stand-in.
    const body = paid
      ? "Sample paid prompt. The full text is not part of the demo catalog."
      : item.promptText;
    const publishedAt = new Date(Date.UTC(2026, 11, 10, 9, index));

    await client.query("BEGIN");
    try {
      await client.query(
        `INSERT INTO prompt (id, slug, owner_id, type, access, price_minor, currency, is_seed, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, true, now())`,
        [promptId, item.slug, ownerId, item.type, item.access,
         paid ? item.priceMinor : null, paid ? "INR" : null],
      );
      await client.query(
        `INSERT INTO prompt_revision
           (id, prompt_id, version, author_id, title, summary, hub_id, language, intended_use,
            requirements, usage_instructions, limitations, attribution, locked_preview,
            placeholders, updated_at)
         VALUES ($1, $2, 1, $3, $4, $5, $6, 'en', $7, $8, $9, $10, $11, $12, $13, now())`,
        [revisionId, promptId, ownerId, item.title, item.description, hubIds.get(item.hub) ?? null,
         item.intendedUse, item.requirements, item.usageInstructions, item.limitations,
         item.attribution ?? null, paid ? item.lockedPreview : null,
         JSON.stringify(paid ? [] : placeholders(body))],
      );
      await client.query(
        "INSERT INTO prompt_revision_body (revision_id, body) VALUES ($1, $2)",
        [revisionId, body],
      );
      await client.query(
        `INSERT INTO example (id, revision_id, sample_input, output, generated_on, is_synthetic)
         VALUES ($1, $2, $3, $4, $5, true)`,
        [uuidv7(), revisionId, item.sampleInput ?? null, item.exampleOutput, item.exampleDate ?? null],
      );
      const tagIds = [
        ...(await Promise.all(item.tags.map((tag) => tagId(tag, "topic")))),
        ...(await Promise.all(item.models.map((model) => tagId(model, "ai_tool")))),
      ];
      for (const id of new Set(tagIds)) {
        await client.query(
          "INSERT INTO revision_tag (revision_id, tag_id) VALUES ($1, $2) ON CONFLICT DO NOTHING",
          [revisionId, id],
        );
      }
      await client.query(
        `UPDATE prompt_revision SET state = 'approved', submitted_at = $2, approved_at = $2,
           updated_at = now() WHERE id = $1`,
        [revisionId, publishedAt],
      );
      await client.query(
        `UPDATE prompt SET visibility = 'public', status = 'published',
           published_revision_id = $2, published_at = $3, updated_at = now() WHERE id = $1`,
        [promptId, revisionId, publishedAt],
      );
      // search_document is filled by the prompy_search_refresh trigger on publish.
      await client.query("COMMIT");
      added += 1;
    } catch (error) {
      await client.query("ROLLBACK");
      throw new Error(`Could not add sample "${item.slug}": ${error.message}`);
    }
  }
  console.log(`Sample prompts: ${added} added, ${catalog.length - added} already there.`);
}

async function removeAllSamples() {
  const { rowCount } = await client.query("DELETE FROM prompt WHERE is_seed");
  console.log(`Removed ${rowCount} sample prompts. Hubs and tags were kept.`);
}

try {
  if (removeSamples) {
    await removeAllSamples();
  } else {
    await seedHubs();
    if (withSamples) await seedSamples();
  }
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
} finally {
  await client.end();
}
