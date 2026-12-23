const router = require("express").Router();
const bcrypt = require("bcrypt");
const verifyJWT = require("../utils/verifyJWT");
const wrap = require("../utils/catchError");
const { confirm, invalid, startProfile } = require("../services/emailChallenge.service");

const respond = (res, result) => result.status
  ? res.status(result.status).json({ message: result.message })
  : res.json(result);

router.post("/users/security/login/confirm", wrap(async (req, res) => {
  res.set("Cache-Control", "no-store");
  return respond(res, await confirm({ id: req.body.challengeId, code: req.body.code }));
}));

router.post("/users/security/challenge", verifyJWT, wrap(async (req, res) => {
  res.set("Cache-Control", "no-store");
  const { purpose, currentPassword, newPassword } = req.body;
  if (!["enable", "disable", "password"].includes(purpose)) return respond(res, invalid(400, "Operación inválida."));
  return respond(res, await startProfile(req.user.id, req.sessionId, purpose, async user => {
    if (purpose !== "password") return {};
    if (typeof newPassword !== "string" || newPassword.length < 8 || Buffer.byteLength(newPassword) > 72) {
      return invalid(400, "La nueva contraseña debe tener al menos 8 caracteres y hasta 72 bytes.");
    }
    if (!user.password || typeof currentPassword !== "string" || currentPassword.length > 1024 ||
        !(await bcrypt.compare(currentPassword, user.password))) {
      return invalid(400, "La contraseña actual es incorrecta.");
    }
    if (await bcrypt.compare(newPassword, user.password)) return invalid(400, "Elige una contraseña diferente.");
    return { passwordHash: await bcrypt.hash(newPassword, 12) };
  }));
}));

router.post("/users/security/confirm", verifyJWT, wrap(async (req, res) => {
  res.set("Cache-Control", "no-store");
  return respond(res, await confirm({
    id: req.body.challengeId, code: req.body.code, userId: req.user.id, sessionId: req.sessionId,
  }));
}));
module.exports = router;
