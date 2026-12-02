-- Pilot: preserve the existing global payment read access for known staff profiles.
-- Do not overwrite explicitly configured legacy roles or individual restrictions.
INSERT INTO role_permissions(role_id,permission_code)
SELECT r.id,'payments.read' FROM roles r
WHERE r.code IN ('legacy:administrador','legacy:subadministrador','legacy:validador','legacy:secretaria','legacy:admin','legacy:administrator')
AND NOT EXISTS (SELECT 1 FROM permission_audit_logs a WHERE a.action='role_update' AND a.details->>'id'=r.id::text)
ON CONFLICT DO NOTHING;
