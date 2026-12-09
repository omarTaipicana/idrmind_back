const db = require('../utils/connection');
const catchError = require('../utils/catchError');

const ownedEvaluations = `
  FROM psychometric_evaluations evaluation
  JOIN inscripcions enrollment ON enrollment.id=evaluation."inscripcionId"
  WHERE enrollment."userId"=:userId`;

const authorized = `
  (EXISTS (SELECT 1 FROM pagos payment
    WHERE payment."psychometricEvaluationId"=evaluation.id
      AND payment.verificado IS TRUE AND payment."tipoPago"='test_psicometrico')
  OR EXISTS (SELECT 1 FROM benefit_coupon_redemptions redemption
    WHERE redemption."evaluationId"=evaluation.id
      AND redemption.servicio='resultados' AND redemption.cubierto IS TRUE))`;

const list = catchError(async (req,res) => {
  const page=Math.min(10000,Math.max(1,parseInt(req.query.page,10)||1));
  const [rows]=await db.query(`
    SELECT evaluation.id,test.nombre AS "testName",evaluation.estado,
      evaluation."numeroEvaluacion",evaluation."fechaInicio",evaluation."fechaFinalizacion",
      evaluation."createdAt", evaluation."resultadoLiberado", ${authorized} AS authorized
    FROM psychometric_evaluations evaluation
    JOIN inscripcions enrollment ON enrollment.id=evaluation."inscripcionId"
    LEFT JOIN psychometric_tests test ON test.id=evaluation."testId"
    WHERE enrollment."userId"=:userId
    ORDER BY evaluation."createdAt" DESC,evaluation.id DESC LIMIT 21 OFFSET :offset`,{
      replacements:{userId:req.user.id,offset:(page-1)*20},
    });
  const items=rows.slice(0,20).map(({resultadoLiberado,authorized,...row})=>({
    ...row,
    resultStatus:row.estado!=='completada'?'unavailable':
      resultadoLiberado&&authorized?'available':authorized?'pending_release':'pending_authorization',
  }));
  return res.set('Cache-Control','private, no-store').json({items,page,hasMore:rows.length>20});
});

async function canOpenResult(userId,evaluationId) {
  const [[row]]=await db.query(`
    SELECT (evaluation.estado='completada' AND evaluation."resultadoLiberado" IS TRUE
      AND ${authorized}) AS allowed
    ${ownedEvaluations} AND evaluation.id=:evaluationId LIMIT 1`,{replacements:{userId,evaluationId}});
  return row ? row.allowed : null;
}

module.exports={list,canOpenResult};
