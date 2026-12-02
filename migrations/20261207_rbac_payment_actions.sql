INSERT INTO permissions(code,module,action,description) VALUES
 ('payments.issue_certificate','payments','issue_certificate','Emitir certificado desde pago'),
 ('payments.issue_diagnosis','payments','issue_diagnosis','Emitir diagnóstico desde pago') ON CONFLICT DO NOTHING;
-- Only untouched historical payment managers receive the equivalent existing access.
INSERT INTO role_permissions(role_id,permission_code)
SELECT r.id,p.code FROM roles r CROSS JOIN permissions p
WHERE r.code IN ('legacy:administrador','legacy:subadministrador','legacy:admin','legacy:administrator','legacy:validador','legacy:secretaria')
AND p.code IN ('payments.issue_certificate','payments.issue_diagnosis')
AND EXISTS (SELECT 1 FROM role_permissions rp WHERE rp.role_id=r.id AND rp.permission_code='payments.update')
AND NOT EXISTS (SELECT 1 FROM permission_audit_logs a WHERE a.action='role_update' AND a.details->>'id'=r.id::text)
ON CONFLICT DO NOTHING;
