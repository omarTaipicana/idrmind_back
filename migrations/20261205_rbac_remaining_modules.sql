INSERT INTO permissions(code,module,action,description) VALUES
 ('reports.read','reports','read','Consultar reportes'),
 ('reports.manage','reports','manage','Gestionar reportes') ON CONFLICT DO NOTHING;
INSERT INTO role_permissions(role_id,permission_code)
SELECT r.id,p.code FROM roles r CROSS JOIN permissions p
WHERE (r.code IN ('legacy:administrador','legacy:subadministrador','legacy:admin','legacy:administrator','legacy:validador','legacy:secretaria') AND p.code IN ('users.read','reports.read','psychometric.read','psychometric.manage')
 OR r.code IN ('legacy:administrador','legacy:subadministrador','legacy:admin','legacy:administrator') AND p.code IN ('users.delete','reports.manage','settings.manage')
 OR r.code IN ('legacy:administrador','legacy:admin','legacy:administrator') AND p.code IN ('affiliates.read','affiliates.manage'))
AND NOT EXISTS (SELECT 1 FROM permission_audit_logs a WHERE a.action='role_update' AND a.details->>'id'=r.id::text)
ON CONFLICT DO NOTHING;
