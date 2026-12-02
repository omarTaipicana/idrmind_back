const test=require('node:test');const assert=require('node:assert/strict');
const {createPaymentAccess}=require('../src/security/paymentAccess');
async function run(user,allowed,principal=false){let status=200,called=0,error;const gate=createPaymentAccess({hasPermission:async(id,code)=>{assert.equal(code,'payments.read');if(allowed instanceof Error)throw allowed;return allowed;}},()=>principal)('payments.read');await gate({user},{sendStatus:n=>status=n},e=>{if(e)error=e;else called++});return {status,called,error};}
test('anonymous denied',async()=>assert.equal((await run(null,true)).status,401));
test('legacy admin without grant denied',async()=>assert.equal((await run({id:'a',role:'Administrador'},false)).status,403));
test('custom role grant accepted',async()=>assert.equal((await run({id:'a',role:'student'},true)).called,1));
test('principal recovery access',async()=>assert.equal((await run({id:'a'},false,true)).called,1));
test('database failure never grants access',async()=>{const r=await run({id:'a'},new Error('db'));assert.equal(r.called,0);assert.equal(r.error.message,'db');});
