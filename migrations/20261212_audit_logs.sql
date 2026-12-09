CREATE TABLE IF NOT EXISTS audit_logs (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  module text NOT NULL,
  entity_id uuid NOT NULL,
  action text NOT NULL,
  actor_id uuid NOT NULL,
  actor_name text,
  details jsonb NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Entity and actor identifiers remain available after the associated records are deleted.
CREATE INDEX IF NOT EXISTS audit_logs_entity_idx ON audit_logs (module, entity_id, id DESC);
CREATE INDEX IF NOT EXISTS audit_logs_module_idx ON audit_logs (module, id DESC);
CREATE INDEX IF NOT EXISTS audit_logs_entity_id_idx ON audit_logs (entity_id, id DESC);

INSERT INTO permissions (code, module, action, description)
VALUES ('audit.read', 'audit', 'read', 'Consultar auditoría de operaciones')
ON CONFLICT (code) DO NOTHING;
