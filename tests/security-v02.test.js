const test=require('node:test');const assert=require('node:assert/strict');
const fs=require('node:fs');const vm=require('node:vm');const path=require('node:path');
const a=require('../src/utils/legacyAuthorization');
const gates=new Map(); const gateFor=code=>{if(!gates.has(code))gates.set(code,()=>{});return gates.get(code);}; const paymentGate=gateFor("payments.read");
function status(gate,user,params={}){let code=200;gate({user,params},{sendStatus:n=>code=n,status:n=>({json:()=>code=n})},()=>{});return code;}
test('anonymous rejected',()=>assert.equal(status(a.staff),401));
test('student denied staff',()=>assert.equal(status(a.staff,{role:'student'}),403));
test('legacy variants',()=>assert.equal(status(a.staff,{role:'Sub-Administrador'}),200));
test('secretary cannot delete',()=>assert.equal(status(a.admin,{role:'Secretaria'}),403));
test('admin allowed',()=>assert.equal(status(a.admin,{role:'Administrador'}),200));
test('self access only',()=>{assert.equal(status(a.selfOrStaff,{id:'a'},{id:'a'}),200);assert.equal(status(a.selfOrStaff,{id:'a'},{id:'b'}),403)});
test('institute scope',()=>{assert.equal(status(a.institute,{role:'instituto_abc'},{sigla:'abc'}),200);assert.equal(status(a.institute,{role:'instituto_abc'},{sigla:'xyz'}),403)});
test('superadmin configured server side',()=>{const old=process.env.SUPERADMIN_CIS;try{process.env.SUPERADMIN_CIS='123';assert.equal(status(a.admin,{cI:'123'}),200)}finally{if(old===undefined)delete process.env.SUPERADMIN_CIS;else process.env.SUPERADMIN_CIS=old}});
function loadRoutes(name, permissionGate=gateFor){const rows=[];const router={route(p){const chain={};for(const m of ['get','post','put','delete'])chain[m]=(...handlers)=>{rows.push({p,m,handlers});return chain};return chain}};for(const m of ['get','post','put','delete','patch','use'])router[m]=(p,...handlers)=>rows.push({p,m,handlers});const jwt=()=>{};const dummy=()=>{};const proxy=new Proxy(dummy,{get:()=>proxy,apply:()=>proxy});const context={process:{env:{}},__dirname:path.join(__dirname,'../src/routes'),module:{exports:{}},require:id=>id.includes('paymentAccess')?{paymentAccess:permissionGate}:id.includes('paymentUpdateFields')?require('../src/security/paymentUpdateFields'):id==='express'?{Router:()=>router,json:()=>dummy}:id.includes('legacyAuthorization')?a:id.includes('verifyJWT')?jwt:proxy};vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../src/routes',name),'utf8'),context);return {rows,jwt};}
for(const [name,p,m,gate] of [['user.router.js','/users','get',gateFor('users.read')],['user.router.js','/users/:id','delete',a.admin],['inscripcion.router.js','/inscripcion/:id','delete',gateFor('enrollments.delete')],['certificado.router.js','/certificados','post',gateFor('certificates.create')],['course.router.js','/courses/:id','put',gateFor('courses.update')],['pagos.router.js','/pagos','get',paymentGate],['empresa.router.js','/empresas','get',gateFor('organizations.read')],['instituto.routes.js','/instituto/certificados/:sigla','get',a.institute]])test(`${m} ${p} middleware order`,()=>{const {rows,jwt}=loadRoutes(name);const r=rows.find(x=>x.p===p&&x.m===m);assert.equal(r.handlers[0],jwt);assert.equal(r.handlers[1],gate)});
test('public enrollment and payment retained',()=>{for(const [n,p] of [['inscripcion.router.js','/inscripcion'],['pagos.router.js','/pagos']]){const {rows,jwt}=loadRoutes(n);assert.notEqual(rows.find(x=>x.p===p&&x.m==='post').handlers[0],jwt)}});
test('generic error does not expose SQL',()=>{let result;require('../src/utils/errorHandler')({name:'SequelizeDatabaseError',message:'secret SQL'},null,{status:n=>({json:x=>result={n,x}})});assert.equal(result.n,500);assert.ok(!JSON.stringify(result).includes('secret'))});

for(const [name,p,m,code] of [
 ['course.router.js','/courses','post','courses.create'],['course.router.js','/courses/:id','delete','courses.delete'],
 ['inscripcion.router.js','/inscripcion','get','enrollments.read'],['inscripcion.router.js','/inscripcion_dashboard','get','enrollments.read'],['inscripcion.router.js','/inscripcion_dashboard_observacion','get','enrollments.read'],['inscripcion.router.js','/inscripcion/:id','get','enrollments.read'],['inscripcion.router.js','/inscripcion/:id','put','enrollments.update'],
 ['certificado.router.js','/certificados','get','certificates.read'],['certificado.router.js','/certificados/:id','get','certificates.read'],['certificado.router.js','/certificados/:id','put','certificates.update'],['certificado.router.js','/certificados/:id','delete','certificates.delete'],
 ['pagos.router.js','/pagos/:id','delete','payments.delete']
])test(`dynamic ${m} ${p} ${code}`,()=>{const {rows,jwt}=loadRoutes(name);const r=rows.find(x=>x.p===p&&x.m===m);assert.equal(r.handlers[0],jwt);assert.equal(r.handlers[1],gateFor(code));});
test('public course catalog retained',()=>{const {rows,jwt}=loadRoutes('course.router.js');for(const r of rows.filter(x=>x.m==='get'))assert.notEqual(r.handlers[0],jwt);});

for(const [name,p,m,code,index] of [
 ['user.router.js','/users/:id','delete','users.delete',2],
 ['reporteCertificados.router.js','/reporte','get','reports.read',1],
 ['reporteCertificados.router.js','/reporte/:id','put','reports.manage',1],
 ['variables.router.js','/variables','post','settings.manage',1],
 ['psychometric.router.js','/psychometric/results','get','psychometric.read',1],
 ['psychometric.router.js','/psychometric/results/user/:userId','get','psychometric.read',1],
 ['psychometric.router.js','/psychometric/results/:evaluationId/pdf','get','psychometric.read',1],
 ['psychometricDashboard.router.js','/summary','get','psychometric.read',1],
 ['psychometricDashboard.router.js','/participants/:evaluationId/organization','put','psychometric.manage',1],
 ['psychometricCompanyAccess.router.js','/organizations/:empresaId/pdf','get','psychometric.read',1],
 ['psychometricCompanyAccess.router.js','/organizations/:empresaId/access/send','post','psychometric.manage',1]
])test(`remaining ${m} ${p}`,()=>{const {rows,jwt}=loadRoutes(name);const r=rows.find(x=>x.p===p&&x.m===m);assert.equal(r.handlers[0],jwt);assert.equal(r.handlers[index],gateFor(code));});

for(const [p,code] of [['/pagos/:id/certificado','payments.issue_certificate'],['/pagos/:id/resultado-psicometrico','payments.issue_diagnosis']])test(`issuance requires ${code}`,()=>{const {rows,jwt}=loadRoutes('pagos.router.js');const r=rows.find(x=>x.p===p&&x.m==='post');assert.equal(r.handlers[0],jwt);assert.equal(r.handlers[1],gateFor(code));});

test('psychometric dashboard protects each route without an additional legacy role gate', () => {
  const {rows,jwt}=loadRoutes('psychometricDashboard.router.js');
  assert.ok(rows.length > 0);
  for (const {m,handlers} of rows) {
    assert.ok(['get','post','put'].includes(m));
    assert.equal(handlers[0],jwt);
    assert.equal(handlers[1],gateFor(m==='get'?'psychometric.read':'psychometric.manage'));
  }
});

test('affiliate admin operations keep authentication and use action-specific permissions', () => {
  const {rows,jwt}=loadRoutes('affiliates.router.js');
  const authIndex=rows.findIndex(r=>r.m==='use'&&r.p==='/affiliates'&&r.handlers[0]===jwt);
  assert.ok(authIndex>=0);
  for (const [index,{m,p,handlers}] of rows.entries()) {
    if (!p.startsWith('/affiliates/admin')) continue;
    assert.ok(index>authIndex);
    if (p==='/affiliates/admin/refunds') continue;
    const permission=p.includes('/refunds')?'payments.refund':m==='get'?'affiliates.read':'affiliates.manage';
    assert.equal(handlers[0],gateFor(permission));
  }
});

test('report and variable writes rely on their effective management permission', () => {
  for (const [file, base, permission] of [
    ['reporteCertificados.router.js', '/reporte', 'reports.manage'],
    ['variables.router.js', '/variables', 'settings.manage'],
  ]) {
    const {rows,jwt}=loadRoutes(file);
    for (const [method, route] of [['post',base],['put',base+'/:id'],['delete',base+'/:id']]) {
      const {handlers}=rows.find(({p,m})=>p===route&&m===method);
      assert.equal(handlers[0],jwt);
      assert.equal(handlers[1],gateFor(permission));
    }
    for (const {handlers} of rows.filter(({m})=>m==='get')) {
      if (base==='/variables') assert.notEqual(handlers[0],jwt);
      else {
        assert.equal(handlers[0],jwt);
        assert.equal(handlers[1],gateFor('reports.read'));
      }
    }
  }
});

test('company and section routes separate public catalog, staff reads and management', () => {
  for (const [file, base] of [
    ['empresa.router.js', '/empresas'],
    ['empresaSeccion.router.js', '/empresa-secciones'],
  ]) {
    const {rows,jwt}=loadRoutes(file);
    assert.equal(rows.length,6);
    for (const {p,m,handlers} of rows) {
      if (p===base+'/public') {
        assert.equal(m,'get');
        assert.notEqual(handlers[0],jwt);
      } else {
        assert.equal(handlers[0],jwt);
        assert.equal(handlers[1],gateFor(m==='get'?'organizations.read':'organizations.manage'));
      }
    }
  }
});

test('own account detail stays available and other accounts require users.read', () => {
  const { rows, jwt } = loadRoutes('user.router.js');
  const { handlers } = rows.find(({p,m}) => p==='/users/:id' && m==='get');
  assert.equal(handlers[0], jwt);
  assert.equal(handlers[1].name, 'readOwnAccountOrAuthorizedUser');
  let ownAccess = 0;
  handlers[1]({user:{id:'owner'},params:{id:'owner'}}, {}, () => ownAccess++);
  handlers[1]({user:{id:'other',role:'Administrador'},params:{id:'owner'}}, {}, () => ownAccess++);
  assert.equal(ownAccess, 1);
});

test('Moodle user reads require both user and enrollment permissions', () => {
  const { rows, jwt } = loadRoutes('userm.router.js');
  assert.deepEqual(rows.map(({p}) => p), ['/usuarios_m', '/usuarios_m/:username']);
  for (const { m, handlers } of rows) {
    assert.equal(m, 'get');
    assert.equal(handlers[0], jwt);
    assert.equal(handlers[1], gateFor('users.read'));
    assert.equal(handlers[2], gateFor('enrollments.read'));
  }
});

test('catalog reads preserve visibility and all catalog writes require settings.manage', () => {
  for (const [name, requiresLogin] of [
    ['senplades', true], ['sector', false], ['variables', false],
  ]) {
    const base = '/' + name;
    const { rows, jwt } = loadRoutes(name + '.router.js');
    for (const [method, route] of [['get', base], ['get', base + '/:id']]) {
      const { handlers } = rows.find(({ p, m }) => p === route && m === method);
      assert.equal(handlers.includes(jwt), requiresLogin);
      assert.equal(handlers.includes(gateFor('settings.manage')), false);
    }
    for (const [method, route] of [['post', base], ['put', base + '/:id'], ['delete', base + '/:id']]) {
      const { handlers } = rows.find(({ p, m }) => p === route && m === method);
      assert.equal(handlers[0], jwt);
      assert.equal(handlers[1], gateFor('settings.manage'));
    }
  }
});

test('all billing routes authenticate before checking read or management permission', () => {
  const { rows, jwt } = loadRoutes('contifico.router.js', code => req => { req.permission = code; });
  const [gate, ...endpoints] = rows;
  assert.equal(gate.m, 'use');
  assert.deepEqual(Array.from(gate.p), ['/contifico', '/test-contifico']);
  assert.equal(gate.handlers[0], jwt);
  assert.ok(endpoints.length > 0);
  for (const {p,m} of endpoints) {
    assert.ok(p === '/test-contifico' || p.startsWith('/contifico/'));
    const req = {method:m.toUpperCase()};
    gate.handlers[1](req, {}, () => {});
    assert.equal(req.permission, m === 'get' ? 'billing.read' : 'billing.manage');
  }
  const head = {method:'HEAD'};
  gate.handlers[1](head, {}, () => {});
  assert.equal(head.permission, 'billing.read');
});

test('directory needs read access and contact edits need a separate permission', () => {
  const {rows,jwt}=loadRoutes('userDirectory.router.js');
  const list=rows.find(route=>route.p==='/admin/users' && route.m==='get');
  const record=rows.find(route=>route.p==='/admin/users/:id/expediente' && route.m==='get');
  const edit=rows.find(route=>route.p==='/admin/users/:id' && route.m==='patch');
  assert.ok(list && record && edit);
  for(const route of rows) {
    assert.equal(route.handlers[0],jwt);
    assert.equal(route.handlers[1],gateFor('users.read'));
  }
  assert.equal(edit.handlers[2],gateFor('users.update'));
});

test('administrative coupons use scoped grants and personal redemption routes remain available', () => {
  const {rows,jwt}=loadRoutes('benefitCoupon.router.js');
  const administrative=rows.filter(({m,p})=>m==='get'||((m==='post'||m==='put')&&/^\/benefit-coupons(?:\/:id)?$/.test(p)));
  assert.equal(administrative.length,7);
  for(const {m,handlers} of administrative) {
    assert.equal(handlers[0],jwt);
    assert.equal(handlers[1],gateFor(m==='get'?'coupons.read':'coupons.manage'));
  }
  for(const path of ['/benefit-coupons/check','/benefit-coupons/redeem','/benefit-coupons/status','/benefit-coupons/applications/:id/certificate']) {
    const {handlers}=rows.find(r=>r.p===path);
    assert.equal(handlers[0],jwt);
    assert.ok(!handlers.includes(gateFor('coupons.manage')));
  }
});

test('legacy user deletion locks the account and protects the principal', async () => {
  const source=fs.readFileSync(require.resolve('../src/controllers/user.controllers'),'utf8');
  const transaction={LOCK:{UPDATE:'update'}};
  let account;
  let removed=0;
  const events=[];
  const ctx={module:{exports:{}},require(id) {
    if(id.endsWith('/catchError')) return handler=>handler;
    if(id.endsWith('/connection')) return {transaction:callback=>callback(transaction)};
    if(id.endsWith('/sessionSecurity')) return {isSuperAdmin:user=>user.cI==='principal'};
    if(id.endsWith('/auditLog.service')) return {async recordAudit(event,t){
      assert.equal(t,transaction);
      events.push(event);
    }};
    if(id.endsWith('/User')) return {async findByPk(_id,options) {
      assert.equal(options.lock,'update');
      assert.equal(options.transaction,transaction);
      assert.equal(options.attributes.exclude[0],'password');
      return account;
    }};
    return {};
  }};
  vm.runInNewContext(source,ctx);
  const destroy=async options=>{assert.equal(options.transaction,transaction);removed++;};
  const res={status(code){this.code=code;return this;},json(body){this.body=body;}};
  account={cI:'principal',destroy};
  await ctx.module.exports.remove({params:{id:'principal'}},res);
  assert.equal(res.code,403);
  assert.equal(removed,0);
  account={cI:'other',destroy};
  await ctx.module.exports.remove({params:{id:'other'},user:{id:'operator'}},res);
  assert.equal(res.code,200);
  assert.equal(removed,1);
  assert.equal(events.length,1);
  assert.equal(events[0].actorId,'operator');
  assert.equal(events[0].action,'deleted');
});

test('coupon certificate uses the ownership path or a dedicated issuance grant', async () => {
  const source=fs.readFileSync(require.resolve('../src/controllers/couponApplication.controllers'),'utf8');
  let grant=false;
  let checks=0;
  const ctx={exports:{},require(id) {
    if(id.endsWith('/benefitCoupon.service')) return {fail(message,status){throw Object.assign(Error(message),{status});}};
    if(id.endsWith('/BenefitCouponRedemption')) return {findByPk:async()=>({cubierto:true,servicio:'certificados',userId:'owner',seleccion:[]})};
    if(id.endsWith('/Inscripcion')) return {findByPk:async()=>({})};
    if(id.endsWith('/paymentAccess')) return {async hasEffectivePermission(_user,code){
      checks++;
      assert.equal(code,'coupons.issue_certificate');
      return grant;
    }};
    return {};
  }};
  vm.runInNewContext(source,ctx);
  const res={status(code){this.code=code;return this;},json(body){this.body=body;}};
  const issue=id=>ctx.exports.issueCertificate({params:{id:'demo'},user:{id},body:{}},res,error=>{throw error;});
  await issue('owner');
  assert.match(res.body.message,/no incluye/);
  assert.equal(checks,0);
  await issue('other');
  assert.match(res.body.message,/Acceso no autorizado/);
  grant=true;
  await issue('other');
  assert.match(res.body.message,/no incluye/);
  assert.equal(checks,2);
});

test('payment update uses field authorization immediately after authentication', () => {
  const {rows,jwt}=loadRoutes('pagos.router.js');
  const {handlers}=rows.find(({p,m})=>p==='/pagos/:id'&&m==='put');
  assert.equal(handlers[0],jwt);
  assert.equal(handlers[1],require('../src/security/paymentUpdateFields').paymentUpdateFields);
});

test('operation audit is exposed only through a dedicated read permission', () => {
  const {rows,jwt}=loadRoutes('auditLog.router.js');
  assert.equal(rows.length,1);
  const [{p,m,handlers}]=rows;
  assert.equal(p,'/admin/audit-logs');
  assert.equal(m,'get');
  assert.equal(handlers[0],jwt);
  assert.equal(handlers[1],gateFor('audit.read'));
});

test('payment updates audit only actual changes and redact private values in the same transaction', async () => {
  const source=fs.readFileSync(require.resolve('../src/services/affiliateFinance.service'),'utf8');
  const events=[];
  const transaction={LOCK:{UPDATE:'update'}};
  const row={id:'p1',valorDepositado:'20.00',observacion:'previo',confirmacion:true,
    async update(data,options){assert.equal(options.transaction,transaction);Object.assign(this,data);}};
  const ctx={module:{exports:{}},require(id){
    if(id.endsWith('/affiliateCore.service')) return {atomic:work=>work(transaction),one:async()=>null};
    if(id.endsWith('/Pagos')) return {findByPk:async()=>row};
    if(id.endsWith('/auditLog.service')) return {async recordAudit(event,t){
      assert.equal(t,transaction);
      events.push(event);
    }};
    return {};
  }};
  vm.runInNewContext(source,ctx);
  await ctx.module.exports.updatePayment('p1',{valorDepositado:20,observacion:'previo'},'u1');
  assert.equal(events.length,0);
  await ctx.module.exports.updatePayment('p1',{confirmacion:false},'u1');
  await ctx.module.exports.updatePayment('p1',{observacion:'dato privado'},'u1');
  assert.deepEqual(events.map(event=>event.action),['archived','updated']);
  assert.equal(events[0].actorId,'u1');
  assert.equal(events[0].details.changes.confirmacion.before,true);
  assert.equal(events[0].details.changes.confirmacion.after,false);
  assert.equal(JSON.stringify(events[1].details),'{"changes":{"observacion":{"redacted":true}}}');
});

test('account diagnostics routes authenticate while existing result links remain public', () => {
  const {rows,jwt}=loadRoutes('psychometric.router.js');
  for(const route of ['/psychometric/me','/psychometric/me/:evaluationId/result','/psychometric/me/:evaluationId/result/pdf']){
    const entry=rows.find(({p,m})=>p===route&&m==='get');
    assert.equal(entry.handlers[0],jwt);
  }
  for(const route of ['/psychometric/result/:token','/psychometric/result/:token/pdf']){
    const entry=rows.find(({p,m})=>p===route&&m==='get');
    assert.notEqual(entry.handlers[0],jwt);
  }
});

test('account result and PDF require ownership and an available result', async () => {
  const source=fs.readFileSync(require.resolve('../src/controllers/psychometricResult.controllers'),'utf8');
  const id='10000000-0000-4000-8000-000000000001';
  let evaluation;
  let pdfAccess=null;
  let pdfs=0;
  const ctx={module:{exports:{}},Buffer,require(name) {
    if(name.endsWith('/catchError'))return handler=>handler;
    if(name.endsWith('/PsychometricEvaluation'))return {async findByPk(key,options){
      assert.equal(key,id);
      const ownership=options.include.find(association=>association.as==='inscripcion');
      assert.equal(ownership.required,true);
      assert.equal(ownership.where.userId,'owner');
      return evaluation;
    }};
    if(name.endsWith('/benefitCoupon.service'))return {fullEvaluation:async()=>null};
    if(name.endsWith('/psychometricAccount.controllers'))return {async canOpenResult(owner,key){
      assert.equal(owner,'owner');
      assert.equal(key,id);
      return pdfAccess;
    }};
    if(name.endsWith('/generarInformePsicometrico'))return async()=>{pdfs++;return Buffer.from('pdf simulado');};
    return {};
  }};
  vm.runInNewContext(source,ctx);
  const req={params:{evaluationId:id},user:{id:'owner'}};
  const res={status(code){this.code=code;return this;},sendStatus(code){this.code=code;},set(){},setHeader(){},send(){},json(){}};
  await ctx.module.exports.getAccountResult(req,res);
  assert.equal(res.code,404);
  evaluation={id,estado:'en_progreso'};
  await ctx.module.exports.getAccountResult(req,res);
  assert.equal(res.code,409);
  evaluation={id,estado:'completada',resultadoLiberado:false};
  await ctx.module.exports.getAccountResult(req,res);
  assert.equal(res.code,403);
  evaluation.resultadoLiberado=true;
  await ctx.module.exports.getAccountResult(req,res);
  assert.equal(res.code,403);
  await ctx.module.exports.getAccountResultPdf(req,res);
  assert.equal(res.code,404);
  pdfAccess=false;
  await ctx.module.exports.getAccountResultPdf(req,res);
  assert.equal(res.code,403);
  assert.equal(pdfs,0);
  pdfAccess=true;
  await ctx.module.exports.getAccountResultPdf(req,res);
  assert.equal(pdfs,1);
});
