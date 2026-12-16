-- Cron and background job run log (issue #51). One table the app writes through two
-- functions, and two read-only views for the admin website. Nothing here stores a
-- token, a provider response or prompt text: errors are short reasons and counts are
-- numbers in a small JSON object.

CREATE TABLE "cron_run" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "job_name" TEXT NOT NULL,
    "trigger" TEXT NOT NULL,
    "started_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finished_at" TIMESTAMPTZ(3),
    "status" TEXT NOT NULL DEFAULT 'running',
    "counts" JSONB NOT NULL DEFAULT '{}',
    "error" TEXT,
    CONSTRAINT "cron_run_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "cron_run_job_name_format" CHECK ("job_name" ~ '^[a-z][a-z0-9-]{0,39}$'),
    CONSTRAINT "cron_run_trigger_values" CHECK ("trigger" IN ('vercel-cron', 'admin', 'script')),
    CONSTRAINT "cron_run_status_values" CHECK ("status" IN ('running', 'ok', 'partial', 'failed')),
    CONSTRAINT "cron_run_error_length" CHECK ("error" IS NULL OR char_length("error") <= 200),
    CONSTRAINT "cron_run_counts_shape" CHECK (jsonb_typeof("counts") = 'object' AND pg_column_size("counts") <= 2000),
    CONSTRAINT "cron_run_finish_order" CHECK ("finished_at" IS NULL OR "finished_at" >= "started_at"),
    CONSTRAINT "cron_run_finished_matches_status" CHECK (("status" = 'running') = ("finished_at" IS NULL))
);
CREATE INDEX "cron_run_job_started_idx" ON "cron_run" ("job_name", "started_at" DESC);
CREATE INDEX "cron_run_started_idx" ON "cron_run" ("started_at" DESC);

-- Starts a run and returns its id. Rows left "running" are shown as "did not finish".
CREATE FUNCTION "prompy_cron_run_start"(p_job TEXT, p_trigger TEXT) RETURNS UUID
LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS $$
    INSERT INTO "cron_run" ("job_name", "trigger") VALUES (p_job, p_trigger) RETURNING "id"
$$;

-- Finishes a run once. Counts keep only whole numbers and flags the app names; the error
-- is cut to 200 characters. Finishing a run that is already finished changes nothing.
CREATE FUNCTION "prompy_cron_run_finish"(p_id UUID, p_status TEXT, p_counts JSONB, p_error TEXT) RETURNS VOID
LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS $$
    UPDATE "cron_run"
       SET "status" = p_status,
           "finished_at" = greatest(CURRENT_TIMESTAMP, "started_at"),
           "counts" = CASE WHEN jsonb_typeof(p_counts) = 'object' THEN p_counts ELSE '{}'::jsonb END,
           "error" = left(p_error, 200)
     WHERE "id" = p_id AND "status" = 'running'
$$;

-- Deletes runs older than the given number of days (the daily job calls it with 180).
CREATE FUNCTION "prompy_cron_run_prune"(p_days integer) RETURNS integer
LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS $$
    WITH gone AS (DELETE FROM "cron_run" WHERE "started_at" < CURRENT_TIMESTAMP - make_interval(days => greatest(p_days, 30)) RETURNING 1)
    SELECT count(*)::integer FROM gone
$$;

REVOKE EXECUTE ON FUNCTION "prompy_cron_run_start"(text, text) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION "prompy_cron_run_finish"(uuid, text, jsonb, text) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION "prompy_cron_run_prune"(integer) FROM PUBLIC;

-- Admin view: every run with a display state. A run still "running" after 3 minutes
-- (the route stops at 60 seconds) did not finish.
CREATE VIEW "admin_cron_runs" WITH (security_barrier = true) AS
SELECT
    r."id" AS "run_id",
    r."job_name",
    r."trigger",
    r."started_at",
    r."finished_at",
    CASE WHEN r."status" = 'running' AND r."started_at" < CURRENT_TIMESTAMP - interval '3 minutes' THEN 'did_not_finish' ELSE r."status" END AS "display_status",
    (extract(epoch FROM (coalesce(r."finished_at", r."started_at") - r."started_at")) * 1000)::integer AS "duration_ms",
    r."counts",
    r."error"
FROM "cron_run" r;

-- Admin view: the background queue by kind and state, so new job kinds appear without
-- new screens. No payloads and no per-job errors; only counts and times.
CREATE VIEW "admin_job_overview" WITH (security_barrier = true) AS
SELECT
    o."kind",
    o."status"::text AS "status",
    count(*)::integer AS "jobs",
    min(o."created_at") AS "oldest_created_at",
    min(o."run_after") FILTER (WHERE o."status" = 'pending') AS "next_run_after",
    max(o."attempts")::integer AS "max_attempts"
FROM "job_outbox" o
GROUP BY o."kind", o."status";

GRANT SELECT ON "admin_cron_runs", "admin_job_overview" TO "prompy_admin_site";
