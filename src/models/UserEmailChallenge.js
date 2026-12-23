const { DataTypes: D } = require("sequelize");
const db = require("../utils/connection");

module.exports = db.define("userEmailChallenge", {
  id: { type: D.UUID, primaryKey: true },
  userId: { type: D.UUID, allowNull: false },
  sessionId: D.UUID,
  purpose: { type: D.TEXT, allowNull: false },
  codeDigest: { type: D.STRING(64), allowNull: false },
  accountDigest: { type: D.STRING(64), allowNull: false },
  pendingPassword: D.STRING,
  attempts: { type: D.INTEGER, allowNull: false, defaultValue: 0 },
  expiresAt: { type: D.DATE, allowNull: false },
  usedAt: D.DATE,
}, { tableName: "user_email_challenges" });
