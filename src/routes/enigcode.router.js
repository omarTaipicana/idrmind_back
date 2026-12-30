const express = require("express");
const { randomUUID } = require("node:crypto");
const multer = require("multer");
const qr = require("qrcode");
const xlsx = require("xlsx");
const db = require("../utils/connection");
const verifyJWT = require("../utils/verifyJWT");
const { createPermissionEngine } = require("../security/permissions");
const { QueryTypes } = require("sequelize");
const { isSuperAdmin } = require("../utils/sessionSecurity");

const router = express.Router();
const api = express.Router();
router.use("/enigcode", (_req, res, next) => { res.set("Cache-Control", "no-store"); next(); }, api);
const upload = multer({ limits: { fileSize: 4 * 1024 * 1024, files: 1 } });
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const text = (value, max) => typeof value === "string" ? value.trim().slice(0, max) : "";
const handle = fn => async (req, res, next) => {
  try { await fn(req, res, next); } catch (err) {
    if (err.statusCode) return res.status(err.statusCode).json({ message: err.message });
    next(err);
  }
};
const fail = (statusCode, message) => { throw Object.assign(new Error(message), { statusCode }); };
const select = (sql, bind = [], transaction) => db.query(sql, { bind, transaction, type: QueryTypes.SELECT });
const permissions = createPermissionEngine(db);
const allowed = (user, code, defaultAllowed) => isSuperAdmin(user) || permissions.hasPermission(user.id, code, defaultAllowed);
const requireAccess = (code, defaultAllowed) => handle(async (req,res,next) => {
  if (!(await allowed(req.user,code,defaultAllowed))) return res.sendStatus(403);
  next();
});
const admin = requireAccess("enigcode.manage_bank", false);
const host = requireAccess("enigcode.host", true);
const contacts = requireAccess("enigcode.manage_contacts", false);
const consentVersion = "enigcode-correo-v1";
const criteria = "active AND ($1 = '' OR category = $1) AND ($2 = '' OR difficulty = $2)";

async function getRoom(code, transaction) {
  if (!uuid.test(code)) fail(404, "Sala no encontrada.");
  const [room] = await select("SELECT * FROM enigcode_rooms WHERE code=$1" + (transaction ? " FOR UPDATE" : ""), [code], transaction);
  if (!room) fail(404, "Sala no encontrada.");
  return room;
}

async function totals(code, transaction) {
  const [data] = await select(`SELECT count(*)::int AS total, count(finished_at)::int AS completed
    FROM enigcode_players WHERE code=$1`, [code], transaction);
  return data;
}

async function playerFor(req, room, tx) {
  const id = req.get("authorization")?.replace(/^Bearer /, "") || "";
  if (!uuid.test(id)) fail(401, "Ingresa a la sala.");
  const [player] = await select("SELECT * FROM enigcode_players WHERE code=$1 AND id=$2", [room.code, id], tx);
  if (!player) fail(401, "Ingresa a la sala.");
  return player;
}

async function assign(code, player, tx) {
  const [question] = await select(`SELECT pool.question_id FROM enigcode_room_questions pool
    WHERE pool.code=$1 AND NOT EXISTS (SELECT 1 FROM enigcode_attempts a WHERE a.player_id=$2 AND a.question_id=pool.question_id)
    ORDER BY EXISTS (
      SELECT 1 FROM enigcode_attempts a JOIN enigcode_players p ON p.id=a.player_id
      WHERE p.code=$1 AND a.question_id=pool.question_id
    ), random() LIMIT 1`, [code, player], tx);
  if (question) await db.query("INSERT INTO enigcode_attempts (id,player_id,question_id) VALUES ($1,$2,$3)", {
    bind: [randomUUID(), player, question.question_id], transaction: tx,
  });
}

const safeRoom = room => ({
  code: room.code, title: room.title, company: room.company, state: room.state,
  started_at: room.started_at, ended_at: room.ended_at,
});

api.get("/rooms", verifyJWT, handle(async (req, res) => {
  const canHost = await allowed(req.user,"enigcode.host",true);
  const rooms = canHost ? await select(`SELECT code,title,company,state,created_at,started_at,ended_at,
    (SELECT count(*)::int FROM enigcode_players p WHERE p.code=r.code) AS total,
    (SELECT count(*)::int FROM enigcode_players p WHERE p.code=r.code AND p.finished_at IS NOT NULL) AS completed
    FROM enigcode_rooms r WHERE owner_id=$1 ORDER BY created_at DESC`, [req.user.id]) : [];
  const filters = await select("SELECT DISTINCT category,difficulty FROM enigcode_questions WHERE active ORDER BY category,difficulty");
  res.json({ rooms, filters, canHost, admin: await allowed(req.user,"enigcode.manage_bank",false),
    contacts: await allowed(req.user,"enigcode.manage_contacts",false) });
}));

