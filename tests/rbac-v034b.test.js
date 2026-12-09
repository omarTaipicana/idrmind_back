const test=require('node:test');
const assert=require('node:assert/strict');
const {createPaymentUpdateFields}=require('../src/security/paymentUpdateFields');

function run(body, grants=[]) {
  let result;
  const req={body,user:{email:'real@example.test'}};
  const res={status:status=>({json:()=>result=status})};
  const access=code=>(_req,_res,next)=>grants.includes(code)?next():result=403;
  createPaymentUpdateFields(access)(req,res,()=>result=200);
  return {result,body:req.body};
}

test('payment editing and validation each require their own grant',()=>{
  assert.equal(run({observacion:'Revisión'},['payments.update']).result,200);
  assert.equal(run({verificado:true},['payments.update']).result,403);
  assert.equal(run({observacion:'Revisión'},['payments.validate']).result,403);
  assert.equal(run({verificado:true},['payments.validate']).result,200);
  assert.equal(run({verificado:false},['payments.validate']).result,200);
});

test('combined editing and validation requires both grants',()=>{
  const body={verificado:true,entidad:'Banco',idDeposito:'1'};
  assert.equal(run({...body},['payments.update']).result,403);
  assert.equal(run({...body},['payments.validate']).result,403);
  assert.equal(run({...body},['payments.update','payments.validate']).result,200);
});

test('payment update rejects protected financial and structural fields',()=>{
  for(const k of ['iva','subtotal','contificoDocumentoId','inscripcionId','certificadoEmp','curso','affiliateId'])assert.equal(run({[k]:'x'}).result,400);
});

test('archive and restore are independent of edit and permanent deletion',()=>{
  for(const confirmacion of [true,false]){
    assert.equal(run({confirmacion},['payments.update','payments.delete']).result,403);
    assert.equal(run({confirmacion},['payments.archive']).result,200);
    assert.equal(run({confirmacion,verificado:true},['payments.archive','payments.validate']).result,400);
  }
});

test('payment editor identity is taken from authenticated user',()=>{
  assert.equal(run({observacion:'test',usuarioEdicion:'fake'},['payments.update']).body.usuarioEdicion,'real@example.test');
});

test('invalid payment update body denied',()=>{
  for(const b of [null,[],{},'x',{verificado:null},{confirmacion:'invalid'},{usuarioEdicion:'fake'}])assert.equal(run(b).result,400);
});
