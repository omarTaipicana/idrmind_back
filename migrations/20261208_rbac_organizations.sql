INSERT INTO permissions (code, module, action, description)
VALUES
 ('organizations.read', 'organizations', 'read', 'Consultar empresas y secciones'),
 ('organizations.manage', 'organizations', 'manage', 'Crear, editar y eliminar empresas y secciones')
ON CONFLICT (code) DO NOTHING;

-- Traslada el acceso histórico únicamente a los perfiles de personal conocidos.
INSERT INTO role_permissions (role_id, permission_code)
SELECT r.id, p.code
FROM roles r
CROSS JOIN permissions p
WHERE r.code IN (
 'legacy:administrador', 'legacy:subadministrador', 'legacy:validador',
 'legacy:secretaria', 'legacy:admin', 'legacy:administrator'
)
AND p.code IN ('organizations.read', 'organizations.manage')
ON CONFLICT DO NOTHING;
