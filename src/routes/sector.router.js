const { paymentAccess: permissionAccess } = require('../security/paymentAccess');
const verifyJWT = require('../utils/verifyJWT');
const { getAll, create, getOne, remove, update } = require('../controllers/sector.controllers');
const express = require('express');

const sectorRouter = express.Router();
const manageSettings = permissionAccess("settings.manage");

sectorRouter.route('/sector')
    .get(getAll)
    .post(verifyJWT, manageSettings, create);

sectorRouter.route('/sector/:id')
    .get(getOne)
    .delete(verifyJWT, manageSettings, remove)
    .put(verifyJWT, manageSettings, update);

module.exports = sectorRouter;