const express = require("express");
const multer = require("multer");
const { randomUUID } = require("node:crypto");
const { createReadStream } = require("node:fs");
const fs = require("node:fs/promises");
const path = require("node:path");
const { pipeline } = require("node:stream/promises");
const jwt = require("jsonwebtoken");
const db = require("../utils/connection");
const verifyJWT = require("../utils/verifyJWT");
const { hasEffectivePermission, paymentAccess } = require("../security/paymentAccess");

const router = express.Router();
const directory = path.resolve(__dirname, "../../private_storage/arkanum");
const scope = "arkanum.manage";
const audience = "idrmind:arkanum-receipt";
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const query = async (sql, replacements = {}) => (await db.query(sql, { replacements }))[0];
const filePath = storageKey => path.join(directory, storageKey + ".pdf");
const handle = handler => (req, res, next) => Promise.resolve(handler(req, res)).catch(next);
const error = (res, status, code) => res.status(status).json({ code });
const upload = multer({
  storage: multer.diskStorage({
    destination(_req, _file, callback) {
      fs.mkdir(directory, { recursive: true, mode: 0o700 }).then(() => callback(null, directory), callback);
    },
    filename(_req, _file, callback) { callback(null, randomUUID() + ".pdf"); },
  }),
  limits: { files: 1, fields: 0, parts: 2 },
}).single("book");

router.use("/arkanum", verifyJWT, (_req, res, next) => {
  res.set("Cache-Control", "private, no-store, no-transform");
  next();
});

router.get("/arkanum/books", handle(async (req, res) => {
  const canManage = await hasEffectivePermission(req.user, scope);
  const stats = canManage ? `, (SELECT count(*)::int FROM arkanum_book_activity a WHERE a.book_id = b.id AND a.action = 'view') AS readers,
    (SELECT count(*)::int FROM arkanum_book_activity a WHERE a.book_id = b.id AND a.action = 'download') AS downloads` : "";
  const books = await query(`SELECT b.id, b.title, b.bytes::double precision AS bytes ${stats} FROM arkanum_books b ORDER BY lower(b.title), b.id`);
  res.json({ books, canManage });
}));

router.put("/arkanum/books/:id", paymentAccess(scope), (req, res, next) => {
  if (!uuid.test(req.params.id)) return error(res, 400, "invalid");
  upload(req, res, err => {
    if (err instanceof multer.MulterError) return error(res, 400, "invalid");
    return next(err);
  });
}, handle(async (req, res) => {
  const file = req.file;
  if (!file) return error(res, 400, "invalid");
  let keep = false;
  try {
    let originalName;
    try { originalName = decodeURIComponent(file.originalname); } catch { return error(res, 400, "invalid-pdf"); }
    const title = path.basename(originalName.replace(/\\/g, "/")).replace(/\.pdf$/i, "")
      .replace(/[\u0000-\u001f\u007f]/g, "").trim().slice(0, 180);
    if (!title || !/\.pdf$/i.test(originalName)) return error(res, 400, "invalid-pdf");
    const document = await fs.open(file.path, "r");
    try {
      const header = Buffer.alloc(8);
      const trailer = Buffer.alloc(Math.min(file.size, 4096));
      await document.read(header, 0, header.length, 0);
      await document.read(trailer, 0, trailer.length, file.size - trailer.length);
      if (!/^%PDF-\d\.\d/.test(header.toString("ascii")) || !trailer.includes("%%EOF")) {
        return error(res, 400, "invalid-pdf");
      }
    } finally {
      await document.close();
    }
    const [book] = await query(`INSERT INTO arkanum_books (id, title, storage_key, bytes, uploaded_by)
      VALUES (:id, :title, :key, :bytes, :user) ON CONFLICT (id) DO NOTHING RETURNING id`, {
      id: req.params.id, title, key: path.parse(file.filename).name, bytes: file.size, user: req.user.id,
    });
    keep = Boolean(book);
    if (!keep) {
      const [existing] = await query("SELECT id FROM arkanum_books WHERE id = :id AND uploaded_by = :user", { id: req.params.id, user: req.user.id });
      if (!existing) return error(res, 409, "invalid");
    }
    return res.sendStatus(keep ? 201 : 204);
  } finally {
    if (!keep) await fs.unlink(file.path).catch(() => {});
  }
}));

router.get("/arkanum/books/:id/content/:action", handle(async (req, res) => {
  const { id, action } = req.params;
  if (!uuid.test(id) || !["view", "download"].includes(action)) return error(res, 404, "missing");
  const [book] = await query("SELECT title, storage_key, bytes FROM arkanum_books WHERE id = :id", { id });
  if (!book) return error(res, 404, "missing");
  const filename = filePath(book.storage_key);
  let file;
  try { file = await fs.stat(filename); } catch (err) {
    if (err.code === "ENOENT") return error(res, 404, "missing");
    throw err;
  }
  if (!file.isFile() || String(file.size) !== String(book.bytes)) return error(res, 404, "missing");
  const receipt = jwt.sign({ book: id, action }, process.env.TOKEN_SECRET, {
    algorithm: "HS256", audience, subject: req.user.id, expiresIn: "1h",
  });
  if (action === "download") res.attachment(book.title + ".pdf");
  res.set({
    "Content-Type": "application/pdf", "Content-Length": String(file.size),
    "X-Arkanum-Receipt": receipt, "X-Content-Type-Options": "nosniff",
  });
  res.append("Access-Control-Expose-Headers", "X-Arkanum-Receipt");
  try { await pipeline(createReadStream(filename), res); } catch (err) {
    if (!res.destroyed) throw err;
  }
}));

router.post("/arkanum/activity", handle(async (req, res) => {
  let claims;
  try {
    claims = jwt.verify(req.body?.receipt, process.env.TOKEN_SECRET, {
      audience, subject: req.user.id, algorithms: ["HS256"],
    });
  } catch { return error(res, 400, "invalid"); }
  await query(`INSERT INTO arkanum_book_activity (book_id, user_id, action)
    SELECT id, :user, :action FROM arkanum_books WHERE id = :id ON CONFLICT DO NOTHING`, {
    id: claims.book, user: req.user.id, action: claims.action,
  });
  res.sendStatus(204);
}));

router.delete("/arkanum/books/:id", paymentAccess(scope), handle(async (req, res) => {
  if (!uuid.test(req.params.id)) return error(res, 404, "missing");
  const [book] = await query("SELECT storage_key FROM arkanum_books WHERE id = :id", { id: req.params.id });
  if (!book) return error(res, 404, "missing");
  await fs.unlink(filePath(book.storage_key)).catch(err => {
    if (err.code !== "ENOENT") throw err;
  });
  await query("DELETE FROM arkanum_books WHERE id = :id", { id: req.params.id });
  res.sendStatus(204);
}));

module.exports = router;
