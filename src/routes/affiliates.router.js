const {hasEffectivePermission, paymentAccess: permissionAccess} = require('../security/paymentAccess');
const express=require('express');
const multer=require('multer');
const path=require('path');
const fs=require('fs');
const crypto=require('crypto');
const verifyJWT=require('../utils/verifyJWT');
const c=require('../controllers/affiliates.controllers');
const router=express.Router();
const folder=path.join(__dirname,'../../private_storage/affiliate_documents');fs.mkdirSync(folder,{recursive:true,mode:0o700});
const upload=multer({storage:multer.diskStorage({destination:folder,filename:(req,file,cb)=>cb(null,crypto.randomUUID()+'.bin')}),limits:{fileSize:10*1024*1024,files:1},fileFilter:(req,file,cb)=>cb(null,['application/pdf','image/jpeg','image/png','application/xml','text/xml'].includes(file.mimetype))});
const hits=new Map();function limit(req,res,next){const now=Date.now(),key=req.ip;let hit=hits.get(key);if(!hit||now>hit.until){hit={count:0,until:now+60000};hits.set(key,hit);}if(hits.size>10000)hits.delete(hits.keys().next().value);if(++hit.count>120)return res.status(429).json({message:'Demasiadas solicitudes.'});next();}
router.post('/affiliates/referral',limit,c.referral);
router.get('/affiliates/invitation/:code',limit,c.invitation);
router.use('/affiliates',verifyJWT);
router.get('/affiliates/me',c.me);
router.post('/affiliates/apply',c.apply);
router.post('/affiliates/application-preview',limit,c.applicationPreview);
router.put('/affiliates/me',c.updateProfile);
router.post('/affiliates/files',limit,upload.single('file'),c.upload);
router.get('/affiliates/files/:id',c.file);
router.post('/affiliates/payouts/:id/invoice',c.invoice);
router.get('/affiliates/admin',permissionAccess("affiliates.read"),c.adminList);
router.get('/affiliates/admin/users',permissionAccess("affiliates.read"),c.users);
router.get('/affiliates/admin/archived-applications',permissionAccess("affiliates.read"),c.archivedApplications);
router.post('/affiliates/admin/applications',permissionAccess("affiliates.manage"),c.adminAdd);
router.post('/affiliates/admin/profiles/:id',permissionAccess("affiliates.manage"),c.review);
router.put('/affiliates/admin/settings',permissionAccess("affiliates.manage"),(req,res,next)=>require('../utils/sessionSecurity').isSuperAdmin(req.user)?next():res.sendStatus(403),c.config);
router.post('/affiliates/admin/close',permissionAccess("affiliates.manage"),c.close);
router.post('/affiliates/admin/payouts/:id/:action',permissionAccess("affiliates.manage"),c.payout);
router.get('/affiliates/admin/refunds', async (req,res,next) => {
  try {
    if (await hasEffectivePermission(req.user, 'affiliates.read') ||
        await hasEffectivePermission(req.user, 'payments.refund')) return next();
    return res.sendStatus(403);
  } catch (error) {
    return next(error);
  }
}, c.refundList);
router.post('/affiliates/admin/payments/:id/refunds',permissionAccess("payments.refund"),c.requestRefund);
router.post('/affiliates/admin/refunds/:id/:action',permissionAccess("payments.refund"),c.transitionRefund);
module.exports=router;
