const { paymentAccess: requirePermission } = require('../security/paymentAccess');
const {
  getAll,
  getPublicByEmpresa,
  create,
  getOne,
  remove,
  update,
} = require(
  "../controllers/empresaSeccion.controller"
);

const express = require("express");

const verifyJWT = require(
  "../utils/verifyJWT"
);

const empresaSeccionRouter =
  express.Router();

/* =========================================
   RUTA PÚBLICA
   SOLO SECCIONES ACTIVAS DE UNA EMPRESA
========================================= */

empresaSeccionRouter
  .route(
    "/empresa-secciones/public"
  )
  .get(getPublicByEmpresa);

/* =========================================
   RUTAS ADMINISTRATIVAS
========================================= */

empresaSeccionRouter
  .route("/empresa-secciones")
  .get(
    verifyJWT,
    requirePermission("organizations.read"),
    getAll
  )
  .post(
    verifyJWT,
    requirePermission("organizations.manage"),
    create
  );

empresaSeccionRouter
  .route(
    "/empresa-secciones/:id"
  )
  .get(
    verifyJWT,
    requirePermission("organizations.read"),
    getOne
  )
  .delete(
    verifyJWT,
    requirePermission("organizations.manage"),
    remove
  )
  .put(
    verifyJWT,
    requirePermission("organizations.manage"),
    update
  );

module.exports =
  empresaSeccionRouter;