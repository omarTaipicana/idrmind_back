const axios = require("axios");
const { blockExternal } = require("./environment");

class MoodleRegistrationError extends Error {
  constructor(code, operation) {
    super(code);
    this.code = code;
    this.operation = operation;
  }
}

async function requestMoodle(operation, method, params) {
  blockExternal("Moodle API");
  const { MOODLE_URL, MOODLE_TOKEN } = process.env;
  if (!MOODLE_URL || !MOODLE_TOKEN) {
    throw new MoodleRegistrationError("MOODLE_INTEGRATION_UNAVAILABLE", operation);
  }

  const url = `${MOODLE_URL.replace(/\/+$/, "")}/webservice/rest/server.php`;
  const fields = { ...params, wstoken: MOODLE_TOKEN, wsfunction: operation, moodlewsrestformat: "json" };
  let data;
  try {
    const response = method === "get"
      ? await axios.get(url, { params: fields })
      : await axios.post(url, new URLSearchParams(fields));
    data = response.data;
  } catch (error) {
    const code = error.response?.data?.errorcode === "invalidtoken"
      ? "MOODLE_AUTH_FAILED"
      : "MOODLE_INTEGRATION_UNAVAILABLE";
    throw new MoodleRegistrationError(code, operation);
  }

  if (data?.errorcode === "invalidtoken") {
    throw new MoodleRegistrationError("MOODLE_AUTH_FAILED", operation);
  }
  if (data?.exception || data?.errorcode) {
    throw new MoodleRegistrationError("MOODLE_REGISTRATION_FAILED", operation);
  }

  return data;
}

async function crearUsuarioMoodle({ cedula, nombres, apellidos, email }) {
  const lookup = "core_user_get_users";
  const result = await requestMoodle(lookup, "get", {
    criteria: [{ key: "username", value: cedula }],
  });
  if (!Array.isArray(result?.users)) {
    throw new MoodleRegistrationError("MOODLE_INTEGRATION_UNAVAILABLE", lookup);
  }
  if (result.users[0]?.id) return result.users[0];

  const operation = "core_user_create_users";
  const users = await requestMoodle(operation, "post", {
    "users[0][username]": cedula,
    "users[0][password]": `iDr.${cedula}*`,
    "users[0][firstname]": nombres,
    "users[0][lastname]": apellidos,
    "users[0][email]": email,
  });
  if (!Array.isArray(users) || !users[0]?.id) {
    throw new MoodleRegistrationError("MOODLE_REGISTRATION_FAILED", operation);
  }
  return users[0];
}

async function getMoodleCourseId(shortname) {
  const operation = "core_course_get_courses_by_field";
  const result = await requestMoodle(operation, "get", { field: "shortname", value: shortname });
  if (!Array.isArray(result?.courses)) {
    throw new MoodleRegistrationError("MOODLE_INTEGRATION_UNAVAILABLE", operation);
  }
  if (!result.courses[0]?.id) {
    throw new MoodleRegistrationError("MOODLE_COURSE_NOT_FOUND", operation);
  }
  return result.courses[0].id;
}

async function inscribirUsuarioCurso({ userId, courseShortname }) {
  const courseId = await getMoodleCourseId(courseShortname);
  const operation = "enrol_manual_enrol_users";
  const result = await requestMoodle(operation, "post", {
    "enrolments[0][roleid]": 5,
    "enrolments[0][userid]": userId,
    "enrolments[0][courseid]": courseId,
  });
  // Moodle returns JSON null for successful manual enrolment.
  if (result !== null) {
    throw new MoodleRegistrationError("MOODLE_REGISTRATION_FAILED", operation);
  }
  return courseId;
}

async function registrarUsuarioEnCurso(details) {
  const usuario = await crearUsuarioMoodle(details);
  const courseId = await inscribirUsuarioCurso({
    userId: usuario.id,
    courseShortname: details.courseShortname,
  });
  return { usuario, courseId };
}

module.exports = {
  MoodleRegistrationError,
  crearUsuarioMoodle,
  inscribirUsuarioCurso,
  registrarUsuarioEnCurso,
  getMoodleCourseId,
};
