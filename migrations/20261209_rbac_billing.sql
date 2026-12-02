INSERT INTO permissions (code, module, action, description)
VALUES
 ('billing.read', 'billing', 'read', 'Consultar documentos y catálogos de facturación'),
 ('billing.manage', 'billing', 'manage', 'Emitir y sincronizar facturas y gestionar clientes de facturación')
ON CONFLICT (code) DO NOTHING;

-- Conserva el acceso de los perfiles administrativos que ya usaban estas rutas.
INSERT INTO role_permissions (role_id, permission_code)
SELECT r.id, p.code
FROM roles r
CROSS JOIN permissions p
WHERE r.code IN ('legacy:administrador', 'legacy:subadministrador', 'legacy:admin', 'legacy:administrator')
AND p.code IN ('billing.read', 'billing.manage')
ON CONFLICT DO NOTHING;