api.post("/rooms", verifyJWT, host, upload.single("logo"), handle(async (req, res) => {
  const title = text(req.body.title, 120);
  const company = text(req.body.company, 120);
  const category = text(req.body.category, 120);
  const difficulty = text(req.body.difficulty, 120);
  const bytes = req.file?.buffer;
  const mime = bytes?.subarray(0, 8).toString("hex") === "89504e470d0a1a0a" ? "image/png"
    : bytes?.subarray(0, 3).toString("hex") === "ffd8ff" ? "image/jpeg"
    : bytes?.subarray(0,4).toString() === "RIFF" && bytes.subarray(8,12).toString() === "WEBP" ? "image/webp" : null;
  if (!title || !company || !mime) fail(400, "Completa el nombre, la empresa y un logo PNG, JPEG o WebP.");
  const code = randomUUID();
  await db.transaction(async tx => {
    await db.query(`INSERT INTO enigcode_rooms (code, owner_id,title,company,logo,category,difficulty)
      VALUES ($1,$2,$3,$4,$5,$6,$7)`, {
      bind: [code, req.user.id, title, company, `data:${mime};base64,${bytes.toString("base64")}`, category, difficulty], transaction: tx,
    });
    const rows = await select(`INSERT INTO enigcode_room_questions (code, question_id)
      SELECT $3,id FROM enigcode_questions WHERE ${criteria} RETURNING question_id`, [category,difficulty,code], tx);
    if (!rows.length) fail(400, "No hay preguntas para esos filtros.");
  });
  res.status(201).json({ code });
}));

api.get("/rooms/:code/host", verifyJWT, host, handle(async (req, res) => {
  const room = await getRoom(req.params.code);
  if (room.owner_id !== req.user.id) fail(403, "Esta sala tiene otro anfitrión.");
  const players = await select(`SELECT p.id, p.name,p.finished_at,
    count(a.answered_at)::int AS attempts,
    extract(epoch FROM p.finished_at-r.started_at)::integer AS seconds
    FROM enigcode_players p JOIN enigcode_rooms r ON r.code=p.code
    LEFT JOIN enigcode_attempts a ON a.player_id=p.id WHERE p.code=$1
    GROUP BY p.id,r.started_at ORDER BY p.name`, [room.code]);
  res.json({ ...safeRoom(room), ...await totals(room.code), players });
}));

api.get("/rooms/:code/qr", verifyJWT, host, handle(async (req, res) => {
  const room = await getRoom(req.params.code);
  if (room.owner_id !== req.user.id) fail(403, "Esta sala tiene otro anfitrión.");
  const origin = req.get("origin") || process.env.FRONTEND_URL;
  if (!origin) fail(400, "Configura la URL pública de iDr.Mind.");
  const url = new URL("/#/enigcode/entrar/" + room.code, origin).href;
  res.json({ url, image: await qr.toDataURL(url, { width: 256, margin: 2 }) });
}));

api.post("/rooms/:code/state", verifyJWT, host, handle(async (req, res) => {
  await db.transaction(async tx => {
    const room = await getRoom(req.params.code, tx);
    if (room.owner_id !== req.user.id) fail(403, "Esta sala tiene otro anfitrión.");
    if (req.body.action === "close" && ["waiting","playing"].includes(room.state)) {
      await db.query("UPDATE enigcode_rooms SET state='closed', ended_at=now() WHERE code=$1", {bind:[room.code],transaction:tx});
      return;
    }
    if (req.body.action !== "start" || room.state !== "waiting") fail(409, "Esta acción no está disponible.");
    const players = await select("SELECT id FROM enigcode_players WHERE code=$1 ORDER BY id", [room.code], tx);
    if (!players.length) fail(409, "Espera a que se registre al menos un participante.");
    const pool = await select("SELECT question_id FROM enigcode_room_questions WHERE code=$1 ORDER BY random() LIMIT $2", [room.code,players.length], tx);
    await db.query("UPDATE enigcode_rooms SET state='playing', started_at=now() WHERE code=$1", {bind:[room.code],transaction:tx});
    const assignments = players.map((p,i) => ({ id:randomUUID(), player:p.id, question:pool[i].question_id }));
    await db.query(`INSERT INTO enigcode_attempts (id,player_id,question_id)
      SELECT id,player,question FROM jsonb_to_recordset($1::jsonb) AS t(id uuid,player uuid,question bigint)`, {
      bind:[JSON.stringify(assignments)], transaction:tx,
    });
  });
  res.sendStatus(204);
}));

