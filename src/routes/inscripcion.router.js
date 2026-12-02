const {paymentAccess: permissionAccess} = require('../security/paymentAccess');
const authz = require('../utils/legacyAuthorization');
const { getAll, getDashboardInscripciones, getDashboardObservaciones, validateUser, create, getOne, remove, update } = require('../controllers/inscripcion.controllers');
const express = require('express');
const verifyJWT = require("../utils/verifyJWT")


const inscripcionRouter = express.Router();

inscripcionRouter.route('/inscripcion')
    .get(verifyJWT, permissionAccess("enrollments.read"), getAll)
    .post(create);

inscripcionRouter.route('/inscripcion_dashboard')
    .get(verifyJWT, permissionAccess("enrollments.read"), getDashboardInscripciones)

inscripcionRouter.route('/inscripcion_dashboard_observacion')
    .get(verifyJWT, permissionAccess("enrollments.read"), getDashboardObservaciones)

inscripcionRouter.route('/validate')
    .post(validateUser);

inscripcionRouter.route('/inscripcion/:id')
    .get(verifyJWT, permissionAccess("enrollments.read"), getOne)
    .delete(verifyJWT, permissionAccess("enrollments.delete"), remove)
    .put(verifyJWT, permissionAccess("enrollments.update"), update);

module.exports = inscripcionRouter;