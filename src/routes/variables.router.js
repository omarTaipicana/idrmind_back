const {paymentAccess: permissionAccess} = require('../security/paymentAccess');
const verifyJWT = require('../utils/verifyJWT');
const { getAll, create, getOne, remove, update } = require('../controllers/variables.controllers');
const express = require('express');

const variablesRouter = express.Router();

variablesRouter.route('/variables')
    .get(getAll)
    .post(verifyJWT, permissionAccess("settings.manage"), create);

variablesRouter.route('/variables/:id')
    .get(getOne)
    .delete(verifyJWT, permissionAccess("settings.manage"), remove)
    .put(verifyJWT, permissionAccess("settings.manage"), update);

module.exports = variablesRouter;