const { effectiveCodes } = require('../security/sessionAccess');
const { isSuperAdmin } = require('../utils/sessionSecurity');
const db = require('../utils/connection');

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const pageSize = 15;
const sections = [
  ['enrollments', 'enrollments.read', 'i', `
    SELECT i.id, COALESCE(c.nombre, i.curso) AS course, i."createdAt", i.aceptacion,
      a.approved_at AS "approvedAt",a.course_rule_id AS "courseRuleVersion",a.activity_rule_id AS "activityRuleVersion"
    FROM inscripcions i LEFT JOIN courses c ON c.id=i."courseId"
    LEFT JOIN certificate_approvals a ON a.enrollment_id=i.id AND a.user_id=i."userId" AND a.course_id=i."courseId"`],
  ['payments', 'payments.read', 'p', `
    SELECT p.id, COALESCE(c.nombre, p.curso, i.curso) AS course, p."createdAt",
      p."valorDepositado", p.verificado, p.confirmacion
    FROM pagos p JOIN inscripcions i ON i.id=p."inscripcionId"
    LEFT JOIN courses c ON c.id=i."courseId"`],
  ['certificates', 'certificates.read', 'c', `
    SELECT c.id, COALESCE(course.nombre, c.curso, i.curso) AS course, c."createdAt",
      c.tipo, c.entregado, c.url
    FROM certificados c JOIN inscripcions i ON i.id=c."inscripcionId"
    LEFT JOIN courses course ON course.id=i."courseId"`],
  ['diagnostics', 'psychometric.read', 'e', `
    SELECT e.id, t.nombre AS name, e."createdAt", e."fechaFinalizacion", e.estado,
      e."resultadoLiberado", e.resultado IS NOT NULL AS "hasResult"
    FROM psychometric_evaluations e JOIN inscripcions i ON i.id=e."inscripcionId"
    LEFT JOIN psychometric_tests t ON t.id=e."testId"`],
];

function certificateLink(value) {
  if (!value) return null;
  try {
    const base = process.env.PUBLIC_API_URL || process.env.API_URL || 'http://localhost:8081';
    const url = /^https?:\/\//i.test(value)
      ? new URL(value)
      : new URL(base.replace(/\/+$/, '') + '/' + value.replace(/^\/+/, ''));
    return ['https:', 'http:'].includes(url.protocol) ? url.href : null;
  } catch {
    return null;
  }
}

async function getParticipantRecord(req, res) {
  const { id } = req.params;
  res.set('Cache-Control', 'private, no-store');
  if (!uuid.test(id)) return res.status(400).json({message: 'Identificador de usuario inválido.'});

  const codes = await effectiveCodes(db, req.user);
  const principal = isSuperAdmin(req.user);
  const has = code => principal || codes.includes(code);
  const allowed = sections.filter(([, code]) => has(code));
  if (!has('users.read') || allowed.length === 0) {
    return res.status(403).json({message: 'No tienes permiso para consultar este expediente.'});
  }

  const [[participant]] = await db.query(
    'SELECT id, "firstName", "lastName", email FROM users WHERE id=:id',
    {replacements: {id}},
  );
  if (!participant) return res.status(404).json({message: 'Usuario no encontrado.'});

  const results = await Promise.all(allowed.map(async ([name, , alias, sql]) => {
    const page = Math.max(1, Math.min(100000, parseInt(req.query[name], 10) || 1));
    const [rows] = await db.query(`${sql} WHERE i."userId"=:id
      ORDER BY ${alias}."createdAt" DESC, ${alias}.id DESC LIMIT :limit OFFSET :offset`,
    {replacements: {id, limit: pageSize + 1, offset: (page - 1) * pageSize}});
    const items = rows.slice(0, pageSize);
    if (name === 'certificates') {
      for (const item of items) item.url = certificateLink(item.url);
    }
    return [name, {items, page, hasMore: rows.length > pageSize}];
  }));
  return res.json({participant, sections: Object.fromEntries(results), canReadAudit: has('audit.read')});
}

module.exports = { getParticipantRecord };
