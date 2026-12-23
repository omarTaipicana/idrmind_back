const { createHmac, randomInt, randomUUID, timingSafeEqual } = require("node:crypto");
const { Op } = require("sequelize");
const db = require("../utils/connection");
const User = require("../models/User");
const UserSession = require("../models/UserSession");
const Challenge = require("../models/UserEmailChallenge");
const { issueToken, isSuperAdmin } = require("../utils/sessionSecurity");
const sendEmail = require("../utils/sendEmail");
const codeMail = require("./securityEmail");

const lifetime = 10 * 60_000;
const titles = {
  login: "Código de acceso",
  enable: "Activar doble factor",
  disable: "Desactivar doble factor",
  password: "Confirmar cambio de contraseña",
};
const digest = value => createHmac("sha256", process.env.TOKEN_SECRET).update(JSON.stringify(value)).digest("hex");
const accountDigest = user => digest(["account", user.email, user.password, user.twoFactorEnabled]);

function invalid(status, message) {
  return { status, message };
}
function lock(transaction) {
  return { transaction, lock: transaction.LOCK.UPDATE };
}

async function createChallenge(user, purpose, sessionId, pendingPassword, transaction) {
  const now = new Date();
  const latest = await Challenge.findOne({
    where: { userId: user.id, purpose, createdAt: { [Op.gte]: new Date(now - 45_000) } },
    transaction,
  });
  const count = await Challenge.count({
    where: { userId: user.id, purpose, createdAt: { [Op.gte]: new Date(now - lifetime) } },
    transaction,
  });
  if (latest || count >= 5) return invalid(429, "Ya se solicitó un código recientemente. Intenta en unos minutos.");

  const id = randomUUID();
  const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
  await Challenge.update({ usedAt: now, pendingPassword: null }, {
    where: { userId: user.id, purpose, sessionId, usedAt: null },
    transaction,
  });
  await Challenge.create({
    id, userId: user.id, purpose, sessionId, pendingPassword,
    codeDigest: digest(["code", id, code]),
    accountDigest: accountDigest(user), expiresAt: new Date(+now + lifetime),
  }, { transaction });
  return { delivery: { id, to: user.email, firstName: user.firstName, code, purpose } };
}

async function deliver(result) {
  if (!result.delivery) return result;
  const { id, to, firstName, code, purpose } = result.delivery;
  try {
    const sent = await sendEmail({ to, ...codeMail(titles[purpose], { firstName, code }) });
    if (sent?.simulated) throw new Error("SMTP no disponible en modo local");
  } catch {
    await Challenge.update({ usedAt: new Date(), pendingPassword: null }, { where: { id } });
    return invalid(503, "No se pudo enviar el código de verificación. Inténtalo nuevamente.");
  }
  return { challengeId: id, expiresInMinutes: 10, ...(purpose === "login" && { requiresTwoFactor: true }) };
}

async function issueSession(user, transaction) {
  const session = await UserSession.create({ userId: user.id, lastActivityAt: new Date() }, { transaction });
  return { token: issueToken(user, session), isSuperAdmin: isSuperAdmin(user) };
}

async function afterLogin(user, transaction) {
  return user.twoFactorEnabled
    ? createChallenge(user, "login", null, null, transaction)
    : issueSession(user, transaction);
}

async function startProfile(userId, sessionId, purpose, authorize) {
  const result = await db.transaction(async transaction => {
    const user = await User.findByPk(userId, lock(transaction));
    if (!user?.isVerified) return invalid(403, "La cuenta no está verificada.");
    if ((purpose === "enable" && user.twoFactorEnabled) || (purpose === "disable" && !user.twoFactorEnabled)) {
      return invalid(409, "El estado del doble factor ya cambió. Actualiza el perfil.");
    }
    const outcome = await authorize(user);
    if (outcome.status) return outcome;
    return createChallenge(user, purpose, sessionId, outcome.passwordHash || null, transaction);
  });
  return deliver(result);
}

async function confirm({ id, code, userId, sessionId }) {
  const bad = invalid(401, "El código no es válido, expiró o alcanzó el límite de intentos.");
  if (typeof id !== "string" || !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id) ||
      typeof code !== "string" || !/^\d{6}$/.test(code)) return bad;
  const initial = await Challenge.findByPk(id);
  if (!initial || (userId ? initial.userId !== userId || initial.sessionId !== sessionId : initial.purpose !== "login")) return bad;

  return db.transaction(async transaction => {
    const user = await User.findByPk(initial.userId, lock(transaction));
    const row = await Challenge.findByPk(id, lock(transaction));
    if (!user?.isVerified || !row || row.usedAt || row.expiresAt <= new Date() ||
        row.attempts >= 5 || row.accountDigest !== accountDigest(user)) return bad;
    if (!timingSafeEqual(Buffer.from(row.codeDigest, "hex"), Buffer.from(digest(["code", id, code]), "hex"))) {
      const attempts = row.attempts + 1;
      await row.update({
        attempts, ...(attempts === 5 && { usedAt: new Date(), pendingPassword: null }),
      }, { transaction });
      return bad;
    }
    const password = row.pendingPassword;
    await row.update({ usedAt: new Date(), pendingPassword: null }, { transaction });
    if (row.purpose === "login") return issueSession(user, transaction);
    if (row.purpose === "password") {
      if (!password) return bad;
      await user.update({ password }, { transaction });
      await UserSession.update({ revokedAt: new Date() }, {
        where: { userId, id: { [Op.ne]: sessionId }, revokedAt: null }, transaction,
      });
      return { passwordChanged: true };
    }
    const twoFactorEnabled = row.purpose === "enable";
    await user.update({ twoFactorEnabled }, { transaction });
    return { twoFactorEnabled };
  });
}

module.exports = { afterLogin, confirm, deliver, invalid, startProfile };
