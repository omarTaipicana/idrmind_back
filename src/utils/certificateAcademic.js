const defaultIdleMinutes = 120;

async function activityRule(db, transaction) {
  const [[rule]] = await db.query(
    'SELECT id, idle_minutes FROM certificate_activity_rules ORDER BY id DESC LIMIT 1',
    {transaction},
  );
  return rule;
}

function evaluateRequirements(rule, metrics) {
  const checks = [
    {id:'grade', required:rule.min_grade, actual:metrics.grade},
    {id:'class', required:rule.min_class_minutes, actual:metrics.classSeconds, seconds:true},
    {id:'zoom', required:rule.min_zoom_minutes, actual:metrics.zoomSeconds, seconds:true},
  ].filter(check => check.required != null).map(({id, required, actual, seconds}) => {
    const minimum = Number(required) * (seconds ? 60 : 1);
    const value = actual == null || !Number.isFinite(Number(actual)) ? null : Number(actual);
    return {id, minimum, actual:value, missing:value == null ? null : Math.max(0, minimum - value)};
  });
  const status = checks.some(check => check.missing == null) ? 'unavailable'
    : checks.some(check => check.missing > 0) ? 'incomplete' : 'eligible';
  return {status, checks};
}

async function readMetrics(db, userId, courseId, idleMinutes) {
  if (db.disabled) return null;
  const replacements = {userId, courseId, idle:idleMinutes * 60};
  const results = await Promise.allSettled([
    db.query(`SELECT gg.finalgrade AS grade FROM mdl_grade_grades gg
      JOIN mdl_grade_items gi ON gi.id=gg.itemid
      WHERE gg.userid=:userId AND gi.courseid=:courseId AND gi.itemtype='course'`, {replacements}),
    db.query(`SELECT COALESCE(SUM(CASE WHEN gap BETWEEN 1 AND :idle THEN gap ELSE 0 END),0) AS seconds
      FROM (SELECT LEAD(timecreated) OVER (ORDER BY timecreated)-timecreated AS gap
        FROM mdl_logstore_standard_log WHERE userid=:userId AND courseid=:courseId) AS activity`, {replacements}),
    db.query(`SELECT CASE WHEN COUNT(d.id)>0 THEN SUM(COALESCE(p.duration,0)) ELSE NULL END AS seconds
      FROM mdl_zoom z JOIN mdl_zoom_meeting_details d ON d.zoomid=z.id
      LEFT JOIN mdl_zoom_meeting_participants p ON p.detailsid=d.id AND p.userid=:userId
      WHERE z.course=:courseId`, {replacements}),
  ]);
  const [grade, activity, zoom] = results.map(result =>
    result.status === 'fulfilled' ? result.value[0][0] : null,
  );
  return {grade:grade?.grade, classSeconds:activity?.seconds, zoomSeconds:zoom?.seconds};
}

module.exports = {defaultIdleMinutes, activityRule, evaluateRequirements, readMetrics};
