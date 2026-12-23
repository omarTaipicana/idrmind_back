const {
  DataTypes: D
} = require('sequelize');
const db = require('../utils/connection');
const GoogleIdentity = db.define('googleIdentity', {
  id: {
    type: D.UUID,
    defaultValue: D.UUIDV4,
    primaryKey: true
  },
  userId: {
    type: D.UUID,
    allowNull: false,
    unique: true,
    references: {
      model: 'users',
      key: 'id'
    }
  },
  subject: {
    type: D.STRING(255),
    allowNull: false,
    unique: true
  }
}, {
  tableName: 'google_identities'
});
const GoogleChallenge = db.define('googleChallenge', {
  id: {
    type: D.UUID,
    defaultValue: D.UUIDV4,
    primaryKey: true
  },
  nonceHash: {
    type: D.STRING(64),
    allowNull: false
  },
  purpose: {
    type: D.STRING(10),
    allowNull: false
  },
  userId: {
    type: D.UUID
  },
  sessionId: {
    type: D.UUID
  },
  expiresAt: {
    type: D.DATE,
    allowNull: false
  },
  usedAt: {
    type: D.DATE
  }
}, {
  tableName: 'google_challenges',
  indexes: [{
    fields: ['expiresAt']
  }]
});
module.exports = {
  GoogleIdentity,
  GoogleChallenge
};
