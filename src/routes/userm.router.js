const verifyJWT = require('../utils/verifyJWT');
const { paymentAccess: permissionAccess } = require('../security/paymentAccess');
// routes/usuariosSecundarios.routes.js
const express = require('express');
const router = express.Router();
const { getAllUserM, getUserByUsernameM } = require('../controllers/userm.controllers');

const readUsers = permissionAccess("users.read");
const readEnrollments = permissionAccess("enrollments.read");

router.get('/usuarios_m', verifyJWT, readUsers, readEnrollments, getAllUserM);
router.get('/usuarios_m/:username', verifyJWT, readUsers, readEnrollments, getUserByUsernameM);


module.exports = router;
