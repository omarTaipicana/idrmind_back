const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const source = fs.readFileSync(require.resolve('../src/controllers/pagos.controllers'),'utf8');

function fixture({failAudit=false, released=false} = {}) {
 const tx={LOCK:{UPDATE:'UPDATE'}};
 const traces=[];
 const evaluation={
  id:'diagnosis',estado:'completada',resultado:{private:'diagnóstico confidencial'},personalityId:'test',
  resultadoLiberado:released,inscripcion:{courseId:'course',user:{email:'test@example.test'}},
  async reload({transaction}){assert.equal(transaction,tx);},
  async update(data,options) {
   if(data.resultadoLiberado!==undefined)assert.equal(options.transaction,tx);
   Object.assign(this,data);
  },
 };
 const controllers={
  Pagos:{findByPk:async id=>({id,verificado:true,cert_emp:true,inscripcionId:'enrollment',tipoPago:'test_psicometrico',psychometricEvaluationId:'diagnosis'})},
  Inscripcion:{findByPk:async()=>({id:'enrollment',courseId:'course',userId:'student'})},
  User:{findByPk:async()=>({email:'test@example.test'})},
  Course:{findByPk:async()=>({sigla:'demo',nombre:'Demo'})},
  Certificado:{findOne:async()=>null,async create(_data,{transaction}){assert.equal(transaction,tx);return {id:'certificate'};}},
  PsychometricEvaluation:{findByPk:async()=>evaluation},
  PsychometricAccessToken:{async update(_data,{transaction}){assert.equal(transaction,tx);},async create(data,{transaction}){assert.equal(transaction,tx);assert.ok(data.tokenHash);}},
 };
 const mocks={
  '../utils/catchError':handler=>handler,
  '../utils/connection':{async transaction(callback){const result=await callback(tx);traces.push('commit');return result;}},
  '../utils/generarCertificado':async()=>({fileName:'demo.pdf',dataCertificado:{inscripcionId:'enrollment',cursoSigla:'demo'}}),
  '../utils/certificateEligibility':async()=>{},
  '../utils/couponPricing':{selected:()=>true},
  '../utils/sendEmail':async()=>{traces.push('email');},
  '../services/auditLog.service':{async recordAudit(event,transaction){
   assert.equal(transaction,tx);
   traces.push(event);
   if(failAudit) throw Error('audit unavailable');
  }},
  crypto:require('node:crypto'),
 };
 const context={module:{exports:{}},require:id=>mocks[id]||controllers[id.split('/').at(-1)]||{},process:{env:{}},console:{log(){},error(){}}};
 vm.runInNewContext(source,context);
 const req={params:{id:'payment'},user:{id:'actor'},body:{},protocol:'https',get:()=> 'example.test',app:{get:()=>null}};
 const res={status(code){this.code=code;return this;},json(body){this.body=body;}};
 return {api:context.module.exports,req,res,traces};
}

test('paid certificate audited atomically before sending email',async()=>{
 const {api,req,res,traces}=fixture();
 await api.certificado(req,res);
 assert.equal(res.code,200);
 assert.equal(traces[0].action,'certificate_issued');
 assert.equal(traces[0].entityId,'certificate');
 assert.equal(traces[0].actorId,'actor');
 assert.deepEqual(traces.slice(1),['commit','email']);
});

test('diagnosis audit omits result content and access token',async()=>{
 const {api,req,res,traces}=fixture();
 await api.generatePsychometricResult(req,res);
 assert.equal(traces[0].action,'diagnosis_released');
 assert.equal(traces[0].entityId,'diagnosis');
 assert.equal(JSON.stringify(traces[0].details),'{"source":"payment","paymentId":"payment"}');
 assert.deepEqual(traces.slice(1),['commit','email']);
});

test('failed diagnostic audit prevents commit and email',async()=>{
 const {api,req,res,traces}=fixture({failAudit:true,released:true});
 await assert.rejects(api.generatePsychometricResult(req,res),/audit unavailable/);
 assert.equal(traces[0].action,'diagnosis_access_renewed');
 assert.equal(traces.length,1);
});
