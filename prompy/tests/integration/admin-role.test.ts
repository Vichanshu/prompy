// Needs a migrated database (npm run db:migrate:deploy). Run it on a Neon test branch.
//
// Proves what the admin website's database role (prompy_admin_site, issue #41)
// can and cannot do. Each test runs inside a transaction that is rolled back, so
// nothing is left behind. The tests act as the role with SET LOCAL ROLE, which
// needs no password; the owner connection is only used to set up fixtures.
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { config } from "dotenv";
import pg from "pg";

config({ path: ".env.local", quiet: true });
config({ quiet: true });

const ROLE = "prompy_admin_site";
const connectionString = (process.env.DIRECT_URL ?? process.env.DATABASE_URL ?? "").replace(
  "-pooler.",
  ".",
);
// A pool, not one long-lived client: Neon can drop an idle connection, and a pool
// replaces a dead one instead of failing every later test.
const pool = new pg.Pool({ connectionString, max: 2 });
pool.on("error", () => {});

// The staff login tables (issue #42): the one place the role may write. The role
// can read all of them too (Better Auth needs the password and code hashes to
// sign people in), so they are checked separately from the admin views.
const AUTH_WRITES: Record<string, string[]> = {
  admin_account: ["INSERT", "SELECT", "UPDATE"],
  admin_auth_event: ["INSERT", "SELECT"],
  admin_invite: ["INSERT", "SELECT", "UPDATE"],
  admin_rate_limit: ["DELETE", "INSERT", "SELECT", "UPDATE"],
  admin_session: ["DELETE", "INSERT", "SELECT", "UPDATE"],
  admin_two_factor: ["INSERT", "SELECT", "UPDATE"],
  admin_user: ["INSERT", "SELECT", "UPDATE"],
  admin_verification: ["DELETE", "INSERT", "SELECT", "UPDATE"],
};

// Everything the role may read. Keep in step with docs/admin-database.md.
const READABLE = [
  ...Object.keys(AUTH_WRITES),
  "admin_analytics_daily",
  "admin_analytics_status",
  "admin_analytics_today",
  "admin_content_matches",
  "admin_cron_runs",
  "admin_revision_labels",
  "admin_revision_tests",
  "admin_creator_summary",
  "admin_curation_counts",
  "admin_curation_item",
  "admin_curation_publisher",
  "admin_job_overview",
  "admin_hub_request_queue",
  "admin_hub_usage",
  "admin_platform_setting",
  "admin_platform_setting_history",
  "admin_search_budget",
  "admin_tag_usage",
  "admin_review_detail",
  "admin_review_duplicates",
  "admin_review_examples",
  "admin_prompt_decisions",
  "admin_prompt_reports",
  "admin_report_detail",
  "admin_report_queue",
  "admin_prompt_revisions",
  "admin_review_variants",
  "admin_user_activity",
  "admin_user_follows",
  "admin_staff_access",
  "admin_staff_list",
  "admin_creator_eligibility",
  "admin_creator_dispute_flags",
  "admin_topup_log",
  "admin_wallet_entries",
  "admin_wallet_overview",
  "admin_withdrawal_overview",
  "admin_order_overview",
  "admin_order_webhooks",
  "admin_security_changes",
  "admin_signin_daily",
  "admin_star_daily",
  "admin_staff_sessions",
  "admin_payment_log",
  "admin_prompt_overview",
  "admin_refund_log",
  "admin_user_login_methods",
  "admin_user_overview",
  "admin_user_sessions",
  "admin_webhook_log",
  "hub",
  "review_history",
  "review_queue",
  "search_embedding_jobs",
  "search_embedding_log",
  "search_index_status",
  "tag",
];

