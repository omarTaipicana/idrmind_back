const express = require("express");

const userRouter = require("./user.router");

const senpladesRouter = require("./senplades.router");

const variablesRouter = require("./variables.router");

const inscripcionRouter = require("./inscripcion.router");

const courseRouter = require("./course.router");

const contactanosRouter = require("./contactanos.router");
const collaborationRouter = require("./collaboration.router");

const pagosRouter = require("./pagos.router");

const certificadoRouter = require("./certificado.router");

const userMRouter = require("./userm.router");


const reporteRouter = require(
  "./reporteCertificados.router"
);

const contificoRouter = require(
  "./contifico.router"
);

const psychometricDashboardRouter = require(
  "./psychometricDashboard.router"
);

const evaluationQuestionRouter = require(
  "./evaluationQuestion.router"
);

const evaluationResponseRouter = require(
  "./evaluationResponse.router"
);

const evaluationAnswerRouter = require(
  "./evaluationAnswer.router"
);

const courseInstructorRouter = require(
  "./courseInstructor.router"
);

const evaluationAccessRouter = require(
  "./evaluationAccess.router"
);

const empresaRouter = require(
  "./empresa.router"
);

const sectorRouter = require(
  "./sector.router"
);

const empresaSeccionRouter = require(
  "./empresaSeccion.router"
);

const psychometricRouter = require(
  "./psychometric.router"
);

const router = express.Router();
router.use(require("./rbacAdmin.router"));
router.use(require("./affiliates.router"));
router.use(require("./benefitCoupon.router"));

/* =========================================
   RUTAS PÚBLICAS DEL TEST PSICOMÉTRICO
========================================= */

router.use(
  psychometricRouter
);

/* =========================================
   RUTAS GENERALES
========================================= */

router.use(
  userRouter
);

router.use(
  senpladesRouter
);

router.use(
  variablesRouter
);

router.use(
  inscripcionRouter
);

router.use(
  courseRouter
);

router.use(
  collaborationRouter,
  contactanosRouter
);

router.use(
  pagosRouter
);

router.use(
  certificadoRouter
);

router.use(
  userMRouter
);


router.use(
  reporteRouter
);

router.use(
  contificoRouter
);

/* =========================================
   EVALUACIÓN DE CURSOS
========================================= */

router.use(
  evaluationQuestionRouter
);

router.use(
  evaluationResponseRouter
);

router.use(
  evaluationAnswerRouter
);

router.use(
  courseInstructorRouter
);

router.use(
  evaluationAccessRouter
);

/* =========================================
   EMPRESAS
========================================= */

router.use(
  empresaRouter
);

router.use(
  sectorRouter
);

router.use(
  empresaSeccionRouter
);

const psychometricCompanyAccessRouter = require(
  "./psychometricCompanyAccess.router"
);

const psychometricCompanyPublicRouter = require(
  "./psychometricCompanyPublic.router"
);

/* =========================================================
   RUTA PÚBLICA
   Colócala junto a psychometricRouter
========================================================= */

router.use(
  psychometricCompanyPublicRouter
);

/* =========================================================
   DASHBOARD PSICOMÉTRICO ADMIN
========================================================= */

router.use(
  "/psychometric/dashboard",
  psychometricDashboardRouter
);

router.use(
  "/psychometric/dashboard",
  psychometricCompanyAccessRouter
);








/* =========================================
   EXPORT
========================================= */

router.use(require("./mdtImport.router"));
router.use(require("./googleLogin.router"));
router.use(require("./arkanum.router"));
router.use(require("./enigcode.router"));
router.use(require("./accountSecurity.router"));
router.use(require("./callFollowups.router"));
router.use(require("./userDirectory.router"));
router.use(require("./certificateRequest.router"));
router.use(require("./auditLog.router"));

module.exports = router;