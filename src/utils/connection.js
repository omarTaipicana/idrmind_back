const { Sequelize } = require('sequelize');
require('dotenv').config();

const sequelize = new Sequelize(require('./environment').validateDatabase(process.env.DATABASE_URL, 'DATABASE_URL', 'idrmind_dev'), { logging: false })

module.exports = sequelize;