// Every function the role may run.
const RUNNABLE = [
  "prompy_admin_audit_actions",
  "prompy_curation_decide",
  "prompy_curation_edit",
  "prompy_curation_publish",
  "prompy_admin_setting_set",
  "prompy_admin_bulk_dismiss_reporter",
  "prompy_admin_resolve_hub_request",
  "prompy_admin_resolve_report",
  "prompy_admin_record_test",
  "prompy_admin_audit_user_view",
  "prompy_admin_ban_user",
  "prompy_admin_ban_version",
  "prompy_admin_audit_export",
  "prompy_admin_audit_page",
  "prompy_admin_auth_events_page",
  "prompy_admin_invite_staff",
  "prompy_admin_read_revision_body",
  "prompy_admin_reissue_invite",
  "prompy_admin_remove_staff",
  "prompy_admin_revoke_entitlement",
  "prompy_admin_approve_withdrawal",
  "prompy_admin_reject_withdrawal",
  "prompy_admin_pay_withdrawal",
  "prompy_admin_reveal_payout",
  "prompy_admin_signin_attention",
  "prompy_admin_revoke_staff_sessions",
  "prompy_admin_search_reindex",
  "prompy_admin_search_retry_failed",
  "prompy_admin_set_login_disabled",
  "prompy_admin_set_official",
  "prompy_admin_set_staff_role",
  "prompy_admin_sign_out_user",
  "prompy_admin_unban_bound",
  "prompy_admin_hub_upsert",
  "prompy_admin_search_log_run",
  "prompy_admin_hub_delete",
  "prompy_admin_tag_rename",
  "prompy_admin_tag_delete",
  "prompy_moderation_archive",
  "prompy_admin_takedown_version",
  "prompy_admin_restore_bound",
  "prompy_admin_review_approve",
  "prompy_admin_review_reject",
  "prompy_admin_review_request_changes",
];

// Column names that must never appear in an admin view.
const FORBIDDEN_COLUMNS = /^(?!has_)(.*password|.*token|.*secret|.*payload|.*body|value|.*access_key|.*refresh)/i;

type Row = Record<string, unknown>;

/** Runs `run` in a transaction as the owner, then as the role, and always rolls back. */
async function asAdmin<T>(
  run: (query: (sql: string, params?: unknown[]) => Promise<Row[]>) => Promise<T>,
  setup?: (query: (sql: string, params?: unknown[]) => Promise<Row[]>) => Promise<void>,
): Promise<T> {
  const client = await pool.connect();
  const query = async (sql: string, params?: unknown[]) => (await client.query(sql, params)).rows as Row[];
  let broken = false;
  try {
    await client.query("BEGIN");
    if (setup) await setup(query);
    await client.query(`SET LOCAL ROLE ${ROLE}`);
    return await run(query);
  } catch (error) {
    // A dead connection cannot roll back; hand it back as broken so the pool drops it.
    if ((error as { code?: string }).code === undefined && /connection|terminated|ECONN/i.test(String(error))) {
      broken = true;
    }
    throw error;
  } finally {
    if (!broken) await client.query("ROLLBACK").catch(() => (broken = true));
    client.release(broken ? true : undefined);
  }
}

/** Asserts the statement is refused by Postgres with a permission error. */
async function assertDenied(sql: string, params?: unknown[]) {
  await assert.rejects(
    asAdmin((query) => query(sql, params)),
    (error: { code?: string }) => error.code === "42501",
    `expected "${sql}" to be denied for ${ROLE}`,
  );
}

const unique = () => Math.random().toString(36).slice(2, 10);

async function createUser(
  query: (sql: string, params?: unknown[]) => Promise<Row[]>,
  options: { role?: string; banned?: boolean } = {},
) {
  const id = `u_${unique()}`;
  await query(
    `INSERT INTO "user" ("id", "name", "email", "email_verified", "role", "banned")
     VALUES ($1, 'Test User', $2, true, $3, $4)`,
    [id, `${id}@example.test`, options.role ?? "user", options.banned ?? false],
  );
  return id;
}

before(async () => {
  assert.ok(connectionString, "DATABASE_URL is not set");
  // Lets the owner act as the role in tests. The owner created the role, so it holds ADMIN OPTION.
  await pool.query(`GRANT ${ROLE} TO CURRENT_USER WITH SET TRUE, INHERIT FALSE`);
});

after(() => pool.end());