api.get("/join/:code", handle(async (req, res) => {
  const room = await getRoom(req.params.code);
  res.json({ ...safeRoom(room), ...await totals(room.code) });
}));

api.get("/join/:code/logo", handle(async (req, res) => {
  const room = await getRoom(req.params.code);
  const [header, data] = room.logo.split(",");
  res.type(header.slice(5, header.indexOf(";"))).send(Buffer.from(data, "base64"));
}));

api.post("/join/:code", handle(async (req, res) => {
  const name = text(req.body.name, 120);
  const email = text(req.body.email, 254).toLowerCase();
  const phone = text(req.body.phone, 30);
  if (!name || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || (phone && !/^[+\d() .-]{6,30}$/.test(phone))) {
    fail(400, "Revisa el nombre, el correo y el celular.");
  }
  const token = randomUUID();
  await db.transaction(async tx => {
    const room = await getRoom(req.params.code, tx);
    if (room.state !== "waiting") fail(409, "El registro de esta sala ha cerrado.");
    const {total} = await totals(room.code, tx);
    const [capacity] = await select("SELECT count(*)::int AS number FROM enigcode_room_questions WHERE code=$1", [room.code], tx);
    if (total >= capacity.number) fail(409, "La sala alcanzó el cupo de preguntas distintas.");
    const rows = await select(`INSERT INTO enigcode_players (id,code,name,email,phone,consent_at,consent_version)
      VALUES ($1,$2,$3,$4,$5,CASE WHEN $6::boolean THEN now() END,CASE WHEN $6 THEN $7::text END)
      ON CONFLICT (code,email) DO NOTHING RETURNING id`,
    [token,room.code,name,email,phone || null,req.body.promotions === true,consentVersion],tx);
    if (!rows.length) fail(409, "Ese correo ya está registrado en la sala.");
  });
  res.status(201).json({ token });
}));

api.get("/join/:code/player", handle(async (req,res) => {
  const room = await getRoom(req.params.code);
  const player = await playerFor(req,room);
  const [question] = await select(`SELECT a.id,q.prompt,q.options FROM enigcode_attempts a
    JOIN enigcode_questions q ON q.id=a.question_id WHERE a.player_id=$1 AND a.answered_at IS NULL`,[player.id]);
  const [result] = player.finished_at ? await select(`SELECT q.explanation FROM enigcode_attempts a
    JOIN enigcode_questions q ON q.id=a.question_id WHERE a.player_id=$1 AND a.correct`,[player.id]) : [];
  res.json({ done: Boolean(player.finished_at), question: room.state === "playing" ? question : null,
    enrolledInPromotions: Boolean(player.consent_at && !player.revoked_at), explanation:result?.explanation });
}));

api.post("/join/:code/answer", handle(async (req,res) => {
  const { attempt, option } = req.body;
  if (!uuid.test(attempt) || !Number.isInteger(option) || option < 0 || option > 3) fail(400,"Selecciona una opción válida.");
  const result = await db.transaction(async tx => {
    const room = await getRoom(req.params.code, tx);
    const player = await playerFor(req,room,tx);
    if (room.state !== "playing" || player.finished_at) fail(409,"Este reto ya terminó.");
    const [entry] = await select(`SELECT q.answer FROM enigcode_attempts a JOIN enigcode_questions q ON q.id=a.question_id
      WHERE a.id=$1 AND a.player_id=$2 AND a.answered_at IS NULL`,[attempt,player.id],tx);
    if (!entry) fail(409,"Esta pregunta ya fue respondida.");
    const correct = option === entry.answer;
    await db.query("UPDATE enigcode_attempts SET answered_at=clock_timestamp(),correct=$2 WHERE id=$1",{bind:[attempt,correct],transaction:tx});
    if (correct) {
      await db.query("UPDATE enigcode_players SET finished_at=clock_timestamp() WHERE id=$1",{bind:[player.id],transaction:tx});
      const counts = await totals(room.code,tx);
      if (counts.total === counts.completed) await db.query("UPDATE enigcode_rooms SET state='completed',ended_at=clock_timestamp() WHERE code=$1",{bind:[room.code],transaction:tx});
    } else await assign(room.code,player.id,tx);
    return {correct};
  });
  res.json(result);
}));

