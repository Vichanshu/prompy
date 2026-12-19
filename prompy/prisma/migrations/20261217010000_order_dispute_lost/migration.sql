-- Issue #15 review: a lost dispute (chargeback) can reach us before the
-- payment it belongs to is recorded. The decision is kept on the order, so a
-- capture recorded later never creates active access for that order.
ALTER TABLE "purchase_order" ADD COLUMN "dispute_lost_at" TIMESTAMPTZ(3);
