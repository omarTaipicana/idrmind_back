const test = require('node:test');
const assert = require('node:assert/strict');
const { createHmac, randomUUID } = require('node:crypto');
const { evaluateRequirements, readMetrics } = require('../src/utils/certificateAcademic');
const { verifyAssertion } = require('../src/utils/certificateMoodleAssertion');

test('all applicable minimums are inclusive and each shortfall is reported independently', () => {
  const rule = {min_grade:'8.00000', min_class_minutes:60, min_zoom_minutes:30};
  assert.equal(evaluateRequirements(rule,{grade:'8.00000', classSeconds:3600, zoomSeconds:1800}).status,'eligible');
  const result = evaluateRequirements(rule, {grade:9,classSeconds:7200,zoomSeconds:1799});
  assert.equal(result.status,'incomplete');
  assert.deepEqual(result.checks.map(check => check.missing),[0,0,1]);
});

test('missing required data stays unavailable and optional Zoom is ignored', () => {
  const rule = {min_grade:8, min_class_minutes:0, min_zoom_minutes:null};
  assert.equal(evaluateRequirements(rule,{grade:8,classSeconds:0}).status,'eligible');
  assert.equal(evaluateRequirements(rule,{grade:null,classSeconds:0}).status,'unavailable');
  assert.equal(evaluateRequirements({...rule,min_zoom_minutes:20},{grade:8,classSeconds:0}).status,'unavailable');
});

test('Moodle metrics use the configured idle limit and keep working when an optional source fails', async () => {
  const db = {async query(sql, {replacements}) {
    assert.equal(replacements.idle,3600);
    if (sql.includes('mdl_zoom')) throw Error('Plugin unavailable');
    return [[sql.includes('mdl_grade') ? {grade:9} : {seconds:3500}]];
  }};
  const metrics = await readMetrics(db, 123, 456, 60);
  assert.deepEqual(metrics,{grade:9,classSeconds:3500,zoomSeconds:undefined});
  assert.equal(await readMetrics({disabled:true},123,456,60),null);
});

test('the Moodle assertion binds identity, course, type, nonce and a short timestamp', () => {
  const secret = 'private-test-secret-at-least-32-characters';
  const now = Date.now();
  const request = {userId:23,courseId:45,issuedAt:Math.floor(now/1000),nonce:randomUUID(),type:'cert_emp'};
  request.signature = createHmac('sha256',secret)
    .update(['idrmind-certificates-v1',request.userId,request.courseId,request.issuedAt,request.nonce,request.type].join('\n')).digest('hex');
  assert.equal(verifyAssertion(request,secret,now),true);
  for (const change of [{userId:24},{courseId:46},{type:'cert_int'},{nonce:randomUUID()}]) {
    assert.equal(verifyAssertion({...request,...change},secret,now),false);
  }
  assert.equal(verifyAssertion(request,secret,now+61_000),false);
  assert.equal(verifyAssertion(request,'',now),false);
});
