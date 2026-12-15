// Usage: npm run auth:set-role -- <email> <user|reviewer|admin|superadmin>
// Grants a role directly in the database, e.g. to create the first admin.
// `superadmin` can be set only here: no screen on the admin site grants it.
// After that, the superadmin manages reviewers and admins from the admin site.
import { config } from "dotenv";
import pg from "pg";

config({ path: ".env.local", quiet: true });
config({ quiet: true });

const ROLES = ["user", "reviewer", "admin", "superadmin"];
const [email, role] = process.argv.slice(2);
if (!email || !ROLES.includes(role)) {
  console.error(`Usage: npm run auth:set-role -- <email> <${ROLES.join("|")}>`);
  process.exit(1);
}
if (!process.env.DATABASE_URL) {
  console.error("DATABASE_URL is not set.");
  process.exit(1);
}

const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
await client.connect();
try {
  const { rowCount } = await client.query(
    'UPDATE "user" SET role = $2, updated_at = now() WHERE lower(email) = lower($1)',
    [email, role],
  );
  if (!rowCount) {
    console.error(`No account found for ${email}.`);
    process.exitCode = 1;
  } else {
    console.log(`${email} is now ${role}. The change applies on their next request.`);
  }
} finally {
  await client.end();
}
