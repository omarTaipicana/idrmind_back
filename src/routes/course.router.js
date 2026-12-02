const {paymentAccess: permissionAccess} = require('../security/paymentAccess');
const verifyJWT = require('../utils/verifyJWT');
const authz = require('../utils/legacyAuthorization');
const { getAll, create, getOne, remove, update } = require('../controllers/course.controllers');
const express = require('express');

const courseRouter = express.Router();

courseRouter.route('/courses')
    .get(getAll)
    .post(verifyJWT, permissionAccess("courses.create"), create);

courseRouter.route('/courses/:id')
    .get(getOne)
    .delete(verifyJWT, permissionAccess("courses.delete"), remove)
    .put(verifyJWT, permissionAccess("courses.update"), update);

module.exports = courseRouter;