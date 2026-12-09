'use strict';

const { paymentAccess } = require('./paymentAccess');
const editFields = new Set([
  'valorDepositado', 'entidad', 'idDeposito', 'moneda', 'distintivo', 'observacion', 'entregado',
]);
const states = [true, false, 1, 0, '1', '0', 'true', 'false'];

function createPaymentUpdateFields(access = paymentAccess) {
  const edit = access('payments.update');
  const validate = access('payments.validate');
  const archive = access('payments.archive');

  return (req, res, next) => {
    const body = req.body;
    const invalid = () => res.status(400).json({ message: 'Campos de actualización de pago no permitidos.' });
    if (!body || typeof body !== 'object' || Array.isArray(body)) return invalid();

    const fields = Object.keys(body).filter(field => field !== 'usuarioEdicion');
    const changesState = fields.includes('verificado');
    const changesArchive = fields.includes('confirmacion');
    if (!fields.length || fields.some(field => !editFields.has(field) && field !== 'verificado' && field !== 'confirmacion')) return invalid();
    if (changesArchive && (fields.length !== 1 || !states.includes(body.confirmacion))) return invalid();
    if (changesState && !states.includes(body.verificado)) return invalid();

    const gates = [];
    if (fields.some(field => editFields.has(field))) gates.push(edit);
    if (changesState) gates.push(validate);
    if (changesArchive) gates.push(archive);

    function checkNext(error) {
      if (error) return next(error);
      const gate = gates.shift();
      if (gate) return gate(req, res, checkNext);
      if (changesState) body.verificado = [true, 1, '1', 'true'].includes(body.verificado);
      if (changesArchive) body.confirmacion = [true, 1, '1', 'true'].includes(body.confirmacion);
      body.usuarioEdicion = req.user.email || '';
      return next();
    }
    return checkNext();
  };
}

module.exports = { createPaymentUpdateFields, paymentUpdateFields: createPaymentUpdateFields() };
