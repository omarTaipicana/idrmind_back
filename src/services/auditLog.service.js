'use strict';

async function recordAudit({ module, entityId, action, actorId, details = {} }, transaction) {
  if (!actorId || !transaction) throw new Error('La auditoría requiere actor y transacción.');
  await require('../utils/connection').query(`
    INSERT INTO audit_logs (module, entity_id, action, actor_id, actor_name, details)
    VALUES (:module, :entityId, :action, :actorId,
      (SELECT NULLIF(trim(concat_ws(' ', "firstName", "lastName")), '') FROM users WHERE id=:actorId),
      CAST(:details AS jsonb))`, {
    replacements: { module, entityId, action, actorId, details: JSON.stringify(details) },
    transaction,
  });
}

module.exports = { recordAudit };
