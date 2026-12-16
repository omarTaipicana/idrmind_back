const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

function controller() {
  const calls = [];
  const module = { exports: {} };
  const dependencies = {
    "../utils/catchError": (handler) => handler,
    "../utils/connection": {
      query: async (sql, options) => {
        calls.push({ sql, options });
        return [[{ firstName: "Ana", lastName: "López", cI: "123" }]];
      },
    },
    "../models/Inscripcion": {
      findAll: async (options) => {
        calls.push({ legacy: options });
        return [{ id: "existing-inscription" }];
      },
    },
    "../models/User": {},
    "../utils/moodle": {},
    sequelize: { Op: {} },
  };
  const source = fs.readFileSync(path.join(__dirname, "../src/controllers/inscripcion.controllers.js"), "utf8");
  vm.runInNewContext(source, { module, require: (name) => dependencies[name] });
  return {
    calls,
    request: (query) => module.exports.getAll({ query }, { json: (value) => value }),
  };
}

test("inscription autocomplete waits for at least three characters", async () => {
  const app = controller();
  const result = await app.request({ suggestions: "1", search: " A " });
  assert.equal(result.length, 0);
  assert.equal(app.calls.length, 0);
});

test("inscription autocomplete uses a parameterized, limited lookup of enrolled users", async () => {
  const app = controller();
  const [result] = await app.request({ suggestions: "1", search: " Ana " });
  assert.match(app.calls[0].sql, /EXISTS \(SELECT 1 FROM inscripcions/);
  assert.match(app.calls[0].sql, /LIMIT 10/);
  assert.equal(app.calls[0].options.replacements.search, "Ana");
  assert.deepEqual(result.user, { firstName: "Ana", lastName: "López", cI: "123" });
});

test("existing inscription list keeps its previous response for exports", async () => {
  const app = controller();
  const [result] = await app.request({});
  assert.equal(result.id, "existing-inscription");
  assert.ok(app.calls[0].legacy);
});
