const {paymentAccess: permissionAccess} = require('../security/paymentAccess');
const express = require(
  "express"
);

const router =
  express.Router();

/* =========================================================
   CONTROLADORES
========================================================= */

const {
  getPsychometricDashboardSummary,

  getPsychometricDashboardAnalytics,

  getPsychometricDashboardFilters,

  getPsychometricDashboardOrganizations,

  getPsychometricDashboardParticipants,

  getPsychometricDashboardParticipantDetail,

  updatePsychometricDashboardParticipantOrganization,

  getPsychometricDashboardOrganizationPdfPreview,
} = require(
  "../controllers/psychometricDashboard.controllers"
);

/* =========================================================
   MIDDLEWARES
========================================================= */

const verifyJWT = require(
  "../utils/verifyJWT"
);
const { requestDeletion, confirmDeletion } = require("../controllers/psychometricDeletion.controllers");
router.post("/participants/:evaluationId/delete-code", verifyJWT, permissionAccess("psychometric.manage"), requestDeletion);
router.post("/participants/:evaluationId/confirm-delete", verifyJWT, permissionAccess("psychometric.manage"), confirmDeletion);

/* =========================================================
   RESUMEN GENERAL

   GET /psychometric/dashboard/summary
========================================================= */

router.get(
  "/summary",

  verifyJWT,

  permissionAccess("psychometric.read"), getPsychometricDashboardSummary
);

/* =========================================================
   ANALÍTICA PSICOMÉTRICA

   GET /psychometric/dashboard/analytics
========================================================= */

router.get(
  "/analytics",

  verifyJWT,

  permissionAccess("psychometric.read"), getPsychometricDashboardAnalytics
);

/* =========================================================
   OPCIONES PARA FILTROS

   GET /psychometric/dashboard/filters
========================================================= */

router.get(
  "/filters",

  verifyJWT,

  permissionAccess("psychometric.read"), getPsychometricDashboardFilters
);

/* =========================================================
   EMPRESAS Y SECCIONES

   GET /psychometric/dashboard/organizations
========================================================= */

router.get(
  "/organizations",

  verifyJWT,

  permissionAccess("psychometric.read"), getPsychometricDashboardOrganizations
);

/* =========================================================
   PREVIEW PDF EMPRESARIAL

   IMPORTANTE:
   Debe declararse antes de cualquier ruta dinámica
   que pudiera interceptar "organizations/:empresaId".

   GET
   /psychometric/dashboard/organizations/:empresaId/pdf-preview
========================================================= */

router.get(
  "/organizations/:empresaId/pdf-preview",

  verifyJWT,

  permissionAccess("psychometric.read"), getPsychometricDashboardOrganizationPdfPreview
);

/* =========================================================
   LISTADO DE PARTICIPANTES

   GET /psychometric/dashboard/participants
========================================================= */

router.get(
  "/participants",

  verifyJWT,

  permissionAccess("psychometric.read"), getPsychometricDashboardParticipants
);

/* =========================================================
   VINCULAR EMPRESA Y SECCIÓN A UNA EVALUACIÓN

   PUT /psychometric/dashboard/participants/:evaluationId/organization

   Body:
   {
     "empresaId": "uuid",
     "seccionId": "uuid"
   }
========================================================= */

router.put(
  "/participants/:evaluationId/organization",

  verifyJWT,

  permissionAccess("psychometric.manage"), updatePsychometricDashboardParticipantOrganization
);

/* =========================================================
   DETALLE DE PARTICIPANTE / EVALUACIÓN

   IMPORTANTE:
   Debe ir después de "/participants".
========================================================= */

router.get(
  "/participants/:evaluationId",

  verifyJWT,

  permissionAccess("psychometric.read"), getPsychometricDashboardParticipantDetail
);

/* =========================================================
   EXPORT
========================================================= */

module.exports =
  router;