describe("the admin role", () => {
  it("has no special rights and sets its own timeouts", async () => {
    const [role] = (
      await pool.query(
        `SELECT rolsuper, rolcreatedb, rolcreaterole, rolreplication, rolbypassrls, rolconfig
           FROM pg_roles WHERE rolname = $1`,
        [ROLE],
      )
    ).rows;
    assert.ok(role, "the role exists");
    assert.equal(role.rolsuper, false);
    assert.equal(role.rolcreatedb, false);
    assert.equal(role.rolcreaterole, false);
    assert.equal(role.rolreplication, false);
    assert.equal(role.rolbypassrls, false);
    const settings = (role.rolconfig as string[]).join(" ");
    assert.match(settings, /statement_timeout=15s/);
    assert.match(settings, /idle_in_transaction_session_timeout=30s/);
  });

  it("can read exactly the listed views and tables, and nothing else", async () => {
    const readable = (
      await pool.query(
        `SELECT c.relname FROM pg_class c
          WHERE c.relnamespace = 'public'::regnamespace AND c.relkind IN ('r', 'v', 'm', 'p', 'f')
            AND (has_table_privilege($1, c.oid, 'SELECT') OR has_any_column_privilege($1, c.oid, 'SELECT'))
          ORDER BY c.relname`,
        [ROLE],
      )
    ).rows.map((row) => row.relname);
    assert.deepEqual(readable, [...READABLE].sort());
  });

  it("writes only the staff login tables, with exactly the listed rights", async () => {
    const rights = (
      await pool.query(
        `SELECT c.relname,
                array_remove(ARRAY[
                  CASE WHEN has_table_privilege($1, c.oid, 'SELECT') THEN 'SELECT' END,
                  CASE WHEN has_table_privilege($1, c.oid, 'INSERT') THEN 'INSERT' END,
                  CASE WHEN has_table_privilege($1, c.oid, 'UPDATE') THEN 'UPDATE' END,
                  CASE WHEN has_table_privilege($1, c.oid, 'DELETE') THEN 'DELETE' END
                ], NULL) AS rights
           FROM pg_class c
          WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'r'
            AND (has_table_privilege($1, c.oid, 'INSERT') OR has_table_privilege($1, c.oid, 'UPDATE')
              OR has_table_privilege($1, c.oid, 'DELETE'))
          ORDER BY c.relname`,
        [ROLE],
      )
    ).rows;
    const actual = Object.fromEntries(rights.map((row) => [row.relname, [...row.rights].sort()]));
    assert.deepEqual(actual, AUTH_WRITES);
  });

  it("has no truncate, reference or trigger right, no column-level write, and no write on any view", async () => {
    const writable = (
      await pool.query(
        `SELECT c.relname FROM pg_class c
          WHERE c.relnamespace = 'public'::regnamespace AND c.relkind IN ('r', 'v', 'm', 'p', 'f')
            AND c.relname <> ALL ($2)
            AND (has_table_privilege($1, c.oid, 'INSERT') OR has_table_privilege($1, c.oid, 'UPDATE')
              OR has_table_privilege($1, c.oid, 'DELETE') OR has_table_privilege($1, c.oid, 'TRUNCATE')
              OR has_table_privilege($1, c.oid, 'REFERENCES') OR has_table_privilege($1, c.oid, 'TRIGGER')
              OR has_any_column_privilege($1, c.oid, 'INSERT') OR has_any_column_privilege($1, c.oid, 'UPDATE')
              OR has_any_column_privilege($1, c.oid, 'REFERENCES'))`,
        [ROLE, Object.keys(AUTH_WRITES)],
      )
    ).rows;
    assert.deepEqual(writable, []);
    const extra = (
      await pool.query(
        `SELECT c.relname FROM pg_class c
          WHERE c.relnamespace = 'public'::regnamespace AND c.relname = ANY ($2)
            AND (has_table_privilege($1, c.oid, 'TRUNCATE') OR has_table_privilege($1, c.oid, 'REFERENCES')
              OR has_table_privilege($1, c.oid, 'TRIGGER'))`,
        [ROLE, Object.keys(AUTH_WRITES)],
      )
    ).rows;
    assert.deepEqual(extra, []);
  });

  it("has no right on any sequence and cannot create objects", async () => {
    const sequences = (
      await pool.query(
        `SELECT c.relname FROM pg_class c
          WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'S'
            AND (has_sequence_privilege($1, c.oid, 'USAGE') OR has_sequence_privilege($1, c.oid, 'SELECT')
              OR has_sequence_privilege($1, c.oid, 'UPDATE'))`,
        [ROLE],
      )
    ).rows;
    assert.deepEqual(sequences, []);
    const [schema] = (
      await pool.query(
        `SELECT has_schema_privilege($1, 'public', 'USAGE') AS usage,
                has_schema_privilege($1, 'public', 'CREATE') AS create`,
        [ROLE],
      )
    ).rows;
    assert.equal(schema.usage, true);
    assert.equal(schema.create, false);
    await assertDenied(`CREATE TABLE "admin_role_test_table" (id int)`);
  });

  it("can run exactly the listed SECURITY DEFINER functions", async () => {
    const runnable = (
      await pool.query(
        `SELECT p.proname FROM pg_proc p
          WHERE p.pronamespace = 'public'::regnamespace AND p.prosecdef
            AND p.prorettype <> 'trigger'::regtype
            AND has_function_privilege($1, p.oid, 'EXECUTE')
          ORDER BY p.proname`,
        [ROLE],
      )
    ).rows.map((row) => row.proname);
    assert.deepEqual(runnable, [...RUNNABLE].sort());
  });

  it("pins the search path of every SECURITY DEFINER function and keeps PUBLIC off it", async () => {
    const functions = (
      await pool.query(
        `SELECT p.proname, p.proconfig, has_function_privilege('public', p.oid, 'EXECUTE') AS public_exec
           FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.prosecdef
            AND p.prorettype <> 'trigger'::regtype`,
      )
    ).rows;
    assert.ok(functions.length >= RUNNABLE.length);
    for (const fn of functions) {
      assert.ok(
        (fn.proconfig as string[] | null)?.some((setting) => /^search_path=.*pg_temp$/.test(setting)),
        `${fn.proname} must set search_path with pg_temp last`,
      );
      assert.equal(fn.public_exec, false, `${fn.proname} must not be executable by PUBLIC`);
    }
  });

  it("cannot run internal helpers or the search rebuild directly", async () => {
    await assertDenied(`SELECT "prompy_search_refresh"(gen_random_uuid())`);
    await assertDenied(`SELECT "prompy_review_lock"(gen_random_uuid())`);
    await assertDenied(`SELECT "prompy_admin_check_staff"('someone')`);
    await assertDenied(`SELECT "prompy_admin_check_admin"('someone')`);
    await assertDenied(`SELECT "prompy_admin_check_user_target"('someone', 'other')`);
    // The unbound unban: the role must go through the wrapper bound to the ban it was shown.
    await assertDenied(`SELECT "prompy_admin_unban_user"('someone', 'other', NULL)`);
    // The unbound review decisions and the bind helper: the role must go through the bound wrappers.
    await assertDenied(`SELECT "prompy_review_approve"(gen_random_uuid(), 'someone', NULL)`);
    await assertDenied(`SELECT "prompy_review_reject"(gen_random_uuid(), 'someone', 'x', NULL)`);
    await assertDenied(`SELECT "prompy_review_request_changes"(gen_random_uuid(), 'someone', 'x', NULL)`);
    await assertDenied(`SELECT "prompy_admin_review_bind"(gen_random_uuid(), now())`);
    // The unaudited search functions: the role must go through the audited wrappers.
    await assertDenied(`SELECT "prompy_search_admin_reindex"(ARRAY[]::uuid[], false)`);
    await assertDenied(`SELECT "prompy_search_admin_retry_failed"()`);
  });
});

