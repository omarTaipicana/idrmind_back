const { paymentAccess: permissionAccess } = require('../security/paymentAccess');
const { getAll, create, getOne, remove, update } = require('../controllers/senplades.controllers');
const express = require('express');
const verifyJWT = require('../utils/verifyJWT');

const senpladesRouter = express.Router();
const manageSettings = permissionAccess("settings.manage");

senpladesRouter.route('/senplades')
    .get(verifyJWT, getAll)
    .post(verifyJWT, manageSettings, create);

senpladesRouter.route('/senplades/:id')
    .get(verifyJWT,getOne)
    .delete(verifyJWT, manageSettings, remove)
    .put(verifyJWT, manageSettings, update);

module.exports = senpladesRouter;