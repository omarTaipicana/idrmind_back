INSERT INTO permissions (code, module, action, description)
VALUES
 ('coupons.read', 'coupons', 'read', 'Consultar cupones y canjes'),
 ('coupons.manage', 'coupons', 'manage', 'Crear, editar, activar y suspender cupones'),
 ('coupons.issue_certificate', 'coupons', 'issue_certificate', 'Emitir certificados cubiertos por cupones')
ON CONFLICT (code) DO NOTHING;

INSERT INTO role_permissions (role_id, permission_code)
SELECT r.id, p.code
FROM roles r CROSS JOIN permissions p
WHERE r.code IN ('legacy:administrador','legacy:subadministrador','legacy:validador','legacy:secretaria','legacy:admin','legacy:administrator')
AND p.code IN ('coupons.read','coupons.issue_certificate')
ON CONFLICT DO NOTHING;