describe("tables the role cannot touch", () => {
  const closed = [
    "account",
    "session",
    "verification",
    "rate_limit",
    "prompt_revision_body",
    "prompt_variant_body",
    "payment_webhook_event",
    "user",
    "profile",
    "prompt",
    "prompt_revision",
    "example",
    "payment",
    "refund",
    "purchase_order",
    "entitlement",
    "audit_log",
    "job_outbox",
  ];

  for (const table of closed) {
    it(`cannot read ${table}`, async () => {
      await assertDenied(`SELECT * FROM "${table}" LIMIT 1`);
    });
  }

  it("cannot read secret columns by name", async () => {
    await assertDenied(`SELECT "password" FROM "account"`);
    await assertDenied(`SELECT "access_token", "refresh_token", "id_token" FROM "account"`);
    await assertDenied(`SELECT "token" FROM "session"`);
    await assertDenied(`SELECT "value" FROM "verification"`);
    await assertDenied(`SELECT "payload" FROM "payment_webhook_event"`);
    await assertDenied(`SELECT "body" FROM "prompt_revision_body"`);
    // The audit log is read only through the role-checking functions (issue #44).
    await assertDenied(`SELECT * FROM "audit_log"`);
    await assertDenied(`SELECT * FROM "admin_audit_log"`);
  });

  for (const table of ["prompt", "user", "payment", "audit_log", "hub", "tag", "profile", "star"]) {
    it(`cannot change ${table}`, async () => {
      await assertDenied(`UPDATE "${table}" SET "created_at" = now()`);
      await assertDenied(`DELETE FROM "${table}"`);
      await assertDenied(`INSERT INTO "${table}" DEFAULT VALUES`);
      await assertDenied(`TRUNCATE "${table}"`);
    });
  }

  it("cannot change a view", async () => {
    // Views are not updatable, and the role has no write right on them either.
    for (const sql of [
      `UPDATE "admin_user_overview" SET "role" = 'admin'`,
      `DELETE FROM "admin_user_sessions"`,
      `INSERT INTO "admin_user_login_methods" DEFAULT VALUES`,
    ]) {
      await assert.rejects(
        asAdmin((query) => query(sql)),
        (error: { code?: string }) => error.code === "42501" || error.code === "55000" || error.code === "0A000",
        sql,
      );
    }
  });
});

