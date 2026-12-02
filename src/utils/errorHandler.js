const errorHandler = (error, _req, res, next) => {
  if (res.headersSent) return next(error);
  if (error.name === 'SequelizeValidationError') return res.status(400).json({message:'Datos inválidos'});
  if (error.name === 'SequelizeForeignKeyConstraintError') return res.status(409).json({message:'El registro tiene relaciones existentes'});
  if (Number.isInteger(error.status) && error.status >= 400 && error.status < 500) return res.status(error.status).json({message:'Solicitud no válida'});
  console.error('Error de solicitud:', error.name || 'Error');
  if (process.env.APP_ENV === 'local') {
    // No registrar URL con parámetros, SQL, mensajes arbitrarios ni credenciales.
    const frames = String(error.stack || '').split('\n').filter(line => /^\s+at /.test(line)).slice(0, 8);
    console.error('Diagnóstico local:', _req?.method || '', _req?.route?.path || '', 500, frames.join('\n'));
  }
  return res.status(500).json({message:'Error interno del servidor'});
};
module.exports = errorHandler;
