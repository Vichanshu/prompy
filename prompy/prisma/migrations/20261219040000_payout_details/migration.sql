-- Payout details (issue #89): where staff send a creator's earnings by hand.
-- The full values are encrypted by the app before they arrive here; the
-- database only ever holds the sealed text and a masked summary. The admin
-- role gets no grant here; issue #93 adds its reads.

CREATE TABLE "payout_detail" (
  "user_id"    text           NOT NULL,
  "method"     text           NOT NULL,
  "sealed"     text           NOT NULL,
  "masked"     text           NOT NULL,
  "created_at" timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "changed_at" timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "payout_detail_pkey" PRIMARY KEY ("user_id"),
  CONSTRAINT "payout_detail_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "payout_detail_method" CHECK ("method" IN ('bank', 'upi')),
  CONSTRAINT "payout_detail_sealed" CHECK ("sealed" LIKE 'v1.%')
);
