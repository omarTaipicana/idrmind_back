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

const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const query = async (sql, replacements = {}) => (await db.query(sql, { replacements }))[0];
const handle = handler => (req, res, next) => Promise.resolve(handler(req, res)).catch(next);
const error = (res, status, code) => res.status(status).json({ code });
function libraryRouter(library) {
  const router = express.Router();
  const directory = path.resolve(__dirname, "../../private_storage", library);
  const scope = library + ".manage";
  const audience = "idrmind:" + library + "-receipt";
  const prefix = "/" + library;
  const filePath = storageKey => path.join(directory, storageKey + ".pdf");
  const upload = multer({
    storage: multer.diskStorage({
      destination(_req, _file, callback) {
        fs.mkdir(directory, { recursive: true, mode: 0o700 }).then(() => callback(null, directory), callback);
      },
      filename(_req, _file, callback) { callback(null, randomUUID() + ".pdf"); },
    }),
    limits: { files: 1, fields: library === "couch" ? 1 : 0, parts: 3, fieldSize: 450000 },
  }).single("book");

  router.use(prefix, verifyJWT, (_req, res, next) => {
    res.set("Cache-Control", "private, no-store, no-transform");
    next();
  });

  router.get(prefix + "/books", handle(async (req, res) => {
    const canManage = await hasEffectivePermission(req.user, scope);
    const stats = canManage ? `, (SELECT count(*)::int FROM arkanum_book_activity a WHERE a.book_id = b.id AND a.action = 'view') AS readers,
      (SELECT count(*)::int FROM arkanum_book_activity a WHERE a.book_id = b.id AND a.action = 'download') AS downloads` : "";
    const books = await query(`SELECT b.id, b.title, b.bytes::double precision AS bytes ${stats}${library === "couch" ? ", b.cover IS NOT NULL AS has_cover" : ""} FROM arkanum_books b WHERE library = :library ORDER BY lower(b.title), b.id`, {library});
    res.json({ books, canManage });
  }));

  router.put(prefix + "/books/:id", paymentAccess(scope), (req, res, next) => {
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
      const cover = req.body?.cover || null;
      if (cover && (library !== "couch" || typeof cover !== "string" || !/^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/.test(cover))) {
        return error(res, 400, "invalid");
      }
      const [book] = await query(`INSERT INTO arkanum_books (id, title, storage_key, bytes, uploaded_by, library, cover)
        VALUES (:id, :title, :key, :bytes, :user, :library, :cover) ON CONFLICT (id) DO NOTHING RETURNING id`, {
        id: req.params.id, title, key: path.parse(file.filename).name, bytes: file.size, user: req.user.id, library, cover,
      });
      keep = Boolean(book);
      if (!keep) {
        const [existing] = await query("SELECT id FROM arkanum_books WHERE id = :id AND library = :library AND uploaded_by = :user", { id: req.params.id, user: req.user.id, library });
        if (!existing) return error(res, 409, "invalid");
      }
      return res.sendStatus(keep ? 201 : 204);
    } finally {
      if (!keep) await fs.unlink(file.path).catch(() => {});
    }
  }));

  if (library === "couch") router.get(prefix + "/books/:id/cover", handle(async (req, res) => {
    const { id } = req.params;
    if (!uuid.test(id)) return error(res, 404, "missing");
    const [book] = await query("SELECT cover FROM arkanum_books WHERE id = :id AND library = :library", {id, library});
    if (!book?.cover) return error(res, 404, "missing");
    res.type("jpeg").send(Buffer.from(book.cover.split(",")[1], "base64"));
  }));

  router.get(prefix + "/books/:id/content/:action", handle(async (req, res) => {
    const { id, action } = req.params;
    if (!uuid.test(id) || !["view", "download"].includes(action)) return error(res, 404, "missing");
    const [book] = await query("SELECT title, storage_key, bytes FROM arkanum_books WHERE id = :id AND library = :library", { id, library });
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

  router.post(prefix + "/activity", handle(async (req, res) => {
    let claims;
    try {
      claims = jwt.verify(req.body?.receipt, process.env.TOKEN_SECRET, {
        audience, subject: req.user.id, algorithms: ["HS256"],
      });
    } catch { return error(res, 400, "invalid"); }
    await query(`INSERT INTO arkanum_book_activity (book_id, user_id, action)
      SELECT id, :user, :action FROM arkanum_books WHERE id = :id AND library = :library ON CONFLICT DO NOTHING`, {
      id: claims.book, user: req.user.id, action: claims.action, library,
    });
    res.sendStatus(204);
  }));

  router.delete(prefix + "/books/:id", paymentAccess(scope), handle(async (req, res) => {
    if (!uuid.test(req.params.id)) return error(res, 404, "missing");
    const [book] = await query("SELECT storage_key FROM arkanum_books WHERE id = :id AND library = :library", { id: req.params.id, library });
    if (!book) return error(res, 404, "missing");
    await fs.unlink(filePath(book.storage_key)).catch(err => {
      if (err.code !== "ENOENT") throw err;
    });
    await query("DELETE FROM arkanum_books WHERE id = :id AND library = :library", { id: req.params.id, library });
    res.sendStatus(204);
  }));

  return router;
}

const routes = express.Router();
routes.use(libraryRouter("arkanum"));
routes.use(libraryRouter("couch"));
module.exports = routes;
