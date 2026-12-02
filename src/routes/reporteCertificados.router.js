const {paymentAccess: permissionAccess} = require('../security/paymentAccess');
const { getAll, create, getOne, remove, update } = require('../controllers/reporteCertificados.controllers');
const express = require('express');
const verifyJWT = require("../utils/verifyJWT")


const reporteRouter = express.Router();

reporteRouter.route('/reporte')
    .get(verifyJWT, permissionAccess("reports.read"), getAll)
    .post(verifyJWT, permissionAccess("reports.manage"), create);

reporteRouter.route('/reporte/:id')
    .get(verifyJWT, permissionAccess("reports.read"), getOne)
    .delete(verifyJWT, permissionAccess("reports.manage"), remove)
    .put(verifyJWT, permissionAccess("reports.manage"), update);

module.exports = reporteRouter;