describe("admin views", () => {
  it("list no secret column", async () => {
    const columns = (
      await pool.query(
        `SELECT table_name, column_name FROM information_schema.columns
          WHERE table_schema = 'public' AND table_name LIKE 'admin\\_%'
            AND table_name IN (SELECT table_name FROM information_schema.views WHERE table_schema = 'public')`,
      )
    ).rows;
    assert.ok(columns.length > 0);
    const offending = columns.filter((column) => FORBIDDEN_COLUMNS.test(column.column_name));
    assert.deepEqual(offending, []);
  });

  it("show login methods and sessions without any secret", async () => {
    const secrets = ["pw-hash-secret-1", "oauth-access-secret-2", "oauth-refresh-secret-3", "session-token-secret-4"];
    let userId = "";
    const rows = await asAdmin(
      async (query) => {
        const methods = await query(`SELECT * FROM "admin_user_login_methods" WHERE "user_id" = $1`, [userId]);
        const sessions = await query(`SELECT * FROM "admin_user_sessions" WHERE "user_id" = $1`, [userId]);
        const overview = await query(`SELECT * FROM "admin_user_overview" WHERE "user_id" = $1`, [userId]);
        return { methods, sessions, overview };
      },
      async (query) => {
        userId = await createUser(query);
        await query(
          `INSERT INTO "account" ("id", "account_id", "provider_id", "user_id", "password", "access_token", "refresh_token", "updated_at")
           VALUES ($1, $2, 'credential', $3, $4, $5, $6, now()), ($7, $8, 'google', $3, NULL, NULL, NULL, now())`,
          [`a_${unique()}`, userId, userId, secrets[0], secrets[1], secrets[2], `a_${unique()}`, `g_${userId}`],
        );
        await query(
          `INSERT INTO "session" ("id", "expires_at", "token", "updated_at", "ip_address", "user_agent", "user_id")
           VALUES ($1, now() + interval '1 day', $2, now(), '203.0.113.9', 'test-agent', $3)`,
          [`s_${unique()}`, secrets[3], userId],
        );
      },
    );

    assert.equal(rows.methods.length, 2);
    const byProvider = Object.fromEntries(rows.methods.map((row) => [row.provider_id, row.has_password]));
    assert.deepEqual(byProvider, { credential: true, google: false });
    assert.equal(rows.sessions.length, 1);
    assert.equal(rows.sessions[0].is_active, true);
    assert.equal(rows.sessions[0].ip_address, "203.0.113.9");
    assert.equal(rows.overview.length, 1);
    assert.equal(rows.overview[0].active_sessions, 1);

    const everything = JSON.stringify(rows);
    for (const secret of secrets) assert.ok(!everything.includes(secret), `${secret} leaked`);
  });

  it("show a ban only while it is in force", async () => {
    let expired = "";
    let permanent = "";
    const rows = await asAdmin(
      (query) =>
        query(`SELECT "user_id", "is_banned_now" FROM "admin_user_overview" WHERE "user_id" = ANY ($1)`, [
          [expired, permanent],
        ]),
      async (query) => {
        expired = await createUser(query);
        permanent = await createUser(query);
        await query(`UPDATE "user" SET "banned" = true, "ban_expires" = now() - interval '1 day' WHERE "id" = $1`, [expired]);
        await query(`UPDATE "user" SET "banned" = true WHERE "id" = $1`, [permanent]);
      },
    );
    const state = Object.fromEntries(rows.map((row) => [row.user_id, row.is_banned_now]));
    assert.deepEqual(state, { [expired]: false, [permanent]: true });
  });

  it("show webhook events as a summary without the raw payload", async () => {
    const eventId = `evt_${unique()}`;
    const rows = await asAdmin(
      (query) => query(`SELECT * FROM "admin_webhook_log" WHERE "event_id" = $1`, [eventId]),
      async (query) => {
        await query(
          `INSERT INTO "payment_webhook_event" ("id", "provider", "event_id", "event_type", "payload", "error")
           VALUES (uuidv7(), 'razorpay', $1, 'payment.captured', '{"card":{"last4":"4242"},"contact":"+910000000000"}'::jsonb, $2)`,
          // The table itself refuses errors over 200 characters (issue #15); the view still cuts at 200.
          [eventId, "x".repeat(200)],
        );
      },
    );
    assert.equal(rows.length, 1);
    assert.equal(rows[0].event_type, "payment.captured");
    assert.equal((rows[0].error as string).length, 200);
    const json = JSON.stringify(rows[0]);
    assert.ok(!json.includes("4242"));
    assert.ok(!json.includes("+910000000000"));
  });

  it("count only processed refunds as refunded, and show pending ones apart", async () => {
    let paymentId = "";
    const [row] = await asAdmin(
      (query) => query(`SELECT * FROM "admin_payment_log" WHERE "payment_id" = $1`, [paymentId]),
      async (query) => {
        const owner = await createUser(query);
        const buyer = await createUser(query);
        const [prompt] = await query(
          `INSERT INTO "prompt" ("id", "slug", "owner_id", "updated_at") VALUES (uuidv7(), $1, $2, now()) RETURNING "id"`,
          [`admin-role-${unique()}`, owner],
        );
        const [revision] = await query(
          `INSERT INTO "prompt_revision" ("id", "prompt_id", "version", "title", "updated_at")
           VALUES (uuidv7(), $1, 1, 'Paid title', now()) RETURNING "id"`,
          [prompt.id],
        );
        // The database only lets an order become paid after a captured payment (issue #14).
        const [order] = await query(
          `INSERT INTO "purchase_order" ("id", "buyer_id", "prompt_id", "revision_id", "amount_minor", "currency", "status", "provider", "fee_bps", "platform_fee_minor", "creator_earnings_minor", "updated_at")
           VALUES (uuidv7(), $1, $2, $3, 10000, 'INR', 'created', 'test', 0, 0, 10000, now()) RETURNING "id"`,
          [buyer, prompt.id, revision.id],
        );
        const [payment] = await query(
          `INSERT INTO "payment" ("id", "order_id", "provider", "provider_payment_id", "status", "amount_minor", "currency", "captured_at", "updated_at")
           VALUES (uuidv7(), $1, 'test', $2, 'captured', 10000, 'INR', now(), now()) RETURNING "id"`,
          [order.id, `pay_${unique()}`],
        );
        await query(`UPDATE "purchase_order" SET "status" = 'paid', "paid_at" = now() WHERE "id" = $1`, [order.id]);
        await query(`UPDATE "payment" SET "status" = 'partially_refunded' WHERE "id" = $1`, [payment.id]);
        paymentId = payment.id as string;
        for (const [amount, status] of [
          [1000, "processed"],
          [2000, "pending"],
          [4000, "failed"],
        ] as const) {
          await query(
            `INSERT INTO "refund" ("id", "payment_id", "provider_refund_id", "amount_minor", "status", "updated_at")
             VALUES (uuidv7(), $1, $2, $3, $4, now())`,
            [paymentId, `rfnd_${unique()}`, amount, status],
          );
        }
      },
    );
    assert.equal(row.refunded_minor, 1000);
    assert.equal(row.pending_refund_minor, 2000);
  });

  it("can be queried for every readable name", async () => {
    await asAdmin(async (query) => {
      for (const name of READABLE) {
        await query(`SELECT * FROM "${name}" LIMIT 1`);
      }
    });
  });
});

