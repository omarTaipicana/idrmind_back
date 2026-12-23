const outcomes = Object.freeze({
  sin_respuesta: "Sin respuesta",
  numero_incorrecto: "Número incorrecto",
  interesado: "Interesado",
  no_interesado: "No interesado",
  volver_llamar: "Volver a llamar",
  pago_pendiente: "Pago pendiente",
});

const validId = value => typeof value === "string" && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(value);
const validOutcome = value => typeof value === "string" && Object.hasOwn(outcomes, value);
const validDay = value => typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) &&
  Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;

const paid = 'p.confirmacion IS TRUE AND p.verificado IS TRUE AND p."valorDepositado" > 0';

// Eligibility follows the timestamp on the payment, even if staff verifies it later.
const after = 'p."createdAt" > first.created_at';

const historySql = `
  SELECT e.id,
    COALESCE((SELECT jsonb_agg(to_jsonb(c) - 'enrollment_id' ORDER BY c.created_at DESC, c.id DESC)
      FROM enrollment_calls c WHERE c.enrollment_id = e.id), '[]') AS calls,
    first.actor_name AS "conversionAdvisor",
    EXISTS (SELECT 1 FROM pagos p WHERE p."inscripcionId" = e.id AND ${paid}) AS paid,
    COALESCE((SELECT sum(p."valorDepositado") FROM pagos p
      WHERE p."inscripcionId" = e.id AND ${paid}), 0) AS "paidAmount",
    EXISTS (SELECT 1 FROM pagos p WHERE p."inscripcionId" = e.id AND ${paid} AND ${after}) AS converted,
    COALESCE((SELECT sum(p."valorDepositado") FROM pagos p
      WHERE p."inscripcionId" = e.id AND ${paid} AND ${after}), 0) AS "convertedAmount"
  FROM inscripcions e
  LEFT JOIN LATERAL (
    SELECT c.created_at, c.actor_name FROM enrollment_calls c
    WHERE c.enrollment_id = e.id ORDER BY c.created_at, c.id LIMIT 1
  ) first ON true
  WHERE e.id = :id
`;

const reportSql = `
  WITH filtered AS (
    SELECT c.*, e.curso AS course, COALESCE(course.nombre, e.curso) AS "courseName"
    FROM enrollment_calls c
    JOIN inscripcions e ON e.id = c.enrollment_id
    LEFT JOIN courses course ON course.id = e."courseId"
    WHERE (CAST(:course AS text) IS NULL OR e.curso = :course)
      AND (CAST(:advisor AS uuid) IS NULL OR c.actor_id = CAST(:advisor AS uuid))
      AND (CAST(:outcome AS text) IS NULL OR c.outcome = :outcome)
      AND (CAST(:from AS date) IS NULL OR c.created_at >= CAST(:from AS date)::timestamp AT TIME ZONE 'America/Guayaquil')
      AND (CAST(:to AS date) IS NULL OR c.created_at < (CAST(:to AS date) + 1)::timestamp AT TIME ZONE 'America/Guayaquil')
  ), first_calls AS (
    SELECT DISTINCT ON (c.enrollment_id) c.enrollment_id, c.id, c.created_at
    FROM enrollment_calls c JOIN (SELECT DISTINCT enrollment_id FROM filtered) selected USING (enrollment_id)
    ORDER BY c.enrollment_id, c.created_at, c.id
  ), conversions AS (
    SELECT first.id, SUM(p."valorDepositado") AS amount
    FROM first_calls first JOIN filtered f ON f.id = first.id
    JOIN pagos p ON p."inscripcionId" = first.enrollment_id AND ${paid} AND ${after}
    GROUP BY first.id
  )
  SELECT f.id, f.enrollment_id, f.actor_id, f.actor_name, f.outcome, f.course, f."courseName",
    (f.created_at AT TIME ZONE 'America/Guayaquil')::date::text AS day,
    EXTRACT(hour FROM f.created_at AT TIME ZONE 'America/Guayaquil')::integer AS hour,
    (v.id IS NOT NULL) AS converted, COALESCE(v.amount, 0) AS amount
  FROM filtered f LEFT JOIN conversions v ON v.id = f.id
  ORDER BY f.created_at, f.id
`;

function summarize(rows, showAmounts) {
  const enrollments = new Set();
  const advisors = new Map(), courses = new Map(), days = new Map(), results = new Map();
  const hours = Array(6).fill(0);
  let conversions = 0, amount = 0;

  function add(groups, id, name, row) {
    if (!groups.has(id)) groups.set(id, { name, calls: 0, cohort: new Set(), conversions: 0, amount: 0 });
    const entry = groups.get(id);
    entry.calls++;
    entry.cohort.add(row.enrollment_id);
    if (row.converted) {
      entry.conversions++;
      entry.amount += Number(row.amount);
    }
  }
  for (const row of rows) {
    enrollments.add(row.enrollment_id);
    if (row.converted) { conversions++; amount += Number(row.amount); }
    add(advisors, row.actor_id || row.actor_name, row.actor_name, row);
    add(courses, row.course, row.courseName, row);
    days.set(row.day, (days.get(row.day) || 0) + 1);
    results.set(row.outcome, (results.get(row.outcome) || 0) + 1);
    hours[Math.floor(row.hour / 4)]++;
  }
  const percent = (n, d) => d ? Number((100 * n / d).toFixed(2)) : 0;
  const totals = groups => [...groups].map(([id, item]) => ({
    id, name: item.name, calls: item.calls, contacted: item.cohort.size, conversions: item.conversions,
    rate: percent(item.conversions, item.cohort.size), amount: showAmounts ? item.amount : null,
  }));
  return {
    calls: rows.length, contacted: enrollments.size, conversions,
    rate: percent(conversions, enrollments.size), amount: showAmounts ? amount : null,
    days: [...days].map(([name, calls]) => ({ name, calls })),
    outcomes: [...results].map(([name, calls]) => ({ name: outcomes[name], calls })),
    hours: hours.map((calls, i) => ({ name: `${String(i * 4).padStart(2,"0")}:00–${String(i * 4 + 3).padStart(2,"0")}:59`, calls })),
    advisors: totals(advisors), courses: totals(courses),
  };
}

module.exports = { historySql, reportSql, summarize, validId, validDay, validOutcome };
