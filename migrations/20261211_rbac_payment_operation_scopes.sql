INSERT INTO permissions (code, module, action, description)
VALUES
 ('payments.validate', 'payments', 'validate', 'Validar o retirar la validación de un pago'),
 ('payments.archive', 'payments', 'archive', 'Archivar y restaurar pagos'),
 ('payments.refund', 'payments', 'refund', 'Gestionar devoluciones y sus comprobantes')
ON CONFLICT (code) DO NOTHING;

-- Preserve existing effective access where it was assigned through equivalent grants.
INSERT INTO role_permissions (role_id, permission_code)
SELECT role_id, 'payments.validate' FROM role_permissions WHERE permission_code='payments.update'
UNION ALL
SELECT editor.role_id, 'payments.archive' FROM role_permissions editor
JOIN role_permissions deleter ON deleter.role_id=editor.role_id AND deleter.permission_code='payments.delete'
WHERE editor.permission_code='payments.update'
UNION ALL
SELECT role_id, 'payments.refund' FROM role_permissions WHERE permission_code='affiliates.manage'
ON CONFLICT DO NOTHING;

INSERT INTO user_permissions (user_id, permission_code, allowed)
SELECT user_id, 'payments.validate', allowed FROM user_permissions WHERE permission_code='payments.update'
UNION ALL
SELECT user_id, 'payments.archive', bool_and(allowed)
FROM user_permissions
WHERE permission_code IN ('payments.update','payments.delete')
GROUP BY user_id
HAVING NOT bool_and(allowed) OR count(*)=2
UNION ALL
SELECT user_id, 'payments.refund', allowed FROM user_permissions WHERE permission_code='affiliates.manage'
ON CONFLICT DO NOTHING;
