const { Sequelize } = require('sequelize');
require('dotenv').config();
const { isLocal, validateDatabase } = require('./environment');
const raw = process.env.DATABASEM_URL;
module.exports = isLocal() && !raw ? {
  disabled: true,
  async query() { throw new Error('Moodle SQL deshabilitado: configura una copia local idrmind_moodle_dev'); }
} : new Sequelize(validateDatabase(raw, 'DATABASEM_URL', 'idrmind_moodle_dev'));
