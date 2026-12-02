// Temporary bridge until database-backed permissions are deployed.
const roles = new Set(['administrador','subadministrador','validador','secretaria','admin','administrator']);
const normalize = value => String(value || '').trim().toLowerCase().replace(/[-_ ]/g, '');
const isSuper = user => !!user && !!user.cI && (process.env.SUPERADMIN_CIS || '').split(',').map(x=>x.trim()).includes(String(user.cI).trim());
const isStaff = user => !!user && (isSuper(user) || roles.has(normalize(user.role)));
const isAdmin = user => !!user && (isSuper(user) || ['administrador','subadministrador','admin','administrator'].includes(normalize(user.role)));
const gate = predicate => (req,res,next) => !req.user ? res.sendStatus(401) : predicate(req.user,req) ? next() : res.status(403).json({message:'Acceso no autorizado'});
module.exports = {isStaff,isAdmin,staff:gate(isStaff),admin:gate(isAdmin),selfOrStaff:gate((u,r)=>isStaff(u)||String(u.id)===String(r.params.id)),institute:gate((u,r)=>isSuper(u)||String(u.role||'').toLowerCase()===`instituto_${String(r.params.sigla).toLowerCase()}`)};
