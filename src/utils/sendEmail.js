const nodemailer = require("nodemailer");

const { isLocal } = require('./environment');
const sendEmail = (options) => new Promise((resolve, reject) => {
    if (isLocal()) {
        // Sin SMTP ni datos personales en consola. La simulación no entrega códigos.
        console.log('[LOCAL] correo simulado, no enviado');
        return resolve({ message: 'Email simulated locally', simulated: true });
    }

    const transporter = nodemailer.createTransport({
        host: "smtp.hostinger.com", // Servidor SMTP correcto
        port: 465,                  // o 587 si prefieres TLS
        secure: true,               // true para 465, false para 587
        auth: {
            user: process.env.EMAIL,      // ej: noreply@idrmind.comno-reply@acadexeduc.com
            pass: process.env.PASSWORD,   // contraseña del buzón de Hostinger
        },
        tls: {
            rejectUnauthorized: true,
        },
    });

    const mailOptions = {
        from: `"iDr.Mind" <noreply@idrmind.com>`,
        ...options,
    };
    transporter.sendMail(mailOptions, (error, info) => {
        console.log(error, info)
        if (error) {
            console.log(error);
            return reject({ message: "Error sending email", error })
        }
        return resolve({ message: "Email sent successfully" })
    })
})

module.exports = sendEmail;
module.exports.sendEmail = sendEmail;
