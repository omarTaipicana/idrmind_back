const crypto = require('node:crypto');
function isLocal() { return process.env.APP_ENV !== 'production'; }
function validateDatabase(raw, name, expected) {
  let url; try { url = new URL(raw); } catch { throw new Error(`${name}: URL inválida o ausente`); }
  if (!['postgres:', 'postgresql:'].includes(url.protocol)) throw new Error(`${name}: protocolo inválido`);
  if (isLocal() && (!['127.0.0.1','localhost','[::1]'].includes(url.hostname) || url.pathname !== `/${expected}` || url.search || url.hash)) throw new Error(`${name}: solo se permite PostgreSQL local /${expected}, sin parámetros`);
  return raw;
}
function validateEnvironment() {
  const mode = process.env.APP_ENV;
  if (mode && !['local','production'].includes(mode)) throw new Error('APP_ENV inválido');
  if (mode === 'production' && process.env.NODE_ENV !== 'production') throw new Error('Producción requiere NODE_ENV=production');
  validateDatabase(process.env.DATABASE_URL, 'DATABASE_URL', 'idrmind_dev');
  if (!isLocal() || process.env.DATABASEM_URL) validateDatabase(process.env.DATABASEM_URL, 'DATABASEM_URL', 'idrmind_moodle_dev');
  if (isLocal()) {
    for (const key of ['FRONTEND_URL','FRONT_URL','PUBLIC_API_URL','API_URL']) {
      const value = process.env[key]; if (!value) continue;
      let url; try { url = new URL(value); } catch { throw new Error(`${key}: URL inválida`); }
      if (!['http:','https:'].includes(url.protocol) || !['localhost','127.0.0.1','[::1]'].includes(url.hostname) || url.username || url.password) throw new Error(`${key}: debe ser local`);
    }
    if (!process.env.TOKEN_SECRET || process.env.TOKEN_SECRET.length < 32) throw new Error('Configura TOKEN_SECRET local de al menos 32 caracteres');
    process.env.ALLOW_LEGACY_JWT = 'false';
    process.env.FRONTEND_URL ||= 'http://localhost:5173';
    process.env.FRONT_URL ||= 'http://localhost:5173';
    process.env.PUBLIC_API_URL ||= 'http://localhost:8081';
    process.env.MOODLE_URL = 'http://localhost:8080';
    process.env.FIRMA_MODE = 'mock';
  }
}
function blockExternal(service) { if (isLocal()) throw new Error(`${service}: integración deshabilitada en desarrollo`); }
function guardAxios(client, service) { client.interceptors.request.use(config => { blockExternal(service); return config; }); return client; }
module.exports = { isLocal, validateDatabase, validateEnvironment, blockExternal, guardAxios };
