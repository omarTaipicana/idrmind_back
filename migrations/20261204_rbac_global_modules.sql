-- Preserve legacy access for untouched global staff profiles only.
-- Existing explicit individual overrides and edited roles are not changed.
INSERT INTO role_permissions(role_id,permission_code)
SELECT r.id,p.code FROM roles r CROSS JOIN permissions p
WHERE (r.code IN ('legacy:administrador','legacy:subadministrador','legacy:admin','legacy:administrator') AND p.code IN ('courses.create','courses.delete','courses.update','enrollments.delete','certificates.create','certificates.delete','certificates.update','enrollments.read','enrollments.update','certificates.read','payments.delete','payments.update')
 OR r.code IN ('legacy:validador','legacy:secretaria') AND p.code IN ('enrollments.read','enrollments.update','certificates.read','payments.delete','payments.update'))
AND NOT EXISTS (SELECT 1 FROM permission_audit_logs a WHERE a.action='role_update' AND a.details->>'id'=r.id::text)
ON CONFLICT DO NOTHING;
