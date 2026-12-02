const {paymentAccess: permissionAccess} = require('../security/paymentAccess');
const express = require("express");

const router =
  express.Router();

const verifyJWT =
  require("../utils/verifyJWT");

const {
  getCompanyAccessStatus,
  sendCompanyAccessEmail,
  setCompanyAccessActive,
  getCompanyResultsPdfAdmin,
} = require(
  "../controllers/psychometricCompanyAccess.controllers"
);

/* =========================================================
   ADMIN
========================================================= */

router.get(
  "/organizations/:empresaId/pdf",
  verifyJWT,
  permissionAccess("psychometric.read"), getCompanyResultsPdfAdmin,
);

router.get(
  "/organizations/:empresaId/access",
  verifyJWT,
  permissionAccess("psychometric.read"), getCompanyAccessStatus,
);

router.post(
  "/organizations/:empresaId/access/send",
  verifyJWT,
  permissionAccess("psychometric.manage"), sendCompanyAccessEmail,
);

router.patch(
  "/organizations/:empresaId/access",
  verifyJWT,
  permissionAccess("psychometric.manage"), setCompanyAccessActive,
);

module.exports =
  router;
