-- Trending page (issue #127). The chart is rebuilt once a night by /api/internal/trending and read by
-- /trending. Only that job writes it; the page joins every row back to `prompt` and applies the public
-- listing rule again, so a takedown disappears at once, before the next build.

CREATE TABLE "trending_rank" (
    "period" text NOT NULL,
    "prompt_id" uuid NOT NULL,
    "rank" integer NOT NULL,
    "prev_rank" integer,
    "score" integer NOT NULL,
    "stars" integer NOT NULL,
    "copiers" integer NOT NULL,
    "viewers" integer NOT NULL,
    "spark" integer[] NOT NULL,
    "computed_at" timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "computed_on" date NOT NULL,
    CONSTRAINT "trending_rank_pkey" PRIMARY KEY ("period", "prompt_id"),
    CONSTRAINT "trending_rank_prompt_id_fkey" FOREIGN KEY ("prompt_id") REFERENCES "prompt" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "trending_rank_period" CHECK ("period" IN ('week', 'month')),
    CONSTRAINT "trending_rank_rank" CHECK ("rank" BETWEEN 1 AND 1000),
    CONSTRAINT "trending_rank_prev_rank" CHECK ("prev_rank" IS NULL OR "prev_rank" BETWEEN 1 AND 1000),
    CONSTRAINT "trending_rank_counts" CHECK ("score" >= 0 AND "stars" >= 0 AND "copiers" >= 0 AND "viewers" >= 0),
    -- Fourteen days of star counts, none negative.
    CONSTRAINT "trending_rank_spark" CHECK (cardinality("spark") = 14 AND array_position("spark", NULL) IS NULL AND 0 <= ALL ("spark"))
);

-- One prompt per rank in a period, which also makes "page 2" a plain offset.
CREATE UNIQUE INDEX "trending_rank_period_rank_key" ON "trending_rank" ("period", "rank");

-- Trending and Hot read the stars of the last days, newest first.
CREATE INDEX "star_created_at_idx" ON "star" ("created_at" DESC);