describe("reading prompt text", () => {
  /** A prompt with one version, a body and a variant, owned by a fresh user. */
  async function createRevision(query: (sql: string, params?: unknown[]) => Promise<Row[]>) {
    const ownerId = await createUser(query);
    const [prompt] = await query(
      `INSERT INTO "prompt" ("id", "slug", "owner_id", "updated_at") VALUES (uuidv7(), $1, $2, now()) RETURNING "id"`,
      [`admin-role-${unique()}`, ownerId],
    );
    const [revision] = await query(
      `INSERT INTO "prompt_revision" ("id", "prompt_id", "version", "title", "updated_at")
       VALUES (uuidv7(), $1, 1, 'Test title', now()) RETURNING "id"`,
      [prompt.id],
    );
    await query(`INSERT INTO "prompt_revision_body" ("revision_id", "body") VALUES ($1, 'MAIN BODY TEXT')`, [
      revision.id,
    ]);
    const [variant] = await query(
      `INSERT INTO "prompt_variant" ("id", "revision_id", "model_name") VALUES (uuidv7(), $1, 'Claude') RETURNING "id"`,
      [revision.id],
    );
    await query(`INSERT INTO "prompt_variant_body" ("variant_id", "body") VALUES ($1, 'VARIANT BODY TEXT')`, [
      variant.id,
    ]);
    return { promptId: prompt.id as string, revisionId: revision.id as string };
  }

  for (const staffRole of ["admin", "reviewer"]) {
    it(`returns the text to a ${staffRole} and writes an audit entry`, async () => {
      let revisionId = "";
      let promptId = "";
      let actor = "";
      let result: { body: Row[]; audit: Row[] } | undefined;
      await asAdmin(
        async (query) => {
          const body = await query(`SELECT * FROM "prompy_admin_read_revision_body"($1, $2)`, [revisionId, actor]);
          // Back to the owner to read the audit table, which the role cannot read.
          await query("RESET ROLE");
          const audit = await query(
            `SELECT "actor_id", "action", "target_type", "target_id", "data" FROM "audit_log"
              WHERE "action" = 'revision.body_view' AND "target_id" = $1`,
            [revisionId],
          );
          result = { body, audit };
        },
        async (query) => {
          ({ promptId, revisionId } = await createRevision(query));
          actor = await createUser(query, { role: staffRole });
        },
      );
      assert.ok(result);
      assert.deepEqual(
        result.body.map((row) => [row.kind, row.body]).sort(),
        [
          ["main", "MAIN BODY TEXT"],
          ["variant", "VARIANT BODY TEXT"],
        ],
      );
      assert.equal(result.audit.length, 1);
      assert.equal(result.audit[0].actor_id, actor);
      assert.equal(result.audit[0].target_type, "prompt_revision");
      assert.equal((result.audit[0].data as { promptId: string }).promptId, promptId);
    });
  }

  for (const [label, options] of [
    ["an ordinary user", { role: "user" }],
    ["a banned admin", { role: "admin", banned: true }],
  ] as const) {
    it(`refuses ${label} and writes no audit entry`, async () => {
      let revisionId = "";
      let actor = "";
      await asAdmin(
        async (query) => {
          await assert.rejects(
            query(`SELECT * FROM "prompy_admin_read_revision_body"($1, $2)`, [revisionId, actor]),
            /prompy_admin_not_staff/,
          );
        },
        async (query) => {
          ({ revisionId } = await createRevision(query));
          actor = await createUser(query, options);
        },
      );
    });
  }

  it("refuses an unknown actor and an unknown version", async () => {
    let revisionId = "";
    let admin = "";
    const setup = async (query: (sql: string, params?: unknown[]) => Promise<Row[]>) => {
      ({ revisionId } = await createRevision(query));
      admin = await createUser(query, { role: "admin" });
    };
    // An error aborts the transaction, so each refusal gets its own.
    await asAdmin(
      (query) =>
        assert.rejects(
          query(`SELECT * FROM "prompy_admin_read_revision_body"($1, 'no-such-user')`, [revisionId]),
          /prompy_admin_not_staff/,
        ),
      setup,
    );
    await asAdmin(
      (query) =>
        assert.rejects(
          query(`SELECT * FROM "prompy_admin_read_revision_body"(gen_random_uuid(), $1)`, [admin]),
          /prompy_admin_not_found/,
        ),
      setup,
    );
  });
});

