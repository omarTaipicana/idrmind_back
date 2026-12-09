const router = require('express').Router();
const db = require('../utils/connection');
const verify = require('../utils/verifyJWT');
const catchError = require('../utils/catchError');
const { paymentAccess } = require('../security/paymentAccess');
const roleId = /^[1-9][0-9]{0,17}$/;
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

router.get('/admin/audit-logs', verify, paymentAccess('audit.read'), catchError(async (req, res) => {
  const { module, entityId, before } = req.query;
  if ((module !== undefined && (typeof module !== 'string' || !/^[a-z_]{1,40}$/.test(module))) ||
      (entityId !== undefined && (typeof entityId !== 'string' || (!uuid.test(entityId) && !roleId.test(entityId)))) ||
      (before !== undefined && (typeof before !== 'string' || !/^[1-9][0-9]{0,17}$/.test(before)))) {
    return res.status(400).json({ message: 'Filtros de auditoría no válidos.' });
  }
  const where = [];
  const replacements = {};
  if (module) { where.push('module=:module'); replacements.module = module; }
  if (entityId) { where.push('entity_id=:entityId'); replacements.entityId = entityId; }
  if (before) { where.push('id<:before'); replacements.before = before; }
  const filter = where.length ? 'WHERE ' + where.join(' AND ') : '';
  const [rows] = await db.query(`
    SELECT id::text AS id, module, entity_id, action, actor_id, actor_name, details, created_at
    FROM audit_logs ${filter}
    ORDER BY audit_logs.id DESC LIMIT 26`, { replacements });
  const entries = rows.slice(0,25);
  const assignments = entries.filter(event => event.action === 'user_assignment');
  const roleIds = [...new Set(assignments.flatMap(({details}) => [
    ...(details.rolesAdded || []), ...(details.rolesRemoved || []),
  ]).filter(id => roleId.test(id)))];
  const userIds = [...new Set(assignments.filter(event => !event.details.targetName && uuid.test(event.entity_id)).map(event => event.entity_id))];
  const [roles] = roleIds.length ? await db.query(`
    SELECT r.id::text AS id,r.name,r.active,ARRAY(
      SELECT permission_code FROM role_permissions WHERE role_id=r.id ORDER BY permission_code
    ) AS permissions FROM roles r WHERE r.id IN (:roleIds)`,{replacements:{roleIds}}) : [[]];
  const [users] = userIds.length ? await db.query(`
    SELECT id,NULLIF(trim(concat_ws(' ', "firstName", "lastName")), '') AS name
    FROM users WHERE id IN (:userIds)`,{replacements:{userIds}}) : [[]];
  const rolesById = new Map(roles.map(role=>[role.id,role]));
  const usersById = new Map(users.map(user=>[user.id,user.name]));
  for (const event of assignments) {
    const details = event.details;
    const snapshots = new Map((details.rolesAtEvent || []).map(role=>[role.id,role]));
    event.context = {
      targetName: details.targetName || usersById.get(event.entity_id) || null,
      roles: [...(details.rolesAdded || []),...(details.rolesRemoved || [])].map(id => {
        if (snapshots.has(id)) return {...snapshots.get(id),historical:true};
        const current = rolesById.get(id);
        return current ? {...current,historical:false} : {id};
      }),
    };
  }
  const codes = [...new Set(entries.flatMap(event=>[
    ...(event.details.granted || []),...(event.details.revoked || []),
    ...(event.details.exceptions || []).map(item=>item.code),
    ...(event.context?.roles || []).flatMap(role=>role.permissions || []),
  ]))];
  const [permissions] = codes.length ? await db.query(
    'SELECT code,module,action,description FROM permissions WHERE code IN (:codes)',{replacements:{codes}}
  ) : [[]];
  return res.set('Cache-Control', 'private, no-store').json({
    entries, permissions, next: rows.length > 25 ? entries.at(-1).id : null,
  });
}));

module.exports = router;
