-- First-party analytics tables (issue #99). What each event means and how long
-- it is kept: docs/analytics.md. Nothing writes here until ANALYTICS_ENABLED is on.

CREATE TABLE "analytics_event" (
    "id" uuid NOT NULL,
    "name" text NOT NULL,
    "version" smallint NOT NULL,
    "at" timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "day" date NOT NULL,
    "visitor_key" text NOT NULL,
    "member_key" text,
    "route" text,
    "prompt_id" uuid,
    "hub_id" uuid,
    "search_id" uuid,
    "is_own" boolean NOT NULL DEFAULT false,
    "referrer_host" text,
    "utm_source" text,
    "utm_medium" text,
    "utm_campaign" text,
    "device" text,
    "browser" text,
    "os" text,
    "country" text,
    "props" jsonb NOT NULL DEFAULT '{}',
    CONSTRAINT "analytics_event_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "analytics_event_prompt_id_fkey" FOREIGN KEY ("prompt_id") REFERENCES "prompt" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "analytics_event_hub_id_fkey" FOREIGN KEY ("hub_id") REFERENCES "hub" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "analytics_event_name" CHECK ("name" IN (
        'page_view', 'search_performed', 'prompt_copied', 'star_changed', 'sign_in', 'library_action',
        'prompt_submitted', 'web_vital', 'client_error', 'server_error')),
    CONSTRAINT "analytics_event_version" CHECK ("version" BETWEEN 1 AND 100),
    CONSTRAINT "analytics_event_day" CHECK ("day" = ("at" AT TIME ZONE 'UTC')::date),
    -- Keys are 32 hex characters, so an account id or an address never fits in their place.
    CONSTRAINT "analytics_event_keys" CHECK ("visitor_key" ~ '^[0-9a-f]{32}$' AND "member_key" ~ '^[0-9a-f]{32}$'),
    CONSTRAINT "analytics_event_route" CHECK (length("route") <= 60 AND "route" !~ '[?#@]'),
    CONSTRAINT "analytics_event_referrer" CHECK (length("referrer_host") <= 100 AND "referrer_host" ~ '^[a-z0-9.-]+$'),
    CONSTRAINT "analytics_event_utm" CHECK (
        length("utm_source") <= 50 AND length("utm_medium") <= 50 AND length("utm_campaign") <= 50
        AND concat("utm_source", "utm_medium", "utm_campaign") !~ '[@/?=&%]'),
    CONSTRAINT "analytics_event_client" CHECK (
        "device" IN ('mobile', 'tablet', 'desktop') AND length("browser") <= 20 AND length("os") <= 20
        AND "country" ~ '^[A-Z]{2}$'),
    CONSTRAINT "analytics_event_props" CHECK (jsonb_typeof("props") = 'object' AND octet_length("props"::text) <= 500)
);
CREATE INDEX "analytics_event_day_name_idx" ON "analytics_event" ("day", "name");
CREATE INDEX "analytics_event_prompt_id_idx" ON "analytics_event" ("prompt_id");
CREATE INDEX "analytics_event_hub_id_idx" ON "analytics_event" ("hub_id");

CREATE TABLE "analytics_member_day" (
    "user_id" text NOT NULL,
    "day" date NOT NULL,
    CONSTRAINT "analytics_member_day_pkey" PRIMARY KEY ("user_id", "day"),
    CONSTRAINT "analytics_member_day_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "analytics_member_day_day_idx" ON "analytics_member_day" ("day");

CREATE TABLE "analytics_signup_source" (
    "user_id" text NOT NULL,
    "created_at" timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "route" text,
    "referrer_host" text,
    "utm_source" text,
    "utm_medium" text,
    "utm_campaign" text,
    CONSTRAINT "analytics_signup_source_pkey" PRIMARY KEY ("user_id"),
    CONSTRAINT "analytics_signup_source_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "analytics_signup_source_lengths" CHECK (
        length("route") <= 60 AND length("referrer_host") <= 100
        AND length("utm_source") <= 50 AND length("utm_medium") <= 50 AND length("utm_campaign") <= 50)
);

CREATE TABLE "analytics_daily" (
    "day" date NOT NULL,
    "metric" text NOT NULL,
    "dimension" text NOT NULL DEFAULT '',
    "label" text NOT NULL DEFAULT '',
    "total" bigint NOT NULL,
    CONSTRAINT "analytics_daily_pkey" PRIMARY KEY ("day", "metric", "dimension", "label"),
    CONSTRAINT "analytics_daily_shape" CHECK (
        "metric" ~ '^[a-z0-9_]{1,60}$' AND "dimension" ~ '^[a-z0-9_]{0,40}$' AND length("label") <= 200 AND "total" >= 0)
);

CREATE TABLE "analytics_salt" (
    "day" date NOT NULL,
    "salt" text NOT NULL,
    CONSTRAINT "analytics_salt_pkey" PRIMARY KEY ("day"),
    CONSTRAINT "analytics_salt_length" CHECK (length("salt") = 64)
);

CREATE TABLE "analytics_status" (
    "day" date NOT NULL,
    "kind" text NOT NULL,
    "at" timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "analytics_status_pkey" PRIMARY KEY ("day", "kind"),
    CONSTRAINT "analytics_status_kind" CHECK ("kind" IN ('started', 'stopped', 'incomplete'))
);

-- The admin website reads totals and collection status only. It gets nothing on
-- the raw events, member days, sign-up sources or salts.
CREATE VIEW "admin_analytics_daily" WITH (security_barrier = true) AS
SELECT d."day", d."metric", d."dimension", d."label", d."total" FROM "analytics_daily" d;

CREATE VIEW "admin_analytics_status" WITH (security_barrier = true) AS
SELECT s."day", s."kind", s."at" FROM "analytics_status" s;

GRANT SELECT ON "admin_analytics_daily", "admin_analytics_status" TO "prompy_admin_site";
