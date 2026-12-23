const jwt = require('jsonwebtoken');
const {
  createHash,
  timingSafeEqual
} = require('crypto');
const hash = v => createHash('sha256').update(String(v)).digest('hex');
const fail = (message, status = 401) => {
  throw Object.assign(new Error(message), {
    status
  });
};
function clientId() {
  const id = process.env.GOOGLE_CLIENT_ID || "";
  if (!/^[a-zA-Z0-9-]+\.apps\.googleusercontent\.com$/.test(id)) fail('Configura GOOGLE_CLIENT_ID en el backend.', 503);
  return id;
}
let certificates = null,
  expires = 0,
  refresh = null,
  lastRefresh = 0;
async function publicKey(kid) {
  const now = Date.now();
  if (certificates && now < expires && Object.hasOwn(certificates, kid)) return certificates[kid];
  if (!refresh && (!certificates || now >= expires || now - lastRefresh > 30000)) {
    lastRefresh = now;
    refresh = (async () => {
      let response;
      try {
        response = await fetch('https://www.googleapis.com/oauth2/v1/certs', {
          signal: AbortSignal.timeout(8000)
        });
      } catch {
        fail('No se pudo contactar con Google. Intenta nuevamente.', 503);
      }
      if (!response.ok) fail('Google no está disponible. Intenta nuevamente.', 503);
      const keys = await response.json();
      if (!keys || typeof keys !== 'object' || Array.isArray(keys)) fail('No se pudieron validar las claves de Google.', 503);
      certificates = keys;
      const age = Number(/max-age=(\d+)/.exec(response.headers.get('cache-control') || '')?.[1] || 300);
      expires = Date.now() + Math.min(Math.max(age, 30), 21600) * 1000;
    })().finally(() => {
      refresh = null;
    });
  }
  if (refresh) await refresh;
  if (!certificates || !Object.hasOwn(certificates, kid) || typeof certificates[kid] !== 'string') fail('La credencial de Google no es válida.');
  return certificates[kid];
}
async function verifyCredential(credential, nonceHash, resolveKey = publicKey) {
  if (typeof credential !== 'string' || credential.length > 12000) fail('Credencial de Google inválida.');
  const decoded = jwt.decode(credential, {
    complete: true
  });
  if (!decoded || decoded.header.alg !== 'RS256' || typeof decoded.header.kid !== 'string' || decoded.header.kid.length > 200) fail('Credencial de Google inválida.');
  const key = await resolveKey(decoded.header.kid);
  let p;
  try {
    p = jwt.verify(credential, key, {
      algorithms: ['RS256'],
      audience: clientId(),
      issuer: ['accounts.google.com', 'https://accounts.google.com'],
      clockTolerance: 30,
      maxAge: '1h'
    });
  } catch {
    fail('La credencial de Google expiró o no es válida.');
  }
  if (p.aud !== clientId() || typeof p.sub !== 'string' || !p.sub || p.sub.length > 255 || typeof p.iat !== 'number' || p.iat > Date.now() / 1000 + 30 || typeof p.exp !== 'number' || p.exp <= Date.now() / 1000 || p.email_verified !== true || typeof p.email !== 'string' || p.email.length > 180 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(p.email)) fail('Google no confirmó una identidad y un correo válidos.');
  if (typeof nonceHash !== 'string' || !/^([a-f0-9]{64})$/.test(nonceHash) || typeof p.nonce !== 'string' || !timingSafeEqual(Buffer.from(hash(p.nonce), 'hex'), Buffer.from(nonceHash, 'hex'))) fail('La solicitud de Google pertenece a otro intento.');
  return p;
}
module.exports = {
  clientId,
  hash,
  verifyCredential,
  fail
};
