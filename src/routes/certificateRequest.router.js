const router = require('express').Router();
const catchError = require('../utils/catchError');
const verifyJWT = require('../utils/verifyJWT');
const { paymentAccess } = require('../security/paymentAccess');
const controller = require('../controllers/certificateRequest.controllers');
const multer = require('multer');

const upload = multer({
  storage:multer.memoryStorage(),
  limits:{fileSize:5 * 1024 * 1024, files:1, fields:0, parts:2},
});
const manage = paymentAccess('settings.manage');

router.use(['/admin/certificate-rules', '/certificate-requests'], (_req, res, next) => {
  res.set({'Cache-Control':'private, no-store','Referrer-Policy':'no-referrer'});
  next();
});
router.get('/admin/certificate-rules', verifyJWT, manage, catchError(controller.listRules));
router.post('/admin/certificate-rules/activity', verifyJWT, manage, catchError(controller.saveActivity));
router.post('/admin/certificate-rules/course/:id', verifyJWT, manage, catchError(controller.saveCourse));
router.post('/certificate-requests/moodle', catchError(controller.requestFromMoodle));
router.post('/certificate-requests/payment', catchError(controller.paymentDetails));
router.post('/certificate-requests/receipt', catchError(controller.authorizeReceipt), upload.single('receipt'), catchError(controller.submitReceipt));
module.exports = router;
