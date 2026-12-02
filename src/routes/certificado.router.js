const {paymentAccess: permissionAccess} = require('../security/paymentAccess');
const authz = require('../utils/legacyAuthorization');
const { getAll, create, getOne, remove, update } = require('../controllers/certificado.controllers');
const express = require('express');
const verifyJWT = require("../utils/verifyJWT")


const certificadoRouter = express.Router();

certificadoRouter.route('/certificados')
    .get(verifyJWT, permissionAccess("certificates.read"), getAll)
    .post(verifyJWT, permissionAccess("certificates.create"), create);

certificadoRouter.route('/certificados/:id')
    .get(verifyJWT, permissionAccess("certificates.read"), getOne)
    .delete(verifyJWT, permissionAccess("certificates.delete"), remove)
    .put(verifyJWT, permissionAccess("certificates.update"), update);

module.exports = certificadoRouter;