const test=require('node:test');const assert=require('node:assert/strict');const {pageAccess,effectiveCodes}=require('../src/security/sessionAccess');
const no=()=>false,yes=()=>true;
test('student without grants sees no administrative pages',()=>assert.ok(Object.values(pageAccess({role:'student'},[],no,no)).every(v=>!v)));
test('custom payment reader sees only read-only payment page',()=>{const p=pageAccess({role:'student'},['payments.read'],no,no);assert.equal(p.payments,true);assert.equal(p.paymentManagement,false);assert.equal(p.secretary,false);});
test('legacy admin without grant cannot see payments',()=>assert.equal(pageAccess({role:'Administrador'},[],no,yes).payments,false));
test('payment management requires both grants and legacy eligibility',()=>{const codes=['payments.read','payments.update','payments.delete','payments.issue_certificate','payments.issue_diagnosis','enrollments.read'];assert.equal(pageAccess({role:'student'},codes,no,no).paymentManagement,false);assert.equal(pageAccess({role:'Administrador'},codes,no,yes).paymentManagement,true);});
test('principal retains recovery pages',()=>assert.ok(Object.values(pageAccess({},[],yes,yes)).every(Boolean)));
test('effective query parameterized and explicit deny overrides active grants',async()=>{const codes=await effectiveCodes({query:async(sql,opts)=>{assert.match(sql,/NOT EXISTS/);assert.match(sql,/NOT u.allowed/);assert.match(sql,/r.active/);assert.deepEqual(opts.replacements,{id:'u',principal:false});return [[{code:'payments.read'}]];}},{id:'u'},no);assert.deepEqual(codes,['payments.read']);});
test('effective query failure propagates',async()=>assert.rejects(effectiveCodes({query:async()=>{throw Error('offline');}},{id:'u'},no),/offline/));

test('partial payment manager falls back to read only',()=>{const all=['payments.read','payments.update','payments.delete','payments.issue_certificate','payments.issue_diagnosis','enrollments.read'];for(const code of all.slice(1)){const p=pageAccess({role:'Administrador'},all.filter(x=>x!==code),no,yes);assert.equal(p.payments,true);assert.equal(p.paymentManagement,false);}});

test('custom profiles see dashboards for the data they can read', () => {
  for (const code of ['payments.read', 'enrollments.read', 'psychometric.read']) {
    const pages = pageAccess({ role: 'student' }, [code], no, no);
    assert.equal(pages.dashboard, true);
    assert.equal(pages.psychometric, code === 'psychometric.read');
  }
  assert.equal(pageAccess({ role: 'Administrador' }, [], no, yes).dashboard, false);
  assert.equal(pageAccess({}, ['psychometric.manage'], no, no).psychometric, false);
});

test('affiliate read opens administration without a legacy role or write access', () => {
  assert.equal(pageAccess({ role: 'student' }, ['affiliates.read'], no, no).affiliates, true);
  assert.equal(pageAccess({ role: 'Administrador' }, ['affiliates.manage'], no, yes).affiliates, false);
});

test('organization administration opens for effective readers and the principal', () => {
  assert.equal(pageAccess({role:'student'}, ['organizations.read'], no, no).organizations, true);
  assert.equal(pageAccess({role:'Administrador'}, ['organizations.manage'], no, yes).organizations, false);
  assert.equal(pageAccess({}, [], yes, no).organizations, true);
});
