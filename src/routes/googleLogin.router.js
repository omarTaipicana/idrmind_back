const express = require("express");
const { randomBytes } = require("node:crypto");
const { Op } = require("sequelize");
const db = require("../utils/connection");
const { allowedOrigins } = require("../utils/securityOrigins");
const { clientId, hash, verifyCredential, fail } = require("../services/google/verify");
const { GoogleChallenge, GoogleIdentity } = require("../models/GoogleIdentity");
const User = require("../models/User");
const verifyJWT = require("../utils/verifyJWT");
const security = require("../services/emailChallenge.service");

const router = express.Router();
const attempts = new Map();
const windowMs = 60_000;
const sweep = setInterval(() => {
  const now = Date.now();
  for (const [key, attempt] of attempts) {
    if (attempt.until <= now) attempts.delete(key);
  }
}, windowMs);
sweep.unref();

function endpoint(handler) {
  return async (req, res, next) => {
    res.set("Cache-Control", "no-store");
    try {
      clientId();
      if (!allowedOrigins.includes(req.get("origin")) || !req.is("application/json")) {
        fail("Abre el acceso con Google desde iDr.Mind.", 403);
      }
      const key = req.user?.id || req.ip;
      const now = Date.now();
      let attempt = attempts.get(key);
      if (!attempt || attempt.until <= now) {
        attempt = { count: 0, until: now + windowMs };
        attempts.set(key, attempt);
      }
      if (++attempt.count > 120) fail("Demasiados intentos. Espera un minuto.", 429);
      res.json(await handler(req));
    } catch (error) {
      if (error.name === "SequelizeUniqueConstraintError") {
        return res.status(409).json({ message: "La cuenta de Google o la cuenta de iDr.Mind ya está vinculada." });
      }
      if ([400, 401, 403, 409, 429, 503].includes(error.status)) {
        return res.status(error.status).json({ message: error.message });
      }
      next(error);
    }
  };
}

function challenge(purpose) {
  return endpoint(async req => {
    await GoogleChallenge.destroy({ where: { expiresAt: { [Op.lt]: new Date() } } });
    const nonce = randomBytes(32).toString("base64url");
    const row = await GoogleChallenge.create({
      nonceHash: hash(nonce),
      purpose,
      userId: req.user?.id || null,
      sessionId: req.sessionId || null,
      expiresAt: new Date(Date.now() + 5 * windowMs),
    });
    return { challengeId: row.id, nonce, clientId: clientId() };
  });
}

function checkChallenge(row, purpose, req) {
  if (!row || row.usedAt || row.expiresAt <= new Date() || row.purpose !== purpose ||
      (purpose === "link" && (row.userId !== req.user.id || row.sessionId !== req.sessionId))) {
    fail("El intento de Google expiró o ya se utilizó. Vuelve a intentarlo.");
  }
}

function complete(purpose) {
  return endpoint(async req => {
    const { challengeId, credential } = req.body;
    if (typeof challengeId !== "string" || !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(challengeId)) {
      fail("El intento de Google no es válido.", 400);
    }
    const row = await GoogleChallenge.findByPk(challengeId);
    checkChallenge(row, purpose, req);
    const identity = await verifyCredential(credential, row.nonceHash);
    const result = await db.transaction(async transaction => {
      const locked = await GoogleChallenge.findByPk(challengeId, { transaction, lock: transaction.LOCK.UPDATE });
      checkChallenge(locked, purpose, req);
      await locked.update({ usedAt: new Date() }, { transaction });

      const linked = await GoogleIdentity.findOne({ where: { subject: identity.sub }, transaction });
      if (purpose === "login") {
        if (!linked) return { unlinked: true };
        const user = await User.findByPk(linked.userId, { transaction, lock: transaction.LOCK.UPDATE });
        if (!user?.isVerified) return { forbidden: true };
        return security.afterLogin(user, transaction);
      }

      const user = await User.findByPk(req.user.id, { transaction, lock: transaction.LOCK.UPDATE });
      if (!user?.isVerified) return { forbidden: true };
      if (user.email.toLowerCase() !== identity.email.trim().toLowerCase()) return { differentEmail: true };
      const own = await GoogleIdentity.findOne({ where: { userId: user.id }, transaction });
      if ((own && own.subject !== identity.sub) || (linked && linked.userId !== user.id)) {
        return { differentAccount: true };
      }
      if (!own) await GoogleIdentity.create({ userId: user.id, subject: identity.sub }, { transaction });
      return { linked: true };
    });
    if (result.unlinked) fail("Ingresa con tu contraseña y vincula Google desde Mi perfil.", 409);
    if (result.forbidden) fail("La cuenta de iDr.Mind no está habilitada.", 403);
    if (result.differentEmail) fail("Selecciona la cuenta de Google con el mismo correo de iDr.Mind.", 409);
    if (result.differentAccount) fail("Ya existe una vinculación con otra cuenta.", 409);
    const response = await security.deliver(result);
    if (response.status) fail(response.message, response.status);
    return response;
  });
}

router.post("/users/google/login/challenge", challenge("login"));
router.post("/users/google/login", complete("login"));
router.get("/users/google/status", verifyJWT, async (req, res, next) => {
  res.set("Cache-Control", "no-store");
  try {
    const linked = await GoogleIdentity.count({ where: { userId: req.user.id } });
    return res.json({ linked: linked > 0 });
  } catch (error) {
    return next(error);
  }
});
router.post("/users/google/link/challenge", verifyJWT, challenge("link"));
router.post("/users/google/link", verifyJWT, complete("link"));
module.exports = router;
