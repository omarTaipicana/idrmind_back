const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '../src/controllers/participantRecord.controllers.js'), 'utf8');
const id = '10000000-0000-4000-8000-000000000001';

async function fetchRecord({codes, participant = {id}, principal = false, query = {}}) {
  const queries = [];
  const db = {query: async (sql, options) => {
    queries.push({sql, ...options});
    if (sql.includes('FROM users')) return [participant ? [participant] : []];
    if (sql.includes('FROM inscripcions')) return [Array.from({length: 16}, (_, index) => ({id: index}))];
    return [[]];
  }};
  const dependencies = {
    '../security/sessionAccess': {effectiveCodes: async () => codes},
    '../utils/sessionSecurity': {isSuperAdmin: () => principal},
    '../utils/connection': db,
  };
  const module = {exports:{}};
  vm.runInNewContext(source, {module, require: name => dependencies[name]});
  const response = {statusCode: 200, headers: {}, status(code) { this.statusCode = code; return this; },
    set(key, value) { this.headers[key] = value; }, json(body) { this.body = body; }};
  await module.exports.getParticipantRecord({params:{id}, user:{id:'operator'}, query}, response);
  return {response, queries};
}

test('participant record queries only sections granted to the operator', async () => {
  const {response, queries} = await fetchRecord({
    codes:['users.read', 'enrollments.read', 'certificates.read'],
    query:{enrollments:'2', payments:'8'},
  });
  assert.equal(response.statusCode, 200);
  assert.deepEqual(Object.keys(response.body.sections), ['enrollments', 'certificates']);
  assert.equal(response.body.canReadAudit, false);
  assert.equal(response.headers['Cache-Control'], 'private, no-store');
  const {enrollments} = response.body.sections;
  assert.equal(enrollments.items.length, 15);
  assert.equal(enrollments.hasMore, true);
  assert.equal(enrollments.page, 2);
  assert.equal(queries[1].replacements.offset, 15);
  assert.equal(queries.length, 3);
  for (const {sql, replacements} of queries.slice(1)) {
    assert.match(sql, /WHERE i\."userId"=:id/);
    assert.equal(replacements.id, id);
  }
});

test('participant record requires directory access and at least one section before reading participant data', async () => {
  for (const codes of [['users.read'], ['payments.read', 'audit.read']]) {
    const {response, queries} = await fetchRecord({codes});
    assert.equal(response.statusCode, 403);
    assert.equal(queries.length, 0);
  }
});

test('principal reads all sections and unknown participants return no section data', async () => {
  const full = await fetchRecord({codes:[], principal:true});
  assert.deepEqual(Object.keys(full.response.body.sections), ['enrollments','payments','certificates','diagnostics']);
  assert.equal(full.response.body.canReadAudit, true);
  const missing = await fetchRecord({codes:[], principal:true, participant:null});
  assert.equal(missing.response.statusCode, 404);
  assert.equal(missing.queries.length, 1);
});
