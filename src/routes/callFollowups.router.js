const router = require("express").Router();
const db = require("../utils/connection");
const verifyJWT = require("../utils/verifyJWT");
const wrap = require("../utils/catchError");
const { paymentAccess, hasEffectivePermission } = require("../security/paymentAccess");
const calls = require("../services/callFollowups.service");

const read = paymentAccess("enrollments.read");
const write = paymentAccess("enrollments.update");
const bad = (res, message) => res.status(400).json({ message });

router.get("/call-followups/report", verifyJWT, read, wrap(async (req, res) => {
  const { from = null, to = null, course = null, advisor = null, outcome = null } = req.query;
  if ((from !== null && !calls.validDay(from)) || (to !== null && !calls.validDay(to)) ||
      (from && to && from > to) || (advisor !== null && !calls.validId(advisor)) ||
      (outcome !== null && !calls.validOutcome(outcome)) ||
      (course !== null && (typeof course !== "string" || course.length > 120))) {
    return bad(res, "Revisa los filtros del informe.");
  }
  const [[rows], [catalog], showAmounts] = await Promise.all([
    db.query(calls.reportSql, { replacements: { from, to, course, advisor, outcome } }),
    db.query(`
      SELECT DISTINCT ON (actor_id) actor_id AS id, actor_name AS name
      FROM enrollment_calls WHERE actor_id IS NOT NULL ORDER BY actor_id, created_at DESC, id DESC
    `),
    hasEffectivePermission(req.user, "payments.read"),
  ]);
  res.set("Cache-Control", "no-store");
  return res.json({ ...calls.summarize(rows, showAmounts), advisorOptions: catalog });
}));

router.get("/call-followups/enrollments/:id", verifyJWT, read, wrap(async (req, res) => {
  const { id } = req.params;
  if (!calls.validId(id)) return bad(res, "Inscripción inválida.");
  const [[[row]], showAmounts] = await Promise.all([
    db.query(calls.historySql, { replacements: { id } }),
    hasEffectivePermission(req.user, "payments.read"),
  ]);
  if (!row) return res.status(404).json({ message: "Inscripción no encontrada." });
  res.set("Cache-Control", "no-store");
  return res.json({ ...row, paidAmount: showAmounts ? row.paidAmount : null, convertedAmount: showAmounts ? row.convertedAmount : null });
}));

router.post("/call-followups/enrollments/:id", verifyJWT, read, write, wrap(async (req, res) => {
  const { id } = req.params;
  const { outcome, notes, nextContact = null, callId } = req.body;
  if (!calls.validId(id) || !calls.validId(callId) || !calls.validOutcome(outcome) ||
      typeof notes !== "string" || !notes.trim() || notes.trim().length > 2000 ||
      (nextContact !== null && (typeof nextContact !== "string" ||
        !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(nextContact) ||
        !Number.isFinite(Date.parse(nextContact)) || new Date(nextContact).toISOString() !== nextContact))) {
    return bad(res, "Verifica el resultado, la nota y la fecha de próximo contacto.");
  }
  const actor = req.user.id;
  const name = [req.user.firstName, req.user.lastName].filter(Boolean).join(" ") || "Asesor";
  const state = await db.transaction(async transaction => {
    const [[enrollment]] = await db.query("SELECT id FROM inscripcions WHERE id = :id FOR KEY SHARE", {
      replacements: { id }, transaction,
    });
    if (!enrollment) return "missing";
    const [[inserted]] = await db.query(`
      INSERT INTO enrollment_calls (id, enrollment_id, actor_id, actor_name, outcome, notes, next_contact_at)
      VALUES (:callId, :id, :actor, :name, :outcome, :notes, :nextContact)
      ON CONFLICT (id) DO NOTHING RETURNING id
    `, { replacements: { callId, id, actor, name, outcome, notes: notes.trim(), nextContact }, transaction });
    if (inserted) return "created";
    const [[same]] = await db.query(`
      SELECT id FROM enrollment_calls
      WHERE id = :callId AND enrollment_id = :id AND actor_id = :actor
        AND outcome = :outcome AND notes = :notes AND next_contact_at IS NOT DISTINCT FROM CAST(:nextContact AS timestamptz)
    `, { replacements: { callId, id, actor, outcome, notes: notes.trim(), nextContact }, transaction });
    return same ? "replayed" : "conflict";
  });
  if (state === "missing") return res.status(404).json({ message: "Inscripción no encontrada." });
  if (state === "conflict") return res.status(409).json({ message: "Este intento ya se usó. Abre un nuevo registro." });
  return res.status(state === "created" ? 201 : 200).json({ id: callId });
}));
module.exports = router;
