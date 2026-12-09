const { createHmac, timingSafeEqual } = require('node:crypto');
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const types = ['cert_emp', 'cert_mdt', 'cert_int'];

function verifyAssertion(body, secret, now = Date.now()) {
  if (!secret || secret.length < 32 || !body) return false;
  const {userId, courseId, issuedAt, nonce, type, signature} = body;
  if (![userId, courseId, issuedAt].every(value => Number.isSafeInteger(value) && value > 0) ||
      !uuid.test(nonce || '') || !types.includes(type) || typeof signature !== 'string' ||
      !/^[a-f0-9]{64}$/.test(signature) || Math.abs(Math.floor(now / 1000) - issuedAt) > 60) return false;
  const expected = createHmac('sha256', secret)
    .update(['idrmind-certificates-v1', userId, courseId, issuedAt, nonce, type].join('\n')).digest();
  return timingSafeEqual(expected, Buffer.from(signature, 'hex'));
}

module.exports = { verifyAssertion, types };