describe("granted functions", () => {
  it("run for the role and still refuse a user who is not staff", async () => {
    // Reaching the function's own check (not a permission error) proves EXECUTE is granted.
    for (const sql of [
      `SELECT "prompy_admin_review_approve"(gen_random_uuid(), 'no-such-user', NULL, now())`,
      `SELECT "prompy_moderation_archive"(gen_random_uuid(), 'no-such-user', 'reason')`,
    ]) {
      await assert.rejects(
        asAdmin((query) => query(sql)),
        (error: { code?: string; message?: string }) =>
          error.code !== "42501" && /prompy_(review|moderation)_/.test(error.message ?? ""),
        sql,
      );
    }
  });

  it("queue embedding jobs through the audited wrapper, for admins only", async () => {
    let admin = "";
    let result: { queued: unknown; retried: unknown; audit: Row[] } | undefined;
    await asAdmin(
      async (query) => {
        const [reindex] = await query(
          `SELECT "prompy_admin_search_reindex"($1, ARRAY[]::uuid[], true) AS queued`,
          [admin],
        );
        const [retry] = await query(`SELECT "prompy_admin_search_retry_failed"($1) AS retried`, [admin]);
        await query("RESET ROLE");
        const audit = await query(
          `SELECT "action", "target_type", "data" FROM "audit_log"
            WHERE "actor_id" = $1 ORDER BY "id"`,
          [admin],
        );
        result = { queued: reindex.queued, retried: retry.retried, audit };
      },
      async (query) => {
        admin = await createUser(query, { role: "admin" });
      },
    );
    assert.ok(result);
    assert.equal(result.queued, 0);
    assert.deepEqual(
      result.audit.map((row) => row.action),
      ["search.reindex", "search.retry_failed"],
    );
    assert.deepEqual(result.audit[0].data, {
      scope: "prompts",
      requested: 0,
      promptIds: [],
      force: true,
      queued: 0,
    });
  });

  for (const [label, options] of [
    ["a reviewer", { role: "reviewer" }],
    ["an ordinary user", { role: "user" }],
    ["a banned admin", { role: "admin", banned: true }],
  ] as const) {
    it(`refuses the search wrappers for ${label} and writes no audit entry`, async () => {
      let actor = "";
      const setup = async (query: (sql: string, params?: unknown[]) => Promise<Row[]>) => {
        actor = await createUser(query, options);
      };
      for (const sql of [
        `SELECT "prompy_admin_search_reindex"($1, NULL, false)`,
        `SELECT "prompy_admin_search_retry_failed"($1)`,
      ]) {
        await assert.rejects(
          asAdmin((query) => query(sql, [actor]), setup),
          /prompy_admin_not_admin/,
          sql,
        );
      }
    });
  }
});

