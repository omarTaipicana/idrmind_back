const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const env = { MOODLE_URL: "https://moodle.example", MOODLE_TOKEN: "test-token" };

function load(file, dependencies) {
  const module = { exports: {} };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, "../src", file), "utf8"), {
    module, require: (name) => dependencies[name], process: { env }, URLSearchParams,
    console: { error() {}, log() {} },
  });
  return module.exports;
}

async function simulate(responses, { smtpFails = false } = {}) {
  const operations = [];
  const writes = [];
  const reply = (op) => {
    operations.push(op);
    assert.ok(Object.hasOwn(responses, op));
    return { data: responses[op] };
  };
  const moodle = load("utils/moodle.js", {
    axios: {
      get: async (_, config) => reply(config.params.wsfunction),
      post: async (_, fields) => reply(fields.get("wsfunction")),
    },
    "./environment": { blockExternal() {} },
  });
  const controller = load("controllers/inscripcion.controllers.js", {
    "../utils/catchError": (handler) => handler,
    "../utils/sendEmail": async ({ html }) => {
      assert.match(html, /course\/view.php\?id=42/);
      writes.push("email");
      if (smtpFails) throw { error: { code: "EAUTH", responseCode: 535 } };
    },
    sequelize: { Op: {} },
    "../models/Inscripcion": {
      findOne: async () => null,
      create: async () => { writes.push("inscription"); return { id: 7 }; },
    },
    "../models/Course": { findByPk: async () => ({ sigla: "course", nombre: "Course" }) },
    "../models/User": { findOne: async () => ({ id: 1, moodleId: 15, update: async (values) => {
      if (values.moodleId) writes.push(`moodleId=${values.moodleId}`);
    } }) },
    "../utils/moodle": moodle,
    "../services/affiliateCore.service": { bindReferral: async () => writes.push("referral") },
  });
  const res = {
    status(code) { this.code = code; return this; },
    json(body) { this.body = body; return this; },
  };
  await controller.create({ app: { get: () => null }, body: { cedula: "0000000000", email: "student@example.com", courseId: 1 } }, res);
  return { operations, writes, res };
}

test("invalid token stops before creating the Moodle user or saving the inscription", async () => {
  const result = await simulate({ core_user_get_users: { errorcode: "invalidtoken" } });
  assert.deepEqual(result.operations, ["core_user_get_users"]);
  assert.deepEqual(result.writes, []);
  assert.equal(result.res.code, 502);
  assert.match(result.res.body.message, /conectar con el aula virtual/);
});

test("failed Moodle enrolment does not save or confirm the inscription", async () => {
  const result = await simulate({
    core_user_get_users: { users: [{ id: 21 }] },
    core_course_get_courses_by_field: { courses: [{ id: 42 }] },
    enrol_manual_enrol_users: { exception: "moodle_exception", errorcode: "wsnoinstance" },
  });
  assert.deepEqual(result.writes, []);
  assert.equal(result.res.code, 502);
  assert.match(result.res.body.message, /completar tu matrícula/);
});

test("successful Moodle enrolment updates the link and confirms the inscription", async () => {
  const result = await simulate({
    core_user_get_users: { users: [] },
    core_user_create_users: [{ id: 21 }],
    core_course_get_courses_by_field: { courses: [{ id: 42 }] },
    enrol_manual_enrol_users: null,
  });
  assert.deepEqual(result.writes, ["moodleId=21", "inscription", "referral", "email"]);
});

test("SMTP rejection leaves the saved inscription confirmed with an email warning", async () => {
  const result = await simulate({
    core_user_get_users: { users: [{ id: 21 }] },
    core_course_get_courses_by_field: { courses: [{ id: 42 }] },
    enrol_manual_enrol_users: null,
  }, { smtpFails: true });
  assert.deepEqual(result.writes, ["moodleId=21", "inscription", "referral", "email"]);
  assert.equal(result.res.code, 201);
  assert.equal(result.res.body.inscripcion.id, 7);
  assert.equal(result.res.body.emailSent, false);
});
