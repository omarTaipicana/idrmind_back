// server.js
require("dotenv").config();
const { isLocal, validateEnvironment } = require('./utils/environment');
validateEnvironment();
const http = require("http");
const { Server } = require("socket.io");
const app = require("./app"); // tu Express app
const { allowedOrigins } = require("./utils/securityOrigins");
const sequelize = require("./utils/connection");
const sequelizeM = require("./utils/connectionM");


const PORT = process.env.PORT || 8081;

const main = async () => {
  try {
    // Sincronizar bases de datos
    await sequelize.authenticate();
    if (!sequelizeM.disabled) await sequelizeM.authenticate();
    if (isLocal() && process.env.REVOKE_LOCAL_SESSIONS_ON_START === "true") {
      await sequelize.query('UPDATE "userSessions" SET "revokedAt" = NOW() WHERE "revokedAt" IS NULL');
      console.log('DESARROLLO: sesiones locales revocadas; integraciones reales bloqueadas');
    }
    if (isLocal()) console.log("DESARROLLO: integraciones reales bloqueadas");
    console.log("DB connected");
    console.log(sequelizeM.disabled ? "DBM deshabilitada" : "DBM connected");

    // Crear servidor HTTP
    const server = http.createServer(app);

    // Crear instancia de Socket.IO
    const io = new Server(server, {
      cors: {
        origin: allowedOrigins,
        methods: ["GET", "POST", "PUT", "DELETE"],
      },
    });

    io.use(async (socket, next) => {
      try {
        const token = socket.handshake.auth?.token;
        const decoded = require('jsonwebtoken').verify(token, process.env.TOKEN_SECRET);
        const verified = await require('./utils/sessionSecurity').validateSession(decoded, false);
        if (!verified || !require('./utils/legacyAuthorization').isStaff(verified.user)) return next(new Error('No autorizado'));
        next();
      } catch { next(new Error('No autorizado')); }
    });
    // Guardar io en app para que las rutas lo puedan usar
    app.set("io", io);

    // Eventos de Socket.IO
    io.on("connection", (socket) => {
      console.log("Nuevo cliente conectado:", socket.id);

      socket.on("disconnect", () => {
        console.log("Cliente desconectado:", socket.id);
      });
    });

    // Iniciar servidor
    server.listen(PORT, isLocal() ? "127.0.0.1" : "0.0.0.0", () => {
      console.log(`Server running on port ${PORT}`);
      if (!isLocal()) {
        if (process.env.CONTIFICO_CRON_ENABLED === "true") {
          require("./jobs/contifico.cron")();
        } else {
          console.log("Cron Contífico desactivado");
        }
        require("./jobs/affiliate.cron")();
      }

    });
  } catch (error) {
    console.error("Error al iniciar servidor:", error.message);
    process.exit(1);
  }
};

main();
