-- Audit targets include UUIDs and bigint role identifiers.
ALTER TABLE audit_logs ALTER COLUMN entity_id TYPE text USING entity_id::text;
