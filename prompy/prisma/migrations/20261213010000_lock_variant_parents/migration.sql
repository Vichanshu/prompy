-- A variant belongs to one revision for life, and a variant body to one variant.
-- Moving them would let an approved revision lose a version (or its text), and
-- would leave examples pointing at a variant from another revision. Inserts and
-- edits under an editing revision are unaffected.

CREATE FUNCTION "prompy_parent_immutable"() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE column_name text := TG_ARGV[0];
BEGIN
    IF to_jsonb(NEW) -> column_name IS DISTINCT FROM to_jsonb(OLD) -> column_name THEN
        RAISE EXCEPTION '%.% cannot be changed', TG_TABLE_NAME, column_name USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
END $$;

CREATE TRIGGER "prompt_variant_revision_immutable" BEFORE UPDATE OF "revision_id" ON "prompt_variant"
    FOR EACH ROW EXECUTE FUNCTION "prompy_parent_immutable"('revision_id');

CREATE TRIGGER "prompt_variant_body_variant_immutable" BEFORE UPDATE OF "variant_id" ON "prompt_variant_body"
    FOR EACH ROW EXECUTE FUNCTION "prompy_parent_immutable"('variant_id');
