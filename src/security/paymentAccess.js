'use strict';
const {createPermissionEngine}=require('./permissions');
function createPaymentAccess(engine,isPrincipal){
 return code=>async(req,res,next)=>{
  if(!req.user?.id)return res.sendStatus(401);
  try{
   if(isPrincipal(req.user)||await engine.hasPermission(req.user.id,code))return next();
   return res.sendStatus(403);
  }catch(e){return next(e);}
 };
}
async function hasEffectivePermission(user, code) {
 if (!user?.id) return false;
 if (require('../utils/sessionSecurity').isSuperAdmin(user)) return true;
 return createPermissionEngine(require('../utils/connection')).hasPermission(user.id, code);
}
const paymentAccess=code=>async(req,res,next)=>{
 try{return await createPaymentAccess(createPermissionEngine(require('../utils/connection')),require('../utils/sessionSecurity').isSuperAdmin)(code)(req,res,next);}catch(e){return next(e);}
};
module.exports={createPaymentAccess,paymentAccess,hasEffectivePermission};
