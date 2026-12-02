const {paymentAccess: permissionAccess} = require('../security/paymentAccess');
const authz = require('../utils/legacyAuthorization');
const { getAll, create, getOne, remove, update, login, verifyCode, getLoggedUser, sendEmailResetPassword, resetPassword } = require('../controllers/user.controllers');
const express = require('express');
const verifyJWT = require("../utils/verifyJWT")
const { refresh, logout } = require('../controllers/session.controllers');

const userRouter = express.Router();
const readUsers = permissionAccess("users.read");

function readOwnAccountOrAuthorizedUser(req, res, next) {
    if (req.user?.id && String(req.user.id) === req.params.id) return next();
    return readUsers(req, res, next);
}

userRouter.route('/users')
    .get(verifyJWT, readUsers, getAll)
    .post(create);

userRouter.post('/users/session/refresh', refresh);
userRouter.post('/users/session/logout', verifyJWT, logout);

userRouter.route('/users/login')
    .post(login)

userRouter.get("/users/me/access", verifyJWT, require("../security/sessionAccess").sessionAccess);

userRouter.route('/users/me')
    .get(verifyJWT, getLoggedUser);   

userRouter.route('/users/reset_password')
    .post(sendEmailResetPassword);  

userRouter.route('/users/reset_password/:code')
    .post(resetPassword);  
    
userRouter.route('/users/verify/:code')   
    .get(verifyCode)

userRouter.route('/users/:id')
    .get(verifyJWT, readOwnAccountOrAuthorizedUser, getOne)
    .delete(verifyJWT, authz.admin, permissionAccess("users.delete"), remove)
    .put(verifyJWT, require("../middlewares/authorizeUserUpdate"), update);

module.exports = userRouter;