const { createHash, randomBytes, randomUUID } = require('node:crypto');
const fs = require('node:fs/promises');
const path = require('node:path');
const db = require('../utils/connection');
const moodle = require('../utils/connectionM');
const sendEmail = require('../utils/sendEmail');
const { isLocal } = require('../utils/environment');
const { activityRule, evaluateRequirements, readMetrics } = require('../utils/certificateAcademic');
const { verifyAssertion } = require('../utils/certificateMoodleAssertion');
const coupons = require('../utils/benefitCoupon.service');

const types = {
  cert_emp: {price:'precio_emp', label:'Empresarial'},
  cert_mdt: {price:'precio_mdt', label:'Ministerial'},
  cert_int: {price:'precio_int', label:'Internacional'},
};
const digest = value => createHash('sha256').update(value).digest('hex');
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const q = async (sql, replacements = {}, transaction) => (await db.query(sql, {replacements, transaction}))[0];

async function listRules(_req, res) {
  const [activity, courses] = await Promise.all([
    activityRule(db),
    q(`SELECT c.id, c.nombre, rule.id AS version, rule.min_grade, rule.min_class_minutes, rule.min_zoom_minutes
      FROM courses c LEFT JOIN LATERAL (
        SELECT * FROM certificate_course_rules WHERE course_id=c.id ORDER BY id DESC LIMIT 1
      ) rule ON true WHERE c.tipo='curso' ORDER BY c.nombre, c.id`),
  ]);
  res.json({activity, courses});
}

async function saveActivity(req, res) {
  const { idleMinutes } = req.body || {};
  if (![30, 60, 120].includes(idleMinutes)) return res.sendStatus(400);
  const [rule] = await q(`INSERT INTO certificate_activity_rules(idle_minutes,created_by)
    VALUES (:idleMinutes,:actor) RETURNING id,idle_minutes`, {idleMinutes, actor:req.user.id});
  res.status(201).json(rule);
}

async function saveCourse(req, res) {
  const {id} = req.params;
  const {grade, classroom, zoom} = req.body || {};
  const minutes = value => value === null || (Number.isInteger(value) && value >= 0 && value <= 525600);
  if (!uuid.test(id) || !minutes(classroom) || !minutes(zoom) ||
      !(grade === null || (Number.isFinite(grade) && grade >= 0 && grade <= 99999.99999))) return res.sendStatus(400);
  const [rule] = await q(`INSERT INTO certificate_course_rules(course_id,min_grade,min_class_minutes,min_zoom_minutes,created_by)
    SELECT id,:grade,:classroom,:zoom,:actor FROM courses WHERE id=:id AND tipo='curso'
    RETURNING id AS version,min_grade,min_class_minutes,min_zoom_minutes`,
  {id, grade, classroom, zoom, actor:req.user.id});
  return rule ? res.status(201).json(rule) : res.sendStatus(404);
}

async function findEnrollment(userId, courseId) {
  const [members] = await moodle.query(`SELECT DISTINCT LOWER(u.email) AS email, c.shortname
    FROM mdl_user u CROSS JOIN mdl_course c
    JOIN mdl_enrol e ON e.courseid=c.id AND e.status=0
    JOIN mdl_user_enrolments ue ON ue.enrolid=e.id AND ue.status=0
    WHERE u.id=:userId AND c.id=:courseId AND ue.userid=u.id AND u.deleted=0 AND u.suspended=0
      AND NOT EXISTS (
        SELECT 1 FROM mdl_user other WHERE LOWER(other.email)=LOWER(u.email)
          AND other.id<>u.id AND other.deleted=0 AND other.suspended=0
      )
      AND (ue.timestart=0 OR ue.timestart<=:now) AND (ue.timeend=0 OR ue.timeend>:now)`,
  {replacements:{userId, courseId, now:Math.floor(Date.now()/1000)}});
  if (members.length !== 1) return null;
  const [member] = members;
  const matches = await q(`SELECT i.id, c.id AS course_id, u.id AS user_id, u.email
    FROM inscripcions i JOIN users u ON u.id=i."userId" JOIN courses c ON c.id=i."courseId"
    WHERE lower(u.email)=:email AND lower(c.sigla)=lower(:shortname) AND c.tipo='curso' LIMIT 2`, member);
  return matches.length === 1 ? matches[0] : null;
}

