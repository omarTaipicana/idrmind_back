const catchError = require("../utils/catchError");
const User = require("../models/User");
const sequelizeM = require("../utils/connectionM");

const bcrypt = require("bcrypt");
const jwt = require("jsonwebtoken");
const sendEmail = require("../utils/sendEmail");
const EmailCode = require("../models/EmailCode");
const Course = require("../models/Course");
const Inscripcion = require("../models/Inscripcion");
const Pagos = require("../models/Pagos");
const Certificado = require("../models/Certificado");
const PsychometricEvaluation = require("../models/PsychometricEvaluation");
const sequelize = require("../utils/connection");
const { activityRule, defaultIdleMinutes } = require('../utils/certificateAcademic');
const { validateSession, isSuperAdmin } = require("../utils/sessionSecurity");

// Normaliza URLs de certificados antiguos (rutas relativas) sin modificar registros.
const normalizeCertificateUrl = (url) => {
  if (!url) return url;
  if (/^https?:\/\//i.test(url)) return url;
  const base = (process.env.PUBLIC_API_URL || process.env.API_URL || "http://localhost:8081").replace(/\/+$/, "");
  return `${base}/${String(url).replace(/^\/+/, "")}`;
};
const certificateView = (c) => ({
  id: c.id,
  tipo: c.tipo || "cert_emp",
  grupo: c.grupo,
  fecha: c.createdAt,
  url: normalizeCertificateUrl(c.url),
});
const certificateGroups = (certificados) => {
  const groups = {};
  certificados.forEach((c) => {
    if (!c.inscripcionId) return;
    const key = String(c.inscripcionId);
    (groups[key] ||= []).push(c);
  });
  Object.values(groups).forEach((list) => list.sort((a,b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0)));
  return groups;
};

// ========================== GET ALL USERS ==========================

const getAll = catchError(async (req, res) => {
  try {
    const {
      search,
      cedula,
      notaFinal,
      matriculado,
      acces,
      pagos,
      certificado,
      curso,
      page = 1,
      limit = 15,
      ordenFecha = "desc",
      tipoInscripcion,
    } = req.query;

    if (tipoInscripcion !== undefined && !["curso", "test_psicotecnico"].includes(tipoInscripcion)) {
      return res.status(400).json({ message: "Tipo de inscripción inválido." });
    }
    const testOnly = tipoInscripcion === "test_psicotecnico";

    // --- 1. Usuarios locales
    const users = await User.findAll({ raw: true, attributes: { exclude: ["password"] } });
    if (!users || users.length === 0) {
      return res.json({
        total: 0,
        page: parseInt(page),
        limit: parseInt(limit),
        totalPages: 0,
        data: [],
      });
    }

    const emails = testOnly ? [] : users
      .map((u) => (u.email || "").toLowerCase())
      .filter(Boolean);

    // --- 2. Usuarios Moodle
    let moodleUsers = [];
    let moodleUserMap = {};
    let moodleUserIds = [];
    if (emails.length && !sequelizeM.disabled) {
      const [moodleUsersRes] = await sequelizeM.query(
        `
        SELECT id, LOWER(email) as email, lastaccess
        FROM mdl_user
        WHERE deleted = 0 AND suspended = 0
          AND email IN (?)
      `,
        { replacements: [emails] }
      );
      moodleUsers = moodleUsersRes || [];
      moodleUsers.forEach((m) => {
        moodleUserMap[(m.email || "").toLowerCase()] = m;
      });
      moodleUserIds = moodleUsers.map((u) => u.id);
    }

    // --- 3. Cursos matriculados
    let enrolments = [];
    if (moodleUserIds.length) {
      const [enrolRes] = await sequelizeM.query(
        `
        SELECT ue.userid, c.id AS courseid, c.shortname AS curso
        FROM mdl_user_enrolments ue
        JOIN mdl_enrol e ON ue.enrolid = e.id
        JOIN mdl_course c ON e.courseid = c.id
        WHERE ue.userid IN (?)
      `,
        { replacements: [moodleUserIds] }
      );
      enrolments = enrolRes || [];
    }

    const enrolMap = {};
    enrolments.forEach((e) => {
      const uid = String(e.userid);
      if (!enrolMap[uid]) enrolMap[uid] = {};
      enrolMap[uid][String(e.curso)] = { courseid: e.courseid };
    });

    // --- 4. Notas mod y finales
    let grades = [];
    let finalGrades = [];
    if (moodleUserIds.length) {
      const [gradesRes] = await sequelizeM.query(
        `
        SELECT gg.userid, gi.courseid, gi.itemname, gg.finalgrade
        FROM mdl_grade_grades gg
        JOIN mdl_grade_items gi ON gg.itemid = gi.id
        WHERE gg.userid IN (?) AND gi.itemtype='mod'
      `,
        { replacements: [moodleUserIds] }
      );
      grades = gradesRes || [];

      const [finalGradesRes] = await sequelizeM.query(
        `
        SELECT gg.userid, gi.courseid, gg.finalgrade
        FROM mdl_grade_grades gg
        JOIN mdl_grade_items gi ON gg.itemid = gi.id
        WHERE gg.userid IN (?) AND gi.itemtype='course'
      `,
        { replacements: [moodleUserIds] }
      );
      finalGrades = finalGradesRes || [];
    }

    const userCourseGradesMap = {};
    // Mapear notas por usuario → curso → ítem
    grades.forEach(({ userid, courseid, itemname, finalgrade }) => {
      if (
        !itemname ||
        itemname.trim() === "" ||
        itemname.toLowerCase() === "null"
      )
        return; // ignorar keys inválidas
      const uid = String(userid);
      const cid = String(courseid);
      if (!userCourseGradesMap[uid]) userCourseGradesMap[uid] = {};
      if (!userCourseGradesMap[uid][cid]) userCourseGradesMap[uid][cid] = {};
      userCourseGradesMap[uid][cid][itemname.trim()] =
        finalgrade !== null ? String(finalgrade) : null;
    });

    // Nota final
    finalGrades.forEach(({ userid, courseid, finalgrade }) => {
      const uid = String(userid);
      const cid = String(courseid);
      if (!userCourseGradesMap[uid]) userCourseGradesMap[uid] = {};
      if (!userCourseGradesMap[uid][cid]) userCourseGradesMap[uid][cid] = {};
      if (finalgrade !== null) {
        userCourseGradesMap[uid][cid]["Nota Final"] = String(finalgrade);
      }
    });



    const formatHMS = (totalSeconds = 0) => {
      const seconds = Number(totalSeconds || 0);
      const h = Math.floor(seconds / 3600);
      const m = Math.floor((seconds % 3600) / 60);
      const s = seconds % 60;

      return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
    };

    const userCourseTimeMap = {};
    const userCourseZoomTimeMap = {};

    if (moodleUserIds.length) {
      const activity = await activityRule(sequelize);
      const idleSeconds = (activity?.idle_minutes ?? defaultIdleMinutes) * 60;
      const [activityRes] = await sequelizeM.query(
        `
    SELECT
      userid,
      courseid,
      SUM(total_seconds) AS total_seconds
    FROM (
      SELECT
        userid,
        courseid,
        CASE
          WHEN LEAD(timecreated) OVER (PARTITION BY userid, courseid ORDER BY timecreated) - timecreated BETWEEN 1 AND ?
          THEN LEAD(timecreated) OVER (PARTITION BY userid, courseid ORDER BY timecreated) - timecreated
          ELSE 0
        END AS total_seconds
      FROM mdl_logstore_standard_log
      WHERE userid IN (?)
        AND courseid > 0
    ) t
    GROUP BY userid, courseid
    `,
        { replacements: [idleSeconds, moodleUserIds] }
      );

      activityRes.forEach((row) => {
        const uid = String(row.userid);
        const cid = String(row.courseid);
        if (!userCourseTimeMap[uid]) userCourseTimeMap[uid] = {};
        userCourseTimeMap[uid][cid] = {
          totalSeconds: Number(row.total_seconds || 0),
        };
      });

      const [zoomRes] = await sequelizeM.query(
        `
    SELECT 
      zmp.userid,
      z.course AS courseid,
      SUM(COALESCE(zmp.duration, 0)) AS total_seconds
    FROM mdl_zoom_meeting_participants zmp
    JOIN mdl_zoom_meeting_details zmd ON zmp.detailsid = zmd.id
    JOIN mdl_zoom z ON zmd.zoomid = z.id
    WHERE zmp.userid IN (?)
    GROUP BY zmp.userid, z.course
    `,
        { replacements: [moodleUserIds] }
      );

      zoomRes.forEach((row) => {
        const uid = String(row.userid);
        const cid = String(row.courseid);
        if (!userCourseZoomTimeMap[uid]) userCourseZoomTimeMap[uid] = {};
        userCourseZoomTimeMap[uid][cid] = {
          totalSeconds: Number(row.total_seconds || 0),
        };
      });
    }



    // --- 5. Catálogo para identificar cursos y diagnósticos
    const allCourses = await Course.findAll({ raw: true });
    const coursesById = new Map(allCourses.map((course) => [String(course.id), course]));
    const coursesByCode = new Map(allCourses.map((course) => [String(course.sigla), course]));

    // --- 6. Inscripciones + pagos + certificados
    const [inscripcionesData, pagosData, certificadosData] = await Promise.all([
      Inscripcion.findAll({ raw: true }),
      Pagos.findAll({
        raw: true,
        where: { confirmacion: true }, // 👈 solo pagos confirmados
      }),
      testOnly ? [] : Certificado.findAll({ raw: true }),
    ]);

    const inscMap = {};
    inscripcionesData.forEach((i) => {
      const key = String(i.userId);
      if (!inscMap[key]) inscMap[key] = [];
      inscMap[key].push(i);
    });

    const pagosMap = {};
    pagosData.forEach((p) => {
      const key = String(p.inscripcionId);
      if (!pagosMap[key]) pagosMap[key] = [];
      pagosMap[key].push(p);
    });


    const certMap = certificateGroups(certificadosData);



    // --- 7. Filtros
    const hasCourseFilters = Boolean(tipoInscripcion) || [
      notaFinal,
      matriculado,
      acces,
      pagos,
      certificado,
      curso,
    ].some((v) => v !== undefined && v !== "");

    const result = [];

    for (const user of users) {
      const uidStr = String(user.id);
      const moodleUser = moodleUserMap[(user.email || "").toLowerCase()];
      const userInscripciones = inscMap[uidStr] || [];

      if (search) {
        const fullName = `${user.grado || user.grado || ""} ${user.firstName || user.firstname || ""
          } ${user.lastName || user.lastname || ""}`.trim();
        if (!fullName.toLowerCase().includes(String(search).toLowerCase()))
          continue;
      }
      if (
        cedula &&
        !String(user.cI || user.cedula || "").includes(String(cedula))
      )
        continue;

      const coursesWithData = userInscripciones
        .filter(insc => {
          if (!tipoInscripcion) return true;
          const course = coursesById.get(String(insc.courseId)) || coursesByCode.get(String(insc.curso));
          return (course?.tipo || "curso") === tipoInscripcion;
        })
        .map((insc) => {
          const course = coursesById.get(String(insc.courseId)) || coursesByCode.get(String(insc.curso));
          if (course?.tipo === "test_psicotecnico") {
            const pagos = (pagosMap[String(insc.id)] || []).filter((pago) => pago.tipoPago === "test_psicometrico");
            return {
              ...insc,
              fullname: course.nombre,
              tipo: course.tipo,
              pagado: pagos.some((pago) => pago.verificado === true),
              pagos,
            };
          }

          const enrolData =
            moodleUser && enrolMap[String(moodleUser.id)]?.[String(insc.curso)]
              ? enrolMap[String(moodleUser.id)][String(insc.curso)]
              : null;

          const gradesObj =
            enrolData && userCourseGradesMap[String(moodleUser?.id)]
              ? userCourseGradesMap[String(moodleUser.id)][
              String(enrolData.courseid)
              ] || {}
              : {};




          const activityData =
            moodleUser && enrolData
              ? userCourseTimeMap[String(moodleUser.id)]?.[
              String(enrolData.courseid)
              ]
              : null;

          const zoomData =
            moodleUser && enrolData
              ? userCourseZoomTimeMap[String(moodleUser.id)]?.[
              String(enrolData.courseid)
              ]
              : null;

          const tiempoActividadSegundos = Number(activityData?.totalSeconds || 0);
          const tiempoZoomSegundos = Number(zoomData?.totalSeconds || 0);
          const tiempoTotalSegundos = tiempoActividadSegundos + tiempoZoomSegundos;

          gradesObj["Tiempo Actividad Curso"] = formatHMS(tiempoActividadSegundos);
          gradesObj["Tiempo Actividad Minutos"] = Math.floor(tiempoActividadSegundos / 60);

          gradesObj["Tiempo Zoom"] = formatHMS(tiempoZoomSegundos);
          gradesObj["Tiempo Zoom Minutos"] = Math.floor(tiempoZoomSegundos / 60);

          gradesObj["Tiempo Total Curso"] = formatHMS(tiempoTotalSegundos);
          gradesObj["Tiempo Total Minutos"] = Math.floor(tiempoTotalSegundos / 60);



          const pagosList = pagosMap[String(insc.id)] || [];



          const certList = certMap[String(insc.id)] || [];
          const cert = certList[0];
          const certData = cert
            ? { grupo: cert.grupo, fecha: cert.createdAt, url: normalizeCertificateUrl(cert.url), tipo: cert.tipo || "cert_emp" }
            : null;



          return {
            curso: insc.curso,
            fullname: course?.nombre || insc.curso,
            tipo: "curso",
            moodleAvailable: !sequelizeM.disabled,
            matriculado: !!enrolData,
            acces: !!(moodleUser?.lastaccess && moodleUser.lastaccess !== 0),
            grades: gradesObj,
            id: insc.id,
            aceptacion: insc.aceptacion,
            observacion: insc.observacion,
            usuarioEdicion: insc.usuarioEdicion,
            createdAt: insc.createdAt,
            updatedAt: insc.updatedAt,
            courseId: insc.courseId,
            userId: insc.userId,
            pagos: pagosList,
            certificado: certData,
            certificados: certList.map(certificateView),
          };
        })
        .filter((courseItem) => {
          if (courseItem.tipo === "test_psicotecnico") {
            if (!testOnly && [notaFinal, matriculado, acces, certificado].some((value) => value === "true" || value === "false")) return false;
            if (!testOnly && curso && String(courseItem.curso) !== String(curso)) return false;
            if (pagos === "true") return courseItem.pagado;
            if (pagos === "false") return !courseItem.pagado;
            return true;
          }

          // --- filtro Nota Final
          if (notaFinal === "true") {
            const nf = courseItem.grades?.["Nota Final"];
            const nfNum =
              nf !== null && nf !== undefined ? parseFloat(nf) : null;
            if (nfNum === null || isNaN(nfNum) || nfNum < 7) return false;
          }
          if (notaFinal === "false") {
            const nf = courseItem.grades?.["Nota Final"];
            const nfNum =
              nf !== null && nf !== undefined ? parseFloat(nf) : null;
            if (nfNum === null || isNaN(nfNum) || nfNum >= 7) return false;
          }

          // --- otros filtros
          if (matriculado === "true" && !courseItem.matriculado) return false;
          if (matriculado === "false" && courseItem.matriculado) return false;
          if (acces === "true" && !courseItem.acces) return false;
          if (acces === "false" && courseItem.acces) return false;
          if (
            pagos === "true" &&
            !(courseItem.pagos && courseItem.pagos.length)
          )
            return false;
          if (pagos === "false" && courseItem.pagos && courseItem.pagos.length)
            return false;
          if (certificado === "true" && !courseItem.certificado?.url)
            return false;
          if (certificado === "false" && courseItem.certificado?.url)
            return false;
          if (curso && String(courseItem.curso) !== String(curso)) return false;

          return true;
        });

      if (hasCourseFilters) {
        if (coursesWithData.length)
          result.push({ ...user, courses: coursesWithData });
      } else {
        result.push({ ...user, courses: coursesWithData });
      }
    }

    result.sort((a, b) => {
      const fechaA = new Date(a.createdAt);
      const fechaB = new Date(b.createdAt);

      return ordenFecha === "asc"
        ? fechaA - fechaB
        : fechaB - fechaA;
    });

    // --- 8. Paginación
    const total = result.length;
    const pageInt = Math.max(1, parseInt(page));
    const limitInt = Math.max(1, parseInt(limit));
    const start = (pageInt - 1) * limitInt;
    const end = start + limitInt;

    res.json({
      total,
      page: pageInt,
      limit: limitInt,
      totalPages: Math.ceil(total / limitInt),
      data: result.slice(start, end),
    });
  } catch (error) {
    console.error("Error en getAll optimizado:", error);
    res.status(500).json({ error: "Error al obtener los datos." });
  }
});




const create = catchError(async (req, res) => {
  const { cI, email, password, firstName, lastName, frontBaseUrl, empresaId } = req.body;

  const empresaIdFinal =
    empresaId && String(empresaId).trim()
      ? String(empresaId).trim()
      : null;


  // Buscar usuario existente por email
  let user = await User.findOne({ where: { email } });
  const crypto = require("crypto");

  if (user) {
    // Si ya tiene contraseña o está verificado → error
    if (user.password) {
      return res
        .status(400)
        .json({ message: "Ya existe un usuario registrado con este email" });
    }

    // Si existe pero no tiene contraseña → actualizar contraseña y nombres
    const hashedPassword = await bcrypt.hash(password, 10);
    await user.update({
      password: hashedPassword,
      firstName,
      lastName,
      empresaId: empresaIdFinal,
    });
    // Crear código de verificación y enviar correo
    const code = crypto.randomBytes(32).toString("hex");
    const link = `${frontBaseUrl}/${code}`;

    await EmailCode.create({ code, userId: user.id });

    await sendEmail({
      to: email,
      subject: "Verificación de correo electrónico - iDr.Mind",
      html: `
      <div style="font-family: Arial, sans-serif; background-color: #f0f8ff; padding: 20px; color: #333;">
        <div style="max-width: 600px; margin: 0 auto; background-color: #ffffff; border-radius: 10px; box-shadow: 0 2px 10px rgba(0, 0, 0, 0.1); overflow: hidden;">
          
           <!-- Encabezado -->
    <div style="text-align: center; background: linear-gradient(135deg, #0a2540, #174a8c); padding: 25px;">
      <img src="https://res.cloudinary.com/dfq3tzlki/image/upload/v1760413741/1_qvykyo.png" alt="iDr.Mind" style="width: 160px;" />
    </div>

          <!-- Cuerpo del mensaje -->
          <div style="padding: 30px; text-align: center;">
            <h1 style="color: #007BFF;">Hola ${firstName} ${lastName},</h1>
          <h2 style="font-weight: normal;">Gracias por registrarte en <strong>iDr.Mind</strong></h2>
            <p style="font-size: 16px; line-height: 1.6;">
              Para completar la verificación de tu cuenta, por favor haz clic en el siguiente botón:
            </p>

            <!-- Botón de verificación -->
            <a href="${link}" style="display: inline-block; padding: 12px 24px; background-color: #0a2540; color: white; font-size: 16px; font-weight: bold; border-radius: 8px; text-decoration: none; margin-top: 20px;">
              Verificar cuenta
            </a>

            <p style="margin-top: 30px; font-size: 14px; color: #666;">
              Si tú no solicitaste este cambio, puedes ignorar este mensaje.
            </p>
          </div>

          <!-- Pie -->
          <div style="background-color: #f0f0f0; text-align: center; padding: 15px; font-size: 12px; color: #999;">
            © ${new Date().getFullYear()} iDr.Mind. Todos los derechos reservados.
          </div>

        </div>
      </div>
      `,
    });

    return res
      .status(200)
      .json({ user, message: "Contraseña actualizada y correo enviado" });
  }

  // Si no existe → crear usuario nuevo
  const hashedPassword = await bcrypt.hash(password, 10);
  const newUser = await User.create({
    cI,
    email,
    password: hashedPassword,
    firstName,
    lastName,
    empresaId: empresaIdFinal,
    isVerified: false,
  });

  const code = crypto.randomBytes(32).toString("hex");
  const link = `${frontBaseUrl}/${code}`;

  await EmailCode.create({ code, userId: newUser.id });

  await sendEmail({
    to: email,
    subject: "Verificación de correo electrónico - iDr.Mind",
    html: `
    <div style="font-family: Arial, sans-serif; background-color: #f0f8ff; padding: 20px; color: #333;">
      <div style="max-width: 600px; margin: 0 auto; background-color: #ffffff; border-radius: 10px; box-shadow: 0 2px 10px rgba(0, 0, 0, 0.1); overflow: hidden;">
        
     <!-- Encabezado -->
    <div style="text-align: center; background: linear-gradient(135deg, #0a2540, #174a8c); padding: 25px;">
      <img src="https://res.cloudinary.com/dfq3tzlki/image/upload/v1760413741/1_qvykyo.png" alt="iDr.Mind" style="width: 160px;" />
    </div>

        <!-- Cuerpo del mensaje -->
        <div style="padding: 30px; text-align: center;">
          <h1 style="color: #007BFF;">Hola ${firstName} ${lastName},</h1>
          <h2 style="font-weight: normal;">Gracias por registrarte en <strong>iDr.Mind</strong></h2>
          <p style="font-size: 16px; line-height: 1.6;">
            Para completar tu registro y activar tu cuenta, por favor haz clic en el siguiente botón para verificar tu correo electrónico:
          </p>

          <!-- Botón de verificación -->
          <a href="${link}" style="display: inline-block; padding: 12px 24px; background-color: #0a2540; color: white; font-size: 16px; font-weight: bold; border-radius: 8px; text-decoration: none; margin-top: 20px;">
            Verificar cuenta
          </a>

          <p style="margin-top: 30px; font-size: 14px; color: #666;">
            Si tú no solicitaste este registro, puedes ignorar este mensaje.
          </p>
        </div>

        <!-- Pie -->
        <div style="background-color: #f0f0f0; text-align: center; padding: 15px; font-size: 12px; color: #999;">
          © ${new Date().getFullYear()} iDr.Mind. Todos los derechos reservados.
        </div>

      </div>
    </div>
    `,
  });

  return res
    .status(201)
    .json({ user: newUser, message: "Usuario creado y correo enviado" });
});

// ========================== GET ONE USER (Optimizado) ==========================
const getOne = catchError(async (req, res) => {
  try {
    const { id } = req.params;

    // Usuario en tu BD
    const user = await User.findByPk(id, { raw: true });
    if (!user) return res.sendStatus(404);

    const email = user.email;

    // ========================== MOODLE ==========================
    const moodleAvailable = !sequelizeM.disabled;
    const [moodleUsers] = moodleAvailable ? await sequelizeM.query(
      `
      SELECT id, email
      FROM mdl_user
      WHERE deleted = 0 AND suspended = 0
        AND email = ?
    `,
      { replacements: [email] }
    ) : [[]];

    let moodleUserId = moodleUsers.length > 0 ? moodleUsers[0].id : null;

    let enrolMap = {};
    if (moodleUserId) {
      // Cursos inscritos
      const [enrolments] = await sequelizeM.query(
        `
        SELECT ue.userid, c.id AS courseid, c.shortname AS course
        FROM mdl_user_enrolments ue
        JOIN mdl_enrol e ON ue.enrolid = e.id
        JOIN mdl_course c ON e.courseid = c.id
        WHERE ue.userid = ?
      `,
        { replacements: [moodleUserId] }
      );

      // Notas de actividades
      const [grades] = await sequelizeM.query(
        `
        SELECT gi.courseid, gi.itemname, gg.finalgrade
        FROM mdl_grade_grades gg
        JOIN mdl_grade_items gi ON gg.itemid = gi.id
        WHERE gi.itemtype = 'mod' AND gi.itemname IS NOT NULL
          AND gg.userid = ?
      `,
        { replacements: [moodleUserId] }
      );

      // Nota final
      const [finalGrades] = await sequelizeM.query(
        `
        SELECT gi.courseid, gg.finalgrade
        FROM mdl_grade_grades gg
        JOIN mdl_grade_items gi ON gg.itemid = gi.id
        WHERE gi.itemtype = 'course' AND gg.userid = ?
      `,
        { replacements: [moodleUserId] }
      );

      const userCourseGradesMap = {};
      grades.forEach(({ userid, courseid, itemname, finalgrade }) => {
        const uid = String(userid);
        const cid = String(courseid);
        if (!userCourseGradesMap[uid]) userCourseGradesMap[uid] = {};
        if (!userCourseGradesMap[uid][cid]) userCourseGradesMap[uid][cid] = {};

        const key = String(itemname).trim();
        if (key && key.toLowerCase() !== "null") {
          // <-- FILTRO: no vacío ni "null"
          if (key === "Nota Final") {
            const val = parseFloat(finalgrade);
            userCourseGradesMap[uid][cid]["Nota Final"] = isNaN(val)
              ? null
              : val;
          } else {
            userCourseGradesMap[uid][cid][key] = finalgrade;
          }
        }
      });

      enrolments.forEach((e) => {
        enrolMap[e.course] = {
          courseid: e.courseid,
          grades: userCourseGradesMap[e.courseid] || {},
        };
      });
    }

    // ========================== INSCRIPCIONES + PAGOS + CERTIFICADOS ==========================
    const inscripciones = await Inscripcion.findAll({
      raw: true,
      where: { userId: id },
    });

    const inscripcionIds = inscripciones.map((i) => i.id);
    const pagos = inscripcionIds.length
      ? await Pagos.findAll({
        raw: true,
        where: {
          inscripcionId: inscripcionIds,
          confirmacion: true, // solo pagos confirmados
        },
      })
      : [];

    const certificados = inscripcionIds.length
      ? await Certificado.findAll({
        raw: true,
        where: { inscripcionId: inscripcionIds },
      })
      : [];


    // Maps
    const pagosMap = {};
    pagos.forEach((p) => {
      if (!pagosMap[p.inscripcionId]) pagosMap[p.inscripcionId] = [];
      pagosMap[p.inscripcionId].push(p);
    });

    const certMap = certificateGroups(certificados);


    // ========================== COURSES MERGED ==========================
    const allCourses = await Course.findAll({ raw: true });
    const courseMap = {};
    allCourses.forEach((c) => {
      courseMap[c.sigla] = c.nombre;
    });

    const coursesWithData = inscripciones.map((insc) => {
      const enrolData = enrolMap[insc.curso] || null;
      const pagosList = pagosMap[insc.id] || [];

      let certData = {};
      const certList = certMap[String(insc.id)] || [];
          const cert = certList[0];
      if (cert) {
        certData = {
          grupo: cert.grupo,
          fecha: cert.createdAt,
          url: normalizeCertificateUrl(cert.url),
          tipo: cert.tipo || "cert_emp",
        };
      }


      return {
        curso: insc.curso,
        fullname: courseMap[insc.curso] || insc.curso,
        matriculado: !!enrolData,
        grades: enrolData ? enrolData.grades : {},
        // datos de inscripcion
        id: insc.id,
        aceptacion: insc.aceptacion,
        observacion: insc.observacion,
        usuarioEdicion: insc.usuarioEdicion,
        createdAt: insc.createdAt,
        updatedAt: insc.updatedAt,
        courseId: insc.courseId,
        userId: insc.userId,
        pagos: pagosList.map((p) => ({
          pagoUrl: p.pagoUrl,
          valorDepositado: p.valorDepositado,
          verificado: p.verificado,
          distintivo: p.distintivo,
          moneda: p.moneda,
          entregado: p.entregado,
          observacion: p.observacion,
          usuarioEdicion: p.usuarioEdicion,
          createdAt: p.createdAt,
          updatedAt: p.updatedAt,
        })),
        certificado: certData,
      };
    });

    const { password, ...safeUser } = user;
    res.json({ ...safeUser, courses: coursesWithData, moodleAvailable, isSuperAdmin: isSuperAdmin(user) });
  } catch (error) {
    console.error("Error en getOne:", error);
    res.status(500).json({ error: "Error al obtener los datos." });
  }
});

const remove = catchError(async (req, res) => {
  const { id } = req.params;
  const outcome = await sequelize.transaction(async transaction => {
    const user = await User.findByPk(id, {
      attributes: { exclude: ["password"] },
      transaction,
      lock: transaction.LOCK.UPDATE,
    });
    if (!user) return { status: 404, message: "Usuario no encontrado" };
    if (isSuperAdmin(user)) return { status: 403, message: "Cuenta principal protegida" };

    await require("../services/auditLog.service").recordAudit({
      module:"users", entityId:id, action:"deleted", actorId:req.user.id,
    },transaction);
    await user.destroy({ transaction });
    return { status: 200, message: "Usuario eliminado correctamente", result: user };
  });

  return res.status(outcome.status).json({
    status: outcome.status === 200 ? "success" : "error",
    message: outcome.message,
    ...(outcome.result && { result: outcome.result }),
  });
});

const update = catchError(async (req, res) => {
  const {
    cI,
    email,
    password,
    firstName,
    lastName,
    cellular,
    dateBirth,
    province,
    city,
    genre,
    role,
    grado,
    subsistema,
    isVerified,
  } = req.body;

  const { id } = req.params;

  const transaction =
    await sequelize.transaction();

  try {
    const user =
      await User.findByPk(id, {
        transaction,
      });

    if (!user) {
      await transaction.rollback();
      return res.sendStatus(404);
    }

    /*
     * La fecha de nacimiento es un dato biográfico
     * corregible, no un dato histórico variable.
     *
     * Si cambia desde UserEdit, también corregimos
     * la fecha guardada en participantSnapshot de
     * TODAS las evaluaciones psicométricas del usuario.
     *
     * No se modifica ningún otro dato histórico:
     * empresa, sección, resultados, puntajes, etc.
     */
    const previousDateBirth =
      user.dateBirth
        ? String(user.dateBirth).substring(0, 10)
        : null;

    const nextDateBirth =
      dateBirth
        ? String(dateBirth).substring(0, 10)
        : null;

    const dateBirthChanged =
      previousDateBirth !== nextDateBirth;

    await user.update(
      {
        cI,
        email,
        firstName,
        lastName,
        cellular,
        dateBirth: nextDateBirth,
        province,
        city,
        genre,
        role,
        grado,
        subsistema,
        isVerified,
      },
      {
        transaction,
      }
    );

    let updatedPsychometricSnapshots = 0;

    if (dateBirthChanged) {
      const inscriptions =
        await Inscripcion.findAll({
          where: {
            userId: user.id,
          },
          attributes: ["id"],
          transaction,
        });

      const inscriptionIds =
        inscriptions.map(
          (item) => item.id
        );

      if (inscriptionIds.length > 0) {
        const evaluations =
          await PsychometricEvaluation.findAll({
            where: {
              inscripcionId:
                inscriptionIds,
            },
            transaction,
          });

        for (const evaluation of evaluations) {
          const currentSnapshot =
            evaluation.participantSnapshot;

          /*
           * Solo se corrige un snapshot que realmente
           * pertenece al usuario editado. En snapshots
           * antiguos sin user.id usamos la relación de
           * la inscripción como respaldo.
           */
          const snapshotUserId =
            currentSnapshot?.user?.id
              ? String(
                  currentSnapshot.user.id
                )
              : null;

          if (
            snapshotUserId &&
            snapshotUserId !==
              String(user.id)
          ) {
            continue;
          }

          const nextSnapshot = {
            ...(currentSnapshot || {}),
            user: {
              ...(currentSnapshot?.user || {}),
              id:
                currentSnapshot?.user?.id ||
                user.id,
              dateBirth:
                nextDateBirth,
            },
          };

          await evaluation.update(
            {
              participantSnapshot:
                nextSnapshot,
            },
            {
              transaction,
            }
          );

          updatedPsychometricSnapshots += 1;
        }
      }
    }

    await transaction.commit();

    const response =
      user.toJSON();

    /*
     * Metadato informativo para administración.
     * No cambia la estructura de User en BD.
     */
    response.psychometricDateBirthSync = {
      changed: dateBirthChanged,
      evaluationsUpdated:
        updatedPsychometricSnapshots,
    };

    return res.json(response);
  } catch (error) {
    await transaction.rollback();
    throw error;
  }
});

const login = catchError(async (req, res) => {
  const { email, password } = req.body;
  const user = await User.findOne({ where: { email: email } });
  if (!user || !user.password || typeof password !== "string") return res.status(401).json({ message: "Credenciales incorrectas" });
  const isValid = await bcrypt.compare(password, user.password);
  if (!isValid)
    return res.status(401).json({ message: "Contraseña Incorrecta" });
  if (!user.isVerified)
    return res
      .status(401)
      .json({ message: "El usuario no ha verificado su correo electrónico" });

  const security = require("../services/emailChallenge.service");
  const result = await sequelize.transaction(async transaction => {
    const current = await User.findByPk(user.id, { transaction, lock: transaction.LOCK.UPDATE });
    if (!current?.isVerified || current.password !== user.password) {
      return security.invalid(401, "Credenciales incorrectas");
    }
    return security.afterLogin(current, transaction);
  });
  const response = await security.deliver(result);
  res.set("Cache-Control", "no-store");
  return response.status ? res.status(response.status).json({ message: response.message }) : res.json(response);
});

const verifyCode = catchError(async (req, res) => {
  const { code } = req.params;
  const emailCode = await EmailCode.findOne({ where: { code: code } });
  if (!emailCode) return res.status(404).json({ message: "Código Incorrecto" });

  const user = await User.findByPk(emailCode.userId);
  user.isVerified = true;
  await user.save();

  //   const user = await User.update(
  //     { isVerified: true },
  //     { where: emailCode.userId, returning: true }
  //   );

  await emailCode.destroy();

  return res.json({ message: "Usuario verificado correctamente", user });
});











// ========================== GET LOGGED USER (Optimizado) ==========================
const getLoggedUser = catchError(async (req, res) => {
  try {
    const loggedUser = req.user;
    const userId = loggedUser.id;

    // Usuario en tu BD
    const user = await User.findByPk(userId, { raw: true });
    if (!user) return res.sendStatus(404);

    const email = user.email;

    // ========================== MOODLE ==========================
    const moodleAvailable = sequelizeM.disabled !== true;
    let userCourses = [];
    if (moodleAvailable) {
    const [moodleUsers] = await sequelizeM.query(
      `
      SELECT id, email
      FROM mdl_user
      WHERE deleted = 0 AND suspended = 0
        AND email = ?
    `,
      { replacements: [email] }
    );

    let moodleUserId = moodleUsers.length > 0 ? moodleUsers[0].id : null;

    if (moodleUserId) {
      // Cursos inscritos
      const [enrolments] = await sequelizeM.query(
        `
        SELECT ue.userid, c.id AS courseid, c.shortname AS course
        FROM mdl_user_enrolments ue
        JOIN mdl_enrol e ON ue.enrolid = e.id
        JOIN mdl_course c ON e.courseid = c.id
        WHERE ue.userid = ?
      `,
        { replacements: [moodleUserId] }
      );

      // Notas de actividades
      const [grades] = await sequelizeM.query(
        `
        SELECT gi.courseid, gi.itemname, gg.finalgrade
        FROM mdl_grade_grades gg
        JOIN mdl_grade_items gi ON gg.itemid = gi.id
        WHERE gi.itemtype = 'mod' AND gi.itemname IS NOT NULL
          AND gg.userid = ?
      `,
        { replacements: [moodleUserId] }
      );

      // Nota final
      const [finalGrades] = await sequelizeM.query(
        `
        SELECT gi.courseid, gg.finalgrade
        FROM mdl_grade_grades gg
        JOIN mdl_grade_items gi ON gg.itemid = gi.id
        WHERE gi.itemtype = 'course' AND gg.userid = ?
      `,
        { replacements: [moodleUserId] }
      );

      // =========================
      // TIEMPO DE ACTIVIDAD EN CURSO MOODLE
      // =========================

      const [activityRes] = await sequelizeM.query(
        `
        SELECT 
          userid,
          courseid,
          timecreated
        FROM mdl_logstore_standard_log
        WHERE userid = ?
          AND courseid IS NOT NULL
          AND courseid > 1
        ORDER BY userid, courseid, timecreated
        `,
        { replacements: [moodleUserId] }
      );

      const userCourseTimeMap = {};
      const activity = await activityRule(sequelize);
      const SESSION_LIMIT_SECONDS = (activity?.idle_minutes ?? defaultIdleMinutes) * 60;

      activityRes.forEach((row) => {
        const cid = String(row.courseid);

        if (!userCourseTimeMap[cid]) {
          userCourseTimeMap[cid] = {
            totalSeconds: 0,
            lastTime: null,
          };
        }

        const currentTime = Number(row.timecreated);
        const lastTime = userCourseTimeMap[cid].lastTime;

        if (lastTime) {
          const diff = currentTime - lastTime;

          if (diff > 0 && diff <= SESSION_LIMIT_SECONDS) {
            userCourseTimeMap[cid].totalSeconds += diff;
          }
        }

        userCourseTimeMap[cid].lastTime = currentTime;
      });

      // =========================
      // TIEMPO DE ZOOM POR CURSO MOODLE
      // =========================

      const [zoomRes] = await sequelizeM.query(
        `
        SELECT 
          zmp.userid,
          z.course AS courseid,
          SUM(COALESCE(zmp.duration, 0)) AS total_minutes
        FROM mdl_zoom_meeting_participants zmp
        JOIN mdl_zoom_meeting_details zmd ON zmp.detailsid = zmd.id
        JOIN mdl_zoom z ON zmd.zoomid = z.id
        WHERE zmp.userid = ?
        GROUP BY zmp.userid, z.course
        `,
        { replacements: [moodleUserId] }
      );

      const userCourseZoomTimeMap = {};

      zoomRes.forEach((row) => {
        const cid = String(row.courseid);

        userCourseZoomTimeMap[cid] = {
          totalMinutes: Number(row.total_minutes || 0),
        };
      });

      // Mapear notas
      const userCourseGradesMap = {};
      grades.forEach(({ courseid, itemname, finalgrade }) => {
        if (!userCourseGradesMap[courseid]) userCourseGradesMap[courseid] = {};
        userCourseGradesMap[courseid][itemname] = finalgrade;
      });

      finalGrades.forEach(({ courseid, finalgrade }) => {
        if (!userCourseGradesMap[courseid]) userCourseGradesMap[courseid] = {};

        userCourseGradesMap[courseid]["Nota Final"] = finalgrade;

        // ======================
        // Aula Virtual
        // ======================
        const activityData = userCourseTimeMap[String(courseid)] || null;

        const tiempoActividadSegundos = Number(activityData?.totalSeconds || 0);
        const tiempoActividadMinutos = Math.floor(tiempoActividadSegundos / 60);

        const actividadHoras = Math.floor(tiempoActividadSegundos / 3600);
        const actividadMinutos = Math.floor((tiempoActividadSegundos % 3600) / 60);
        const actividadSegundos = tiempoActividadSegundos % 60;

        const tiempoActividadCurso = `${String(actividadHoras).padStart(2, "0")}:${String(
          actividadMinutos
        ).padStart(2, "0")}:${String(actividadSegundos).padStart(2, "0")}`;

        // ======================
        // Zoom (Zoom entrega SEGUNDOS)
        // ======================
        const zoomData = userCourseZoomTimeMap[String(courseid)] || null;

        const tiempoZoomSegundos = Number(zoomData?.totalMinutes || 0);
        const tiempoZoomMinutos = Math.floor(tiempoZoomSegundos / 60);

        const zoomHoras = Math.floor(tiempoZoomSegundos / 3600);
        const zoomMinutos = Math.floor((tiempoZoomSegundos % 3600) / 60);
        const zoomSegundos = tiempoZoomSegundos % 60;

        const tiempoZoomCurso = `${String(zoomHoras).padStart(2, "0")}:${String(
          zoomMinutos
        ).padStart(2, "0")}:${String(zoomSegundos).padStart(2, "0")}`;

        // ======================
        // Total
        // ======================
        const tiempoTotalSegundos =
          tiempoActividadSegundos + tiempoZoomSegundos;

        const tiempoTotalMinutos = Math.floor(tiempoTotalSegundos / 60);

        const totalHoras = Math.floor(tiempoTotalSegundos / 3600);
        const totalMinutos = Math.floor((tiempoTotalSegundos % 3600) / 60);
        const totalSegundos = tiempoTotalSegundos % 60;

        const tiempoTotalCurso = `${String(totalHoras).padStart(2, "0")}:${String(
          totalMinutos
        ).padStart(2, "0")}:${String(totalSegundos).padStart(2, "0")}`;





        userCourseGradesMap[courseid]["Tiempo Actividad Curso"] =
          tiempoActividadCurso;
        userCourseGradesMap[courseid]["Tiempo Actividad Minutos"] =
          tiempoActividadMinutos;

        userCourseGradesMap[courseid]["Tiempo Zoom"] = tiempoZoomCurso;
        userCourseGradesMap[courseid]["Tiempo Zoom Minutos"] = tiempoZoomMinutos;

        userCourseGradesMap[courseid]["Tiempo Total Curso"] = tiempoTotalCurso;
        userCourseGradesMap[courseid]["Tiempo Total Minutos"] =
          tiempoTotalMinutos;
      });

      const allCourses = await Course.findAll({ raw: true });
      const courseMap = {};
      allCourses.forEach((c) => {
        courseMap[c.sigla] = c.nombre;
      });



      userCourses = enrolments.map(({ courseid, course }) => {
        if (!userCourseGradesMap[courseid]) userCourseGradesMap[courseid] = {};

        if (!userCourseGradesMap[courseid]["Tiempo Actividad Curso"]) {


          // ======================
          // Aula Virtual
          // ======================
          const activityData = userCourseTimeMap[String(courseid)] || null;

          const tiempoActividadSegundos = Number(activityData?.totalSeconds || 0);
          const tiempoActividadMinutos = Math.floor(tiempoActividadSegundos / 60);

          const actividadHoras = Math.floor(tiempoActividadSegundos / 3600);
          const actividadMinutos = Math.floor((tiempoActividadSegundos % 3600) / 60);
          const actividadSegundos = tiempoActividadSegundos % 60;

          const tiempoActividadCurso = `${String(actividadHoras).padStart(2, "0")}:${String(
            actividadMinutos
          ).padStart(2, "0")}:${String(actividadSegundos).padStart(2, "0")}`;

          // ======================
          // Zoom (Zoom entrega SEGUNDOS)
          // ======================
          const zoomData = userCourseZoomTimeMap[String(courseid)] || null;

          const tiempoZoomSegundos = Number(zoomData?.totalMinutes || 0);
          const tiempoZoomMinutos = Math.floor(tiempoZoomSegundos / 60);

          const zoomHoras = Math.floor(tiempoZoomSegundos / 3600);
          const zoomMinutos = Math.floor((tiempoZoomSegundos % 3600) / 60);
          const zoomSegundos = tiempoZoomSegundos % 60;

          const tiempoZoomCurso = `${String(zoomHoras).padStart(2, "0")}:${String(
            zoomMinutos
          ).padStart(2, "0")}:${String(zoomSegundos).padStart(2, "0")}`;

          // ======================
          // Total
          // ======================
          const tiempoTotalSegundos =
            tiempoActividadSegundos + tiempoZoomSegundos;

          const tiempoTotalMinutos = Math.floor(tiempoTotalSegundos / 60);

          const totalHoras = Math.floor(tiempoTotalSegundos / 3600);
          const totalMinutos = Math.floor((tiempoTotalSegundos % 3600) / 60);
          const totalSegundos = tiempoTotalSegundos % 60;

          const tiempoTotalCurso = `${String(totalHoras).padStart(2, "0")}:${String(
            totalMinutos
          ).padStart(2, "0")}:${String(totalSegundos).padStart(2, "0")}`;

          userCourseGradesMap[courseid]["Tiempo Actividad Curso"] =
            tiempoActividadCurso;
          userCourseGradesMap[courseid]["Tiempo Actividad Minutos"] =
            tiempoActividadMinutos;

          userCourseGradesMap[courseid]["Tiempo Zoom"] = tiempoZoomCurso;
          userCourseGradesMap[courseid]["Tiempo Zoom Minutos"] =
            tiempoZoomMinutos;

          userCourseGradesMap[courseid]["Tiempo Total Curso"] =
            tiempoTotalCurso;
          userCourseGradesMap[courseid]["Tiempo Total Minutos"] =
            tiempoTotalMinutos;
        }

        return {
          curso: course,
          fullname: courseMap[course] || course,
          grades: userCourseGradesMap[courseid] || {},
        };
      });




    }

    } // Moodle habilitado

    // ========================== INSCRIPCIONES + PAGOS + CERTIFICADOS ==========================
    const inscripciones = await Inscripcion.findAll({
      raw: true,
      where: { userId: user.id },
    });

    const inscripcionIds = inscripciones.map((i) => i.id);

    const pagos = inscripcionIds.length
      ? await Pagos.findAll({
        raw: true,
        where: {
          inscripcionId: inscripcionIds,
          confirmacion: true, // solo pagos confirmados
        },
      })
      : [];

    const certificados = inscripcionIds.length
      ? await Certificado.findAll({
        raw: true,
        where: { inscripcionId: inscripcionIds },
      })
      : [];

    // Map pagos (pueden ser varios por inscripción)
    const pagosMap = {};
    pagos.forEach((p) => {
      if (!pagosMap[p.inscripcionId]) pagosMap[p.inscripcionId] = [];
      pagosMap[p.inscripcionId].push(p);
    });

    // Map certificados
    const certMap = certificateGroups(certificados);

    // Merge final
    if (!moodleAvailable) {
      const localCourses = await Course.findAll({raw:true});
      userCourses = [...new Set(inscripciones.map(i=>i.curso))].map(curso=>({curso, fullname:localCourses.find(c=>c.sigla===curso)?.nombre || curso, grades:{}}));
    }
    const coursesWithData = userCourses.map((course) => {
      const insc = inscripciones.find(
        (i) =>
          String(i.curso).trim().toLowerCase() ===
          String(course.curso).trim().toLowerCase()
      );

      let inscripcionData = null;
      let pagosData = [];
      let certData = {};

      if (insc) {
        inscripcionData = {
          id: insc.id,
          aceptacion: insc.aceptacion,
          curso: insc.curso,
          observacion: insc.observacion,
          usuarioEdicion: insc.usuarioEdicion,
          createdAt: insc.createdAt,
          updatedAt: insc.updatedAt,
          courseId: insc.courseId,
          userId: insc.userId,
        };

        pagosData = pagosMap[insc.id] || [];
      }

      if (insc) {
        const certList = certMap[String(insc.id)] || [];
          const cert = certList[0];
        if (cert) {
          certData = {
            grupo: cert.grupo,
            fecha: cert.createdAt,
            url: normalizeCertificateUrl(cert.url),
          tipo: cert.tipo || "cert_emp",
          };
        }
      }

      return {
        ...course,
        matriculado: !!insc,
        inscripcion: inscripcionData,
        pagos: pagosData,
        certificado: Object.keys(certData).length ? certData : null,
        certificados: insc ? (certMap[String(insc.id)] || []).map(certificateView) : [],
      };
    });

    const { password, ...safeUser } = user;
    res.json({ ...safeUser, courses: coursesWithData, moodleAvailable, isSuperAdmin: isSuperAdmin(user) });
  } catch (error) {
    console.error("Error en getLoggedUser:", error);
    res.status(500).json({ error: "Error al obtener los datos." });
  }
});







const sendEmailResetPassword = catchError(async (req, res) => {
  const { email, frontBaseUrl } = req.body;
  const user = await User.findOne({ where: { email: email } });
  if (!user) return res.status(401).json({ message: "Usuario Incorrecto" });
  const code = require("crypto").randomBytes(32).toString("hex");
  const link = `${frontBaseUrl}/${code}`;
  await EmailCode.create({
    code: code,
    userId: user.id,
  });
  await sendEmail({
    to: email,
    subject: "Restablecer tu contraseña - iDr.Mind",
    html: `
  <div style="font-family: Arial, sans-serif; background-color: #f0f8ff; padding: 20px; color: #333;">
    <div style="max-width: 600px; margin: 0 auto; background-color: #ffffff; border-radius: 10px; box-shadow: 0 2px 10px rgba(0, 0, 0, 0.1); overflow: hidden;">

   <!-- Encabezado -->
    <div style="text-align: center; background: linear-gradient(135deg, #0a2540, #174a8c); padding: 25px;">
      <img src="https://res.cloudinary.com/dfq3tzlki/image/upload/v1760413741/1_qvykyo.png" alt="iDr.Mind" style="width: 160px;" />
    </div>

      <!-- Cuerpo del mensaje -->
      <div style="padding: 30px; text-align: center;">
        <h1 style="color: #007BFF;">Hola, ${user.firstName} ${user.lastName
      }</h1>
        <h2 style="font-weight: normal;">¿Olvidaste tu contraseña?</h2>
        <p style="font-size: 16px; line-height: 1.6;">
          No te preocupes. Para restablecer tu contraseña, simplemente haz clic en el siguiente botón:
        </p>

        <!-- Botón de restablecimiento -->
        <a href="${link}" style="display: inline-block; padding: 12px 24px; background-color: #0a2540; color: white; font-size: 16px; font-weight: bold; border-radius: 8px; text-decoration: none; margin-top: 20px;">
          Restablecer contraseña
        </a>

        <p style="margin-top: 30px; font-size: 14px; color: #666;">
          Si no solicitaste este cambio, puedes ignorar este mensaje con seguridad.
        </p>
      </div>

      <!-- Pie -->
      <div style="background-color: #f0f0f0; text-align: center; padding: 15px; font-size: 12px; color: #999;">
        © ${new Date().getFullYear()} iDr.Mind. Todos los derechos reservados.
      </div>

    </div>
  </div>
  `,
  });

  return res.json(user);
});

const resetPassword = catchError(async (req, res) => {
  const { password } = req.body;
  const { code } = req.params;
  const emailCode = await EmailCode.findOne({ where: { code: code } });
  if (!emailCode) return res.status(401).json({ message: "Codigo Incorrecto" });
  const bcryptPassword = await bcrypt.hash(password, 10);
  const id = emailCode.userId;

  const result = await User.update(
    {
      password: bcryptPassword,
    },
    { where: { id }, returning: true }
  );

  await emailCode.destroy();
  if (result[0] === 0) return res.sendStatus(404);
  return res.json(result[1][0]);
});

module.exports = {
  getAll,
  create,
  getOne,
  remove,
  update,
  login,
  verifyCode,
  getLoggedUser,
  sendEmailResetPassword,
  resetPassword,
};