describe("review views (issue #47)", () => {
  it("show a version, its variants, examples, copies and creator, without prompt text or email", async () => {
    let ids: { revisionId: string; otherRevisionId: string; ownerId: string } | undefined;
    const result = await asAdmin(
      async (query) => {
        const { revisionId, otherRevisionId, ownerId } = ids!;
        const detail = await query(`SELECT * FROM "admin_review_detail" WHERE "revision_id" = $1`, [revisionId]);
        const variants = await query(`SELECT * FROM "admin_review_variants" WHERE "revision_id" = $1`, [revisionId]);
        const examples = await query(`SELECT * FROM "admin_review_examples" WHERE "revision_id" = $1`, [revisionId]);
        const duplicates = await query(`SELECT * FROM "admin_review_duplicates" WHERE "revision_id" = $1`, [revisionId]);
        const creator = await query(`SELECT * FROM "admin_creator_summary" WHERE "owner_id" = $1`, [ownerId]);
        return { detail, variants, examples, duplicates, creator, otherRevisionId };
      },
      async (query) => {
        const ownerId = await createUser(query);
        await query(`INSERT INTO "profile" ("user_id", "handle", "display_name", "updated_at") VALUES ($1, $2, 'Creator', now())`, [ownerId, `rv${unique()}`.slice(0, 20)]);
        const make = async (version: number) => {
          const [prompt] = await query(
            `INSERT INTO "prompt" ("id", "slug", "owner_id", "updated_at") VALUES (uuidv7(), $1, $2, now()) RETURNING "id"`,
            [`review-view-${unique()}`, ownerId],
          );
          const [revision] = await query(
            `INSERT INTO "prompt_revision" ("id", "prompt_id", "version", "title", "content_hash", "updated_at")
             VALUES (uuidv7(), $1, $2, 'Review title', 'same-hash-for-review-test', now()) RETURNING "id"`,
            [prompt.id, version],
          );
          await query(`INSERT INTO "prompt_revision_body" ("revision_id", "body") VALUES ($1, 'SECRET REVIEW BODY')`, [revision.id]);
          return revision.id as string;
        };
        const revisionId = await make(1);
        const otherRevisionId = await make(1);
        await query(`INSERT INTO "prompt_variant" ("id", "revision_id", "model_name") VALUES (uuidv7(), $1, 'Claude')`, [revisionId]);
        await query(`INSERT INTO "example" ("id", "revision_id", "output") VALUES (uuidv7(), $1, 'Example output')`, [revisionId]);
        ids = { revisionId, otherRevisionId, ownerId };
      },
    );
    assert.equal(result.detail.length, 1);
    assert.equal(result.detail[0].title, "Review title");
    assert.equal(result.variants.length, 1);
    assert.equal(result.examples[0].output, "Example output");
    assert.equal(result.duplicates.length, 1, "the other prompt with the same text hash is listed");
    assert.equal(result.creator[0].all_prompts, 2);
    assert.equal(result.creator[0].rejections, 0);
    for (const row of [result.detail[0], result.variants[0], result.examples[0], result.duplicates[0], result.creator[0]]) {
      assert.ok(!JSON.stringify(row).includes("SECRET REVIEW BODY"), "no prompt text");
      assert.ok(!Object.keys(row).some((key) => /email|password|token|body/i.test(key)), `unexpected column in ${Object.keys(row)}`);
    }
  });
});