async function certificateStatus(id, type, transaction) {
  const [certificate] = await q(`SELECT url FROM certificados
    WHERE "inscripcionId" = :id AND (tipo = :type OR (tipo IS NULL AND :type = 'cert_emp'))
    ORDER BY "createdAt" DESC LIMIT 1`, {id, type}, transaction);
  if (certificate?.url) {
    const base = process.env.PUBLIC_API_URL || process.env.API_URL || 'http://localhost:8081';
    const raw = certificate.url;
    try {
      const url = new URL(/^https?:\/\//i.test(raw) ? raw : base.replace(/\/+$/, '') + '/' + raw.replace(/^\/+/, ''));
      if (['https:', 'http:'].includes(url.protocol)) return {status:'issued', certificateUrl:url.href};
    } catch {
      return {status:'paid'};
    }
  }
  if (await coupons.certificateAuthorization(id, type, transaction)) return {status:'paid'};
  const [receipt] = await q(`SELECT id FROM pagos WHERE "inscripcionId"=:id AND "tipoPago"='curso'
    AND confirmacion IS TRUE AND
    CASE :type WHEN 'cert_emp' THEN cert_emp WHEN 'cert_mdt' THEN cert_mdt ELSE cert_int END = 'true'
    LIMIT 1`, {id, type}, transaction);
  return receipt ? {status:'payment_review'} : null;
}

async function resolveRequest(enrollment, request) {
  return db.transaction(async transaction => {
    const {id} = enrollment;
    const {type} = request;
    const [current] = await q(`SELECT id FROM inscripcions
      WHERE id=:id AND "userId"=:user AND "courseId"=:course FOR UPDATE`,
    {id, user:enrollment.user_id, course:enrollment.course_id}, transaction);
    if (!current) return {status:'unlinked'};
    const previous = await certificateStatus(id, type, transaction);
    if (previous) return previous;

    const [approval] = await q('SELECT user_id,course_id FROM certificate_approvals WHERE enrollment_id=:id', {id}, transaction);
    if (approval && (approval.user_id !== enrollment.user_id || approval.course_id !== enrollment.course_id)) {
      return {status:'unavailable'};
    }
    if (!approval) {
      const [[rule], activity] = await Promise.all([
        q('SELECT * FROM certificate_course_rules WHERE course_id=:course ORDER BY id DESC LIMIT 1',
          {course:enrollment.course_id}, transaction),
        activityRule(db, transaction),
      ]);
      const hasRequirements = rule &&
        [rule.min_grade, rule.min_class_minutes, rule.min_zoom_minutes]
          .some(minimum => minimum != null);
      if (!hasRequirements || !activity) return {status:'unconfigured'};
      const metrics = await readMetrics(moodle, request.userId, request.courseId, activity.idle_minutes);
      const evidence = evaluateRequirements(rule, metrics || {});
      if (evidence.status !== 'eligible') return evidence;
      await q(`INSERT INTO certificate_approvals(enrollment_id,user_id,course_id,course_rule_id,activity_rule_id,evidence)
        VALUES (:id,:user,:course,:courseRule,:activityRule,CAST(:evidence AS jsonb))`, {
        id, user:enrollment.user_id, course:enrollment.course_id, courseRule:rule.id, activityRule:activity.id, evidence:JSON.stringify({idleMinutes:activity.idle_minutes, metrics, checks:evidence.checks}),
      }, transaction);
    }

    const [recent] = await q(`SELECT 1 FROM certificate_payment_links WHERE enrollment_id=:id AND certificate_type=:type
      AND issued_at > now()-interval '1 minute' AND expires_at>now()`, {id, type}, transaction);
    if (recent) return {status:'recent'};
    const token = randomBytes(32).toString('hex');
    await q(`INSERT INTO certificate_payment_links(enrollment_id,certificate_type,token_hash,expires_at)
      VALUES (:id,:type,:hash,now()+interval '24 hours')
      ON CONFLICT (enrollment_id,certificate_type) DO UPDATE SET
        token_hash=EXCLUDED.token_hash,expires_at=EXCLUDED.expires_at,issued_at=now()`,
    {id,type,hash:digest(token)},transaction);
    return {status:'approved', token};
  });
}

function certificatePaymentEmail(paymentUrl, typeLabel) {
  const href = paymentUrl.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  return {
    subject: 'iDr.Mind | Registra el pago de tu certificado',
    text: `Tu solicitud de certificado ${typeLabel} fue aprobada. Abre el enlace personal para consultar el importe y adjuntar tu comprobante de transferencia. El enlace vence en 24 horas.\n\n${paymentUrl}`,
    html: `
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#eef3f8;font-family:Arial,sans-serif;color:#203247;">
  <tr><td align="center" style="padding:24px 12px;">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:600px;background:#fff;border:1px solid #dae4ee;border-radius:14px;">
      <tr><td align="center" style="padding:24px;border-bottom:3px solid #1b527a;">
        <img src="https://res.cloudinary.com/dfq3tzlki/image/upload/v1760413741/1_qvykyo.png" width="160" alt="iDr.Mind" style="display:block;max-width:100%;height:auto;">
      </td></tr>
      <tr><td style="padding:28px;">
        <h1 style="font-size:24px;line-height:1.3;color:#123654;margin:0 0 16px;">Tu solicitud de certificado fue aprobada</h1>
        <p style="font-size:16px;line-height:1.6;margin:0 0 18px;">Ya puedes registrar el pago de tu certificado <strong>${typeLabel}</strong> por transferencia bancaria.</p>
        <p style="font-size:15px;line-height:1.6;margin:0 0 24px;">Abre tu enlace personal para consultar el importe, ver los datos bancarios y adjuntar el comprobante.</p>
        <table role="presentation" cellspacing="0" cellpadding="0">
          <tr><td bgcolor="#174578" style="border-radius:8px;">
            <a href="${href}" style="display:inline-block;padding:14px 22px;color:#fff;font-size:16px;font-weight:bold;text-decoration:none;">Registrar pago por transferencia</a>
          </td></tr>
        </table>
        <p style="font-size:14px;line-height:1.6;color:#415974;background:#eff6fb;padding:12px 14px;border-radius:8px;margin:24px 0 0;">El enlace es personal y vence en <strong>24 horas</strong>. El comprobante se enviará a revisión.</p>
      </td></tr>
      <tr><td align="center" style="background:#f5f8fb;padding:16px;color:#4c6177;font-size:13px;">iDr.Mind · Certificación</td></tr>
    </table>
  </td></tr>
</table>`,
  };
}

async function requestFromMoodle(req, res) {
  const assertion = req.body;
  if (!verifyAssertion(assertion, process.env.CERTIFICATE_MOODLE_SECRET)) return res.sendStatus(401);
  const [nonce] = await q(`INSERT INTO certificate_moodle_requests(nonce) VALUES (:nonce)
    ON CONFLICT DO NOTHING RETURNING nonce`, {nonce:assertion.nonce});
  if (!nonce) return res.sendStatus(409);
  await q("DELETE FROM certificate_moodle_requests WHERE created_at < now()-interval '5 minutes'");
  let enrollment;
  try {
    if (!moodle.disabled) enrollment = await findEnrollment(assertion.userId, assertion.courseId);
  } catch (error) {
    if (!/^SequelizeConnection|^SequelizeDatabase/.test(error.name)) throw error;
    return res.json({status:'unavailable'});
  }
  if (moodle.disabled) return res.json({status:'unavailable'});
  if (!enrollment) return res.json({status:'unlinked'});
  let result;
  try {
    result = await resolveRequest(enrollment, assertion);
  } catch (error) {
    const pg = error.parent ?? error.original;
    if (pg?.code) {
      console.error('Error PostgreSQL al resolver solicitud de certificado:', {
        code: pg.code,
        ...(pg.code === '42601' ? {message: pg.message, position: pg.position} : {}),
        schema: pg.schema,
        table: pg.table,
        column: pg.column,
        constraint: pg.constraint,
        courseId: assertion.courseId,
      });
    }
    throw error;
  }
  if (!result.token) return res.json(result);
  const frontend = new URL(process.env.FRONTEND_URL || process.env.FRONT_URL || 'http://localhost:5173');
  // Request a fresh HTML document even if an existing tab has an older SPA loaded.
  frontend.searchParams.set('entradaCertificado', randomUUID());
  frontend.hash = '/pago-certificado/' + result.token;
  try {
    const email = await sendEmail({
      to:enrollment.email,
      ...certificatePaymentEmail(frontend.href, types[assertion.type].label),
    });
    return res.json(email.simulated ? {status:'simulated', paymentUrl:frontend.href} : {status:'emailed'});
  } catch {
    await q('DELETE FROM certificate_payment_links WHERE token_hash=:hash', {hash:digest(result.token)});
    return res.json({status:'email_failed'});
  }
}

async function paymentLink(token, transaction) {
  if (typeof token !== 'string' || !/^[a-f0-9]{64}$/.test(token)) return null;
  const [link] = await q(`SELECT l.enrollment_id,l.certificate_type,c.nombre,c.sigla,c.precio_emp,c.precio_mdt,c.precio_int
    FROM certificate_payment_links l JOIN inscripcions i ON i.id=l.enrollment_id JOIN courses c ON c.id=i."courseId"
    JOIN certificate_approvals a ON a.enrollment_id=i.id AND a.user_id=i."userId" AND a.course_id=i."courseId"
    WHERE l.token_hash=:hash AND l.expires_at>now()`, {hash:digest(token)}, transaction);
  return link;
}

async function paymentAmount(link, transaction) {
  const type = link.certificate_type;
  const [discount] = await q(`SELECT "saldoPendiente",seleccion FROM benefit_coupon_redemptions
    WHERE "inscripcionId"=:id AND servicio='certificados' AND CASE
      WHEN jsonb_typeof(to_jsonb(seleccion))='array' THEN jsonb_exists(to_jsonb(seleccion),:type)
      ELSE false END
    ORDER BY "createdAt" DESC LIMIT 1`, {id:link.enrollment_id, type}, transaction);
  if (discount && discount.seleccion.length !== 1) return null;
  const amount = Number(discount?.saldoPendiente ?? link[types[type].price]);
  return Number.isFinite(amount) && amount > 0 ? amount.toFixed(2) : null;
}

async function paymentDetails(req, res) {
  const link = await paymentLink(req.body?.token);
  if (!link) return res.sendStatus(404);
  const previous = await certificateStatus(link.enrollment_id, link.certificate_type);
  if (previous) return res.json(previous);
  const amount = await paymentAmount(link);
  return res.json({status:amount ? 'ready' : 'manual_review', course:link.nombre, type:types[link.certificate_type].label, amount, simulated:isLocal()});
}

async function authorizeReceipt(req, res, next) {
  const token = req.get('authorization')?.match(/^Bearer ([a-f0-9]{64})$/)?.[1];
  if (!(await paymentLink(token))) return res.sendStatus(404);
  req.certificatePaymentToken = token;
  next();
}

function receiptExtension(buffer, mime) {
  if (!buffer) return null;
  if (mime === 'application/pdf' && buffer.subarray(0,5).toString() === '%PDF-') return '.pdf';
  if (mime === 'image/png' && buffer.subarray(0,8).equals(Buffer.from('89504e470d0a1a0a','hex'))) return '.png';
  if (mime === 'image/jpeg' && buffer.subarray(0,3).equals(Buffer.from('ffd8ff','hex'))) return '.jpg';
  return null;
}

async function submitReceipt(req, res) {
  const extension = receiptExtension(req.file?.buffer, req.file?.mimetype);
  if (!extension) return res.status(400).json({message:'Adjunta un comprobante PDF, PNG o JPEG válido.'});
  let written;
  let result;
  try {
    result = await db.transaction(async transaction => {
      const token = req.certificatePaymentToken;
      const initial = await paymentLink(token, transaction);
      if (!initial) return {status:'expired'};
      await q('SELECT id FROM inscripcions WHERE id=:id FOR UPDATE', {id:initial.enrollment_id}, transaction);
      const link = await paymentLink(token, transaction);
      if (!link) return {status:'expired'};
      const {enrollment_id:id, certificate_type:type} = link;
      const previous = await certificateStatus(id,type,transaction);
      if (previous) return previous;
      const amount = await paymentAmount(link,transaction);
      if (!amount) return {status:'manual_review'};
      const name = `cert-${randomUUID()}${extension}`;
      const directory = path.resolve(__dirname, '../../uploads/pagos');
      const publicBase = process.env.PUBLIC_API_URL || process.env.API_URL || 'http://localhost:8081';
      const url = new URL(`uploads/pagos/${name}`, publicBase.replace(/\/?$/, '/')).href;
      await fs.mkdir(directory,{recursive:true});
      const file = path.join(directory,name);
      await fs.writeFile(file,req.file.buffer,{flag:'wx'});
      written = file;
      await coupons.createPayment({
        inscripcionId:id,tipoPago:'curso',curso:link.sigla,[type]:'true',valorDepositado:amount,
        confirmacion:true,verificado:false,entregado:false,pagoUrl:url,
      },transaction);
      return {status:'payment_review'};
    });
  } catch (error) {
    if (written) await fs.unlink(written).catch(() => {});
    throw error;
  }
  return result.status === 'expired' ? res.sendStatus(404) : res.json(result);
}

module.exports = {listRules, saveActivity, saveCourse, requestFromMoodle, paymentDetails, authorizeReceipt, submitReceipt};
