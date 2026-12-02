const test=require('node:test');const assert=require('node:assert/strict');const {resolvePermission,createPermissionEngine}=require('../src/security/permissions');
test('default deny',()=>assert.equal(resolvePermission([]),false));
test('grant',()=>assert.equal(resolvePermission([{allowed:true}]),true));
test('explicit deny overrides grant',()=>assert.equal(resolvePermission([{allowed:true},{allowed:false}]),false));
test('parameterized lookup and active role filter',async()=>{const engine=createPermissionEngine({query:async(sql,opts)=>{assert.match(sql,/r.active/);assert.deepEqual(opts.replacements,{userId:'u',code:'payments.read'});return [[{allowed:true}]];}});assert.equal(await engine.hasPermission('u','payments.read'),true);});
test('missing identity does not query',async()=>{const engine=createPermissionEngine({query:()=>{throw Error('unexpected');}});assert.equal(await engine.hasPermission(null,'payments.read'),false);});
test('middleware rejects anonymous and denied',async()=>{const engine=createPermissionEngine({query:async()=>[[]]});let status;const res={sendStatus:s=>status=s};await engine.requirePermission('payments.read')({},res,()=>assert.fail());assert.equal(status,401);await engine.requirePermission('payments.read')({user:{id:'u'}},res,()=>assert.fail());assert.equal(status,403);});
test('database error fails closed',async()=>{const err=Error('offline');const engine=createPermissionEngine({query:async()=>{throw err;}});await engine.requirePermission('payments.read')({user:{id:'u'}},{},e=>assert.equal(e,err));});