api.delete("/join/:code/promotions", handle(async (req,res) => {
  const room = await getRoom(req.params.code);
  const player = await playerFor(req,room);
  await db.query("UPDATE enigcode_players SET revoked_at=now() WHERE id=$1 AND consent_at IS NOT NULL AND revoked_at IS NULL",{bind:[player.id]});
  res.sendStatus(204);
}));

api.get("/contacts",verifyJWT,contacts,handle(async (req,res) => {
  const after = text(req.query.after,254);
  const rows = await select(`SELECT DISTINCT ON (p.email) p.email,p.consent_at,p.consent_version
    FROM enigcode_players p WHERE p.email>$1 AND p.consent_at IS NOT NULL AND p.revoked_at IS NULL
      AND NOT EXISTS (SELECT 1 FROM enigcode_players revoked WHERE revoked.email=p.email AND revoked.revoked_at>=p.consent_at)
    ORDER BY p.email,p.consent_at DESC LIMIT 51`,[after]);
  res.json({ items:rows.slice(0,50), more:rows.length > 50 });
}));

api.get("/bank",verifyJWT,admin,handle(async (req,res) => {
  const search = text(req.query.search,120);
  const after = /^\d{1,18}$/.test(req.query.after) ? req.query.after : "0";
  const rows = await select(`SELECT id,external_id,prompt,category,difficulty,active FROM enigcode_questions
    WHERE id>$2::bigint AND (prompt ILIKE '%' || $1 || '%' OR external_id ILIKE '%' || $1 || '%') ORDER BY id LIMIT 51`,[search,after]);
  res.json({ items:rows.slice(0,50), more:rows.length > 50 });
}));

api.post("/bank",verifyJWT,admin,upload.single("bank"),handle(async (req,res) => {
  if (!req.file || !/\.xlsx$/i.test(req.file.originalname)) fail(400,"Selecciona un archivo XLSX.");
  let matrix;
  try {
    const book = xlsx.read(req.file.buffer,{type:"buffer",sheets:"Banco de acertijos",sheetRows:5006});
    matrix = xlsx.utils.sheet_to_json(book.Sheets["Banco de acertijos"],{header:1,defval:"",raw:false});
  } catch { fail(400,"No se pudo leer la hoja Banco de acertijos."); }
  const header = matrix.findIndex(row => row[0] === "ID" && row[4] === "Pregunta" && row[9] === "Clave");
  if (header < 0) fail(400,"No se encontró el encabezado del banco.");
  const records = [];
  const ids = new Set();
  for (const [index,row] of matrix.entries()) {
    if (index <= header || !row.some(Boolean)) continue;
    const [id,category,skill,difficulty,prompt,a,b,c,d,key,answer,explanation] = row.map(value => String(value).trim());
    const options = [a,b,c,d];
    const correct = ["A","B","C","D"].indexOf(key);
    if (![id,category,skill,prompt,...options].every(Boolean) || !["Inicial","Intermedia","Avanzada"].includes(difficulty) ||
      correct < 0 || options[correct] !== answer || new Set(options).size !== 4 || ids.has(id)) fail(400,`Revisa la fila ${index+1} del Excel.`);
    ids.add(id);
    records.push({external_id:id,category,skill,difficulty,prompt,options,answer:correct,explanation:explanation || ""});
  }
  if (!records.length || records.length > 5000) fail(400,"El archivo debe contener entre 1 y 5000 preguntas.");
  const rows = await select(`INSERT INTO enigcode_questions (external_id,category,skill,difficulty,prompt,options,answer,explanation)
    SELECT external_id,category,skill,difficulty,prompt,options,answer,explanation
    FROM jsonb_to_recordset($1::jsonb) AS t(external_id text,category text,skill text,difficulty text,prompt text,options jsonb,answer smallint,explanation text)
    ON CONFLICT (external_id,prompt) DO NOTHING RETURNING id`,[JSON.stringify(records)]);
  res.json({ added:rows.length, skipped:records.length-rows.length });
}));

api.patch("/bank/:id",verifyJWT,admin,handle(async (req,res) => {
  if (!/^\d{1,18}$/.test(req.params.id) || typeof req.body.active !== "boolean") fail(400,"Acción inválida.");
  await db.query("UPDATE enigcode_questions SET active=$2 WHERE id=$1",{bind:[req.params.id,req.body.active]});
  res.sendStatus(204);
}));

module.exports = router;
