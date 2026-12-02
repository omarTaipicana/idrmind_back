const test=require('node:test');const assert=require('node:assert/strict');const {createPaymentUpdateFields}=require('../src/security/paymentUpdateFields');
function run(body,grant=false){let result;const req={body,user:{email:'real@example.test'}};const res={status:n=>({json:()=>result=n})};createPaymentUpdateFields(code=>{assert.equal(code,'payments.delete');return (q,r,next)=>grant?next():result=403;})(req,res,()=>result=200);return {result,body:req.body};}
test('payment update accepts ordinary validation fields',()=>assert.equal(run({verificado:true,entidad:'Banco',idDeposito:'1'}).result,200));
test('payment update rejects protected financial and structural fields',()=>{for(const k of ['iva','subtotal','contificoDocumentoId','inscripcionId','certificadoEmp','curso','affiliateId'])assert.equal(run({[k]:'x'}).result,400);});
test('payment archive and restore require delete permission as well',()=>{for(const confirmacion of [true,false]){assert.equal(run({confirmacion}).result,403);assert.equal(run({confirmacion},true).result,200);}});
test('payment editor identity is taken from authenticated user',()=>assert.equal(run({usuarioEdicion:'fake'}).body.usuarioEdicion,'real@example.test'));
test('invalid payment update body denied',()=>{for(const b of [null,[],{},'x'])assert.equal(run(b).result,400);});
