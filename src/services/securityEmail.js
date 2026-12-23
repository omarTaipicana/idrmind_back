const escapeHtml = (value = '') => String(value).replace(/[&<>"']/g, c => ({
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#039;'
})[c]);
function template(subject, firstName, content, text, preview) {
  const logoUrl = String(process.env.EMAIL_LOGO_URL || 'https://idrmind.com/images/idrmind_logo_sf.png').trim();
  let validLogo = false;
  try {
    const parsed = new URL(logoUrl);
    validLogo = parsed.protocol === 'https:' && !parsed.username && !parsed.password;
  } catch {}
  const logo = validLogo ? `<img src="${escapeHtml(logoUrl)}" alt="iDr.Mind" width="240" style="display:block;width:240px;max-width:100%;height:auto;border:0">` : '<h1 style="margin:0;color:#06244a;font-size:28px">iDr.Mind</h1>';
  return {
    subject: `iDr.Mind · ${subject}`,
    text: `Hola ${firstName || 'usuario'}. ${text}\n\nSi no solicitaste esta operación, ignora este mensaje. Nunca compartas tus códigos o enlaces personales.\niDr.Mind`,
    html: `<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head><body style="margin:0;padding:0;background:#f3f6fc;font-family:Arial,Helvetica,sans-serif;color:#17243b">
      <div style="display:none;font-size:1px;color:#f3f6fc;max-height:0;overflow:hidden">${escapeHtml(preview || subject)}</div>
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f3f6fc"><tr><td align="center" style="padding:28px 12px">
      <table role="presentation" width="580" cellpadding="0" cellspacing="0" style="width:100%;max-width:580px;background:#ffffff;border:1px solid #e1e8f2;border-radius:18px">
        <tr><td style="height:5px;background:#1677ff;border-radius:18px 18px 0 0;font-size:0">&nbsp;</td></tr>
        <tr><td style="padding:24px 28px 16px">${logo}</td></tr>
        <tr><td style="padding:12px 28px 30px">
          <p style="margin:0 0 14px;font-size:10px;letter-spacing:2px;font-weight:bold;color:#1677ff">SEGURIDAD DE TU CUENTA</p>
          <h2 style="margin:0 0 22px;color:#06244a;font-size:26px;line-height:1.25">${escapeHtml(subject)}</h2>
          <p style="margin:0 0 16px;font-size:15px;line-height:1.7">Hola ${escapeHtml(firstName || 'usuario')},</p>${content}
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:26px;background:#f5f8fc;border-radius:10px"><tr><td style="padding:15px 16px;font-size:12px;line-height:1.7;color:#627084">Si no solicitaste esta operación, ignora este mensaje. Nunca compartas tus códigos ni enlaces personales.</td></tr></table>
        </td></tr>
        <tr><td style="padding:18px 28px;background:#06244a;border-radius:0 0 18px 18px;color:#ffffff"><p style="margin:0 0 5px;font-size:13px;font-weight:bold">iDr.Mind</p><p style="margin:0;font-size:11px;color:#bed8ef">Plataforma educativa</p></td></tr>
      </table><p style="margin:18px 0 0;color:#8491a3;font-size:10px;line-height:1.7">Mensaje automático de seguridad de tu cuenta.</p>
      </td></tr></table></body></html>`
  };
}
const instructions = {
  'Código de acceso': 'Confirma que eres tú para completar el ingreso a tu cuenta.',
  'Activar doble factor': 'Confirma la activación del doble factor. Al ingresar, se solicitará un código adicional enviado a tu correo.',
  'Desactivar doble factor': 'Confirma que deseas desactivar el doble factor de tu cuenta.',
  'Confirmar cambio de contraseña': 'Confirma el cambio de contraseña que solicitaste desde tu perfil.'
};
const codeMail = (subject, {
  firstName,
  code
}) => template(subject, firstName, `<p style="margin:0 0 22px;font-size:15px;line-height:1.7;color:#526174">${escapeHtml(instructions[subject])}</p><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#edf4ff;border:1px solid #d9e7fc;border-radius:12px"><tr><td align="center" style="padding:23px 10px"><p style="margin:0 0 12px;font-size:10px;letter-spacing:2px;color:#526174">TU CÓDIGO DE SEGURIDAD</p><p style="margin:0;font-size:32px;letter-spacing:6px;font-weight:bold;color:#06244a">${escapeHtml(code)}</p></td></tr></table><p style="margin:18px 0 0;color:#627084;font-size:12px;line-height:1.7">Este código caduca en <strong>10 minutos</strong> y se utiliza una sola vez. Escríbelo en la pantalla donde solicitaste la operación.</p>`, `${instructions[subject]} Tu código es ${code}. Caduca en 10 minutos.`, 'Tu código de seguridad de iDr.Mind.');

module.exports = codeMail;
