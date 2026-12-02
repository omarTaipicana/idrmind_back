'use strict';
const isSuperAdmin=user=>require('../utils/sessionSecurity').isSuperAdmin(user);
const canAccess=user=>require('../utils/requirePsychometricAdmin').canAccess(user);
function pageAccess(user, codes, principalCheck = isSuperAdmin, legacyCheck = canAccess) {
 const principal = principalCheck(user);
 const has = (...keys) => principal || keys.every(key => codes.includes(key));
 return {
  principal,
  secretary: has('users.read', 'enrollments.read', 'certificates.read'),
  payments: has('payments.read'),
  paymentManagement: has(
   'payments.read', 'payments.update', 'payments.delete',
   'payments.issue_certificate', 'payments.issue_diagnosis', 'enrollments.read'
  ) && legacyCheck(user),
  dashboard: has('payments.read') || has('enrollments.read') || has('psychometric.read'),
  affiliates: has('affiliates.read'),
  users: has('users.read'),
  coupons: has('coupons.read'),
  organizations: has('organizations.read'),
  psychometric: has('psychometric.read'),
 };
}
async function effectiveCodes(db,user,principalCheck=isSuperAdmin){
 if(!user?.id) return [];
 const [rows]=await db.query(`SELECT p.code FROM permissions p WHERE :principal OR (NOT EXISTS (SELECT 1 FROM user_permissions u WHERE u.user_id=:id AND u.permission_code=p.code AND NOT u.allowed) AND (EXISTS (SELECT 1 FROM user_permissions u WHERE u.user_id=:id AND u.permission_code=p.code AND u.allowed) OR EXISTS (SELECT 1 FROM user_roles ur JOIN roles r ON r.id=ur.role_id AND r.active JOIN role_permissions rp ON rp.role_id=r.id WHERE ur.user_id=:id AND rp.permission_code=p.code))) ORDER BY p.code`,{replacements:{id:user.id,principal:principalCheck(user)}});
 return rows.map(r=>r.code);
}
async function sessionAccess(req,res,next){try{if(!req.user?.id)return res.sendStatus(401);const permissions=await effectiveCodes(require('../utils/connection'),req.user);res.set('Cache-Control','no-store');return res.json({permissions,pages:pageAccess(req.user,permissions)});}catch(e){return next(e);}}
module.exports={pageAccess,effectiveCodes,sessionAccess};
