const router = require('express').Router();
const db = require('../utils/connection');
const {recordAudit} = require('../services/auditLog.service');
const verify = require('../utils/verifyJWT');
const {isSuperAdmin} = require('../utils/sessionSecurity');
const gate = (req,res,next) => isSuperAdmin(req.user) ? next() : res.sendStatus(403);
const wrap = fn => (req,res,next) => Promise.resolve(fn(req,res)).catch(next);
const query = async (sql,replacements={},transaction) => (await db.query(sql,{replacements,transaction}))[0];
const bad = (message,status=400) => Object.assign(new Error(message),{status,statusCode:status});
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const roleId = v => typeof v==='string' && /^[1-9][0-9]{0,17}$/.test(v);
const codes = v => Array.isArray(v)&&v.length<=500&&v.every(x=>typeof x==='string'&&x.length<=100)&&new Set(v).size===v.length;
router.use('/rbac',verify,gate);
router.get('/rbac/catalog',wrap(async(req,res)=>res.json({roles:await query('SELECT r.*, ARRAY(SELECT permission_code FROM role_permissions WHERE role_id=r.id ORDER BY permission_code) AS permissions FROM roles r ORDER BY name,id'),permissions:await query('SELECT * FROM permissions ORDER BY module,action')})));
router.get('/rbac/users',wrap(async(req,res)=>{
 const search=String(req.query.search||'').slice(0,100); const page=Math.max(1,Math.min(100000,parseInt(req.query.page,10)||1));
 const where=`WHERE concat_ws(' ',"firstName","lastName",email) ILIKE :search`;
 const params={search:`%${search}%`,offset:(page-1)*25};
 const users=await query(`SELECT id,"firstName","lastName",email,role FROM users ${where} ORDER BY "lastName","firstName",id LIMIT 25 OFFSET :offset`,params);
 const [count]=await query(`SELECT count(*)::int AS total FROM users ${where}`,params); res.json({users,total:count.total,page});
}));
router.get('/rbac/users/:id',wrap(async(req,res)=>{
 const id=req.params.id;if(!uuid.test(id))throw bad('Usuario inválido');
 const [u]=await query('SELECT id,"firstName","lastName",email,"cI" FROM users WHERE id=:id',{id});if(!u)throw bad('Usuario inexistente',404);
 const {cI,...safe}=u;res.json({...safe,protected:isSuperAdmin(u),roles:(await query('SELECT role_id FROM user_roles WHERE user_id=:id',{id})).map(x=>String(x.role_id)),permissions:await query('SELECT permission_code,allowed FROM user_permissions WHERE user_id=:id',{id})});
}));
const audit=(actor,action,details,t)=>query('INSERT INTO permission_audit_logs(actor_id,action,details) VALUES (:actor,:action,CAST(:details AS jsonb))',{actor,action,details:JSON.stringify(details)},t);
async function saveRole(req,res){
 const {name,active,permissions}=req.body||{};const id=req.params.id;
 if(typeof name!=='string'||!name.trim()||name.length>120||typeof active!=='boolean'||!codes(permissions)||(id&&!roleId(id)))throw bad('Datos de rol inválidos');
 const result=await db.transaction(async t=>{
  await query('SELECT pg_advisory_xact_lock(731920261)',{},t);
  let before=null;let rid=id;
  if(id){[before]=await query('SELECT * FROM roles WHERE id=:id FOR UPDATE',{id},t);if(!before)throw bad('Rol inexistente',404);before.permissions=await query('SELECT permission_code FROM role_permissions WHERE role_id=:id',{id},t);await query('UPDATE roles SET name=:name,active=:active WHERE id=:id',{id,name:name.trim(),active},t);}
  else {const [row]=await query('INSERT INTO roles(code,name,active) VALUES (:code,:name,:active) RETURNING id',{code:'custom:'+require('crypto').randomUUID(),name:name.trim(),active},t);rid=String(row.id);}
  await query('DELETE FROM role_permissions WHERE role_id=:id',{id:rid},t);
  for(const code of permissions)await query('INSERT INTO role_permissions(role_id,permission_code) VALUES (:id,:code)',{id:rid,code},t);
  const action=id?'role_update':'role_create';
  const after={name:name.trim(),active,permissions};
  await audit(req.user.id,action,{id:rid,before,after},t);
  const previous=(before?.permissions||[]).map(p=>p.permission_code);
  await recordAudit({module:'roles',entityId:rid,action,actorId:req.user.id,details:{
   roleName:after.name,
   changes:{
    ...(before && before.name!==after.name ? {name:{before:before.name,after:after.name}} : {}),
    ...(!before || before.active!==after.active ? {active:{before:before?.active??null,after:after.active}} : {}),
   },
   granted:permissions.filter(code=>!previous.includes(code)),
   revoked:previous.filter(code=>!permissions.includes(code)),
  }},t);
  return rid;
 });res.json({id:result});
}
router.post('/rbac/roles',wrap(saveRole));router.put('/rbac/roles/:id',wrap(saveRole));
router.put('/rbac/users/:id',wrap(async(req,res)=>{
 const id=req.params.id;const {roles,permissions}=req.body||{};
 if(!uuid.test(id)||!Array.isArray(roles)||roles.length>100||!roles.every(roleId)||new Set(roles).size!==roles.length||!Array.isArray(permissions)||!codes(permissions.map(x=>x?.permission_code))||!permissions.every(x=>typeof x.allowed==='boolean'))throw bad('Asignación inválida');
 await db.transaction(async t=>{
 await query('SELECT pg_advisory_xact_lock(731920261)',{},t);
 const [u]=await query('SELECT id,"cI","firstName","lastName" FROM users WHERE id=:id FOR UPDATE',{id},t);if(!u)throw bad('Usuario inexistente',404);if(isSuperAdmin(u)||id===req.user.id)throw bad('Cuenta principal protegida',403);
 const before={roles:await query('SELECT role_id FROM user_roles WHERE user_id=:id',{id},t),permissions:await query('SELECT permission_code,allowed FROM user_permissions WHERE user_id=:id',{id},t)};
 const previousRoles=before.roles.map(role=>String(role.role_id));
 const oldExceptions=new Map(before.permissions.map(p=>[p.permission_code,p.allowed]));
 const newExceptions=new Map(permissions.map(p=>[p.permission_code,p.allowed]));
 const exceptions=[...new Set([...oldExceptions.keys(),...newExceptions.keys()])]
  .filter(code=>oldExceptions.get(code)!==newExceptions.get(code))
  .map(code=>({code,before:oldExceptions.get(code)??null,after:newExceptions.get(code)??null}));
 const rolesAdded=roles.filter(role=>!previousRoles.includes(role));
 const rolesRemoved=previousRoles.filter(role=>!roles.includes(role));
 if(!rolesAdded.length && !rolesRemoved.length && !exceptions.length)return;
 const changedRoles=[...rolesAdded,...rolesRemoved];
 const rolesAtEvent=changedRoles.length?await query(`
  SELECT r.id::text AS id,r.name,r.active,ARRAY(
    SELECT permission_code FROM role_permissions WHERE role_id=r.id ORDER BY permission_code
  ) AS permissions FROM roles r WHERE r.id IN (:changedRoles)`,{changedRoles},t):[];
 await query('DELETE FROM user_roles WHERE user_id=:id',{id},t);await query('DELETE FROM user_permissions WHERE user_id=:id',{id},t);
 for(const role of roles)await query('INSERT INTO user_roles(user_id,role_id) VALUES (:id,:role)',{id,role},t);
 for(const p of permissions)await query('INSERT INTO user_permissions(user_id,permission_code,allowed) VALUES (:id,:code,:allowed)',{id,code:p.permission_code,allowed:p.allowed},t);
 await audit(req.user.id,'user_assignment',{id,before,after:{roles,permissions}},t);
 await recordAudit({module:'users',entityId:id,action:'user_assignment',actorId:req.user.id,details:{
  targetName:[u.firstName,u.lastName].filter(Boolean).join(' ').trim() || null,
  rolesAdded, rolesRemoved, rolesAtEvent,
  exceptions,
 }},t);
 });res.json({ok:true});
}));
router.get('/rbac/audit',wrap(async(req,res)=>{
 const target=req.query.userId;
 if(target!==undefined && (typeof target!=='string'||!uuid.test(target)))throw bad('Usuario inválido');
 const filter=target ? "WHERE l.action IN ('user_assignment','user_profile_update') AND l.details->>'id'=:target" : '';
 res.json(await query(`SELECT l.*,u."firstName",u."lastName" FROM permission_audit_logs l
   LEFT JOIN users u ON u.id=l.actor_id ${filter} ORDER BY l.id DESC LIMIT 100`,target?{target}:{}));
}));
module.exports=router;
