'use strict';
// Foundation only: existing routes retain V02 authorization until cutover.
function resolvePermission(rows) {
  if (rows.some(r => r.allowed === false)) return false;
  return rows.some(r => r.allowed === true);
}
function createPermissionEngine(sequelize) {
  async function hasPermission(userId, code, defaultAllowed = false) {
    if (!userId || typeof code !== 'string' || !code) return false;
    const [rows] = await sequelize.query(`SELECT allowed FROM user_permissions WHERE user_id = :userId AND permission_code = :code
      UNION ALL SELECT true AS allowed FROM user_roles ur JOIN roles r ON r.id=ur.role_id AND r.active JOIN role_permissions rp ON rp.role_id=r.id WHERE ur.user_id=:userId AND rp.permission_code=:code`, {replacements:{userId,code}});
    return resolvePermission(defaultAllowed ? [...rows, {allowed:true}] : rows);
  }
  function requirePermission(code) {
    return async (req,res,next) => {
      if (!req.user?.id) return res.sendStatus(401);
      try { if (!await hasPermission(req.user.id,code)) return res.sendStatus(403); return next(); }
      catch (err) { return next(err); }
    };
  }
  return {hasPermission,requirePermission};
}
module.exports={resolvePermission,createPermissionEngine};
