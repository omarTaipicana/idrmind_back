'use strict';
const {paymentAccess}=require('./paymentAccess');
const allowed=new Set(['valorDepositado','entidad','idDeposito','verificado','moneda','distintivo','observacion','usuarioEdicion','entregado','confirmacion']);
function createPaymentUpdateFields(access=paymentAccess){return (req,res,next)=>{
 const body=req.body;
 if(!body||typeof body!=='object'||Array.isArray(body)||!Object.keys(body).length||Object.keys(body).some(k=>!allowed.has(k)))return res.status(400).json({message:'Campos de actualización de pago no permitidos.'});
 if(Object.hasOwn(body,'usuarioEdicion'))body.usuarioEdicion=req.user.email||'';
 if(Object.hasOwn(body,'confirmacion'))return access('payments.delete')(req,res,next);
 return next();
};}
module.exports={createPaymentUpdateFields,paymentUpdateFields:createPaymentUpdateFields()};
