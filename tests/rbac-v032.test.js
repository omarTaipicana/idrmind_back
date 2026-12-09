const test=require('node:test');const assert=require('node:assert/strict');const Module=require('node:module');
const routes={};let calls=[];let rows=[];const router={};for(const m of ['use','get','post','put'])router[m]=(p,...f)=>routes[m+' '+p]=f;
const db={query:async(sql,opts)=>{calls.push({sql,opts});return [rows.shift()||[]];},transaction:async fn=>fn('tx')};const orig=Module._load;Module._load=function(n,...args){if(n==='express')return {Router:()=>router};if(n==='../utils/connection')return db;if(n==='../services/auditLog.service')return {recordAudit:async(event,transaction)=>{calls.push({event,opts:{transaction}});}};if(n==='../utils/verifyJWT')return ()=>{};if(n==='../utils/sessionSecurity')return {isSuperAdmin:u=>u?.cI==='principal'};return orig.call(this,n,...args);};try{require('../src/routes/rbacAdmin.router');}finally{Module._load=orig;}
const id='12345678-1234-1234-1234-123456789abc';
async function invoke(key,req){let result,error;await routes[key][0](req,{json:v=>result=v},e=>error=e);return {result,error};}
test('all rbac endpoints gated by server principal',()=>{const gate=routes['use /rbac'][1];let status;gate({user:{role:'Administrador'}},{sendStatus:s=>status=s},()=>assert.fail());assert.equal(status,403);gate({user:{cI:'principal'}},{},()=>status=200);assert.equal(status,200);});
test('invalid role rejected before database',async()=>{calls=[];const {error}=await invoke('post /rbac/roles',{body:{name:'',active:true,permissions:[]},params:{}});assert.equal(error.status,400);assert.equal(calls.length,0);});
test('principal assignment protected',async()=>{calls=[];rows=[[],[{id,cI:'principal'}]];const {error}=await invoke('put /rbac/users/:id',{params:{id},body:{roles:[],permissions:[]},user:{id:'other'}});assert.equal(error.status,403);assert.equal(calls.length,2);});
test('role creation and audit use same transaction',async()=>{calls=[];rows=[[],[{id:'7'}],[],[],[]];const {result,error}=await invoke('post /rbac/roles',{params:{},body:{name:'Test',active:true,permissions:['users.read']},user:{id}});assert.ifError(error);assert.equal(result.id,'7');assert.ok(calls.every(c=>c.opts.transaction==='tx'));assert.match(calls.at(-2).sql,/permission_audit_logs/);assert.deepEqual(calls.at(-1).event,{module:'roles',entityId:'7',action:'role_create',actorId:id,details:{roleName:'Test',changes:{active:{before:null,after:true}},granted:['users.read'],revoked:[]}});});
test('user search parameterized and paginated',async()=>{calls=[];rows=[[],[{total:0}]];const {result,error}=await invoke('get /rbac/users',{query:{search:"x'",page:'2'}});assert.ifError(error);assert.equal(result.page,2);assert.equal(calls[0].opts.replacements.search,"%x'%");assert.equal(calls[0].opts.replacements.offset,25);});
test('assignment audit records additions, removals and permission exceptions',async()=>{
 const actor='aaa45678-1234-1234-1234-123456789abc';
 calls=[];
 rows=[[],[{id,cI:'regular'}],[{role_id:'4'}],[{permission_code:'payments.read',allowed:true}],[{id:'7',name:'Gestor de pagos',active:true,permissions:['payments.read']}]];
 const {error}=await invoke('put /rbac/users/:id',{
  params:{id},user:{id:actor},
  body:{roles:['7'],permissions:[{permission_code:'payments.read',allowed:false}]},
 });
 assert.ifError(error);
 assert.equal(calls.at(-1).opts.transaction,'tx');
 assert.deepEqual(calls.at(-1).event,{
  module:'users',entityId:id,action:'user_assignment',actorId:actor,
  details:{targetName:null,rolesAdded:['7'],rolesRemoved:['4'],rolesAtEvent:[{id:'7',name:'Gestor de pagos',active:true,permissions:['payments.read']}],exceptions:[{code:'payments.read',before:true,after:false}]},
 });
});
test('saving identical assignments does not write audit events',async()=>{
 calls=[];
 rows=[[],[{id,cI:'regular'}],[{role_id:'7'}],[{permission_code:'payments.read',allowed:true}]];
 const {error,result}=await invoke('put /rbac/users/:id',{
  params:{id},user:{id:'otro'},
  body:{roles:['7'],permissions:[{permission_code:'payments.read',allowed:true}]},
 });
 assert.ifError(error);
 assert.deepEqual(result,{ok:true});
 assert.equal(calls.length,4);
});
