// Usage (run locally by the owner, never on Vercel):
//   BOOTSTRAP_DATABASE_URL="<owner connection string>" ADMIN_URL="https://admin.prompy.tech" \
//     npm run admin:bootstrap -- <email>
//
// Creates (or re-opens) the admin-site login of the account whose Prompy role is
// `superadmin`, and prints a single-use link (24 hours) to choose a password.
// Use it for the first sign-in, and again to recover a locked-out superadmin.
// The role itself is set first, in prompy/, with:
//   npm run auth:set-role -- <email> superadmin
// This is the only script that uses the owner connection; the site never does.
import { createHash, randomBytes, randomUUID } from "node:crypto";
import pg from "pg";

const email = process.argv[2]?.trim().toLowerCase();
const connectionString = process.env.BOOTSTRAP_DATABASE_URL?.trim();
const adminUrl = (process.env.ADMIN_URL?.trim() || "http://localhost:3100").replace(/\/+$/, "");

if (!email || !email.includes("@")) {
  console.error("Usage: npm run admin:bootstrap -- <email>");
  process.exit(1);
}
if (!connectionString) {
  console.error("Set BOOTSTRAP_DATABASE_URL to the owner connection string of the database to change.");
  process.exit(1);
}
if (!/^https:\/\//.test(adminUrl) && !/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(adminUrl)) {
  console.error("ADMIN_URL must be https (or http://localhost for local runs).");
  process.exit(1);
}

const client = new pg.Client({ connectionString });
await client.connect();
try {
  await client.query("BEGIN");
  const found = await client.query(
    `SELECT "id", "name", "email", "email_verified", "role", coalesce("banned", false) AS banned
       FROM "user" WHERE lower("email") = $1 FOR UPDATE`,
    [email],
  );
  const user = found.rows[0];
  if (!user) throw new Error("No Prompy account has that email address.");
  const roles = String(user.role ?? "").split(",").map((part) => part.trim());
  if (!roles.includes("superadmin")) throw new Error("That account is not a superadmin. Run auth:set-role first.");
  if (!user.email_verified || user.banned) throw new Error("The account must have a verified email and not be banned.");

  const admin = await client.query(
    `INSERT INTO "admin_user" ("id", "name", "email", "prompy_user_id", "updated_at")
     VALUES ($1, $2, $3, $4, now())
     ON CONFLICT ("prompy_user_id") DO UPDATE
       SET "name" = EXCLUDED."name", "email" = EXCLUDED."email", "disabled_at" = NULL,
           "failed_sign_ins" = 0, "locked_until" = NULL, "updated_at" = now()
     RETURNING "id"`,
    [randomUUID(), user.name, user.email.toLowerCase(), user.id],
  );
  const adminId = admin.rows[0].id;
  await client.query(
    `INSERT INTO "admin_two_factor" ("id", "secret", "backup_codes", "user_id")
     VALUES ($1, 'email-code-only', '[]', $2) ON CONFLICT ("user_id") DO NOTHING`,
    [randomUUID(), adminId],
  );
  await client.query(
    `UPDATE "admin_two_factor" SET "failed_verification_count" = 0, "locked_until" = NULL WHERE "user_id" = $1`,
    [adminId],
  );
  await client.query(`DELETE FROM "admin_session" WHERE "user_id" = $1`, [adminId]);
  await client.query(
    `UPDATE "admin_invite" SET "used_at" = now() WHERE "admin_user_id" = $1 AND "used_at" IS NULL`,
    [adminId],
  );

  const token = randomBytes(32).toString("base64url");
  const tokenHash = createHash("sha256").update(token).digest("hex");
  await client.query(
    `INSERT INTO "admin_invite" ("id", "admin_user_id", "kind", "token_hash", "expires_at")
     VALUES (uuidv7(), $1, 'invite', $2, now() + interval '24 hours')`,
    [adminId, tokenHash],
  );
  await client.query(
    `INSERT INTO "audit_log" ("actor_id", "action", "target_type", "target_id", "data")
     VALUES (NULL, 'staff.bootstrap', 'user', $1, '{"by":"owner connection"}')`,
    [user.id],
  );
  await client.query("COMMIT");

  console.log("\nOpen this link once, within 24 hours, to choose your password:\n");
  console.log(`  ${adminUrl}/invite/${token}\n`);
  console.log("It is shown only now and is not stored. Do not paste it anywhere.");
} catch (error) {
  await client.query("ROLLBACK").catch(() => {});
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
} finally {
  await client.end();
}
