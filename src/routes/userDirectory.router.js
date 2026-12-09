const router = require('express').Router();
const db = require('../utils/connection');
const verify = require('../utils/verifyJWT');
const { isSuperAdmin } = require('../utils/sessionSecurity');
const { paymentAccess: permissionAccess } = require('../security/paymentAccess');
const catchError = require('../utils/catchError');
const { getParticipantRecord } = require('../controllers/participantRecord.controllers');

const readUsers = permissionAccess('users.read');
const publicFields = 'id, "firstName", "lastName", email, cellular, role, "isVerified"';
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

router.get('/admin/users', verify, readUsers, catchError(async (req, res) => {
  const search = String(req.query.search || '').trim().slice(0, 100);
  const page = Math.max(1, Math.min(100000, parseInt(req.query.page, 10) || 1));
  const limit = 25;
  const filter = `WHERE strpos(lower(concat_ws(' ', "firstName", "lastName", email, "cI")), lower(:search)) > 0 OR :search = ''`;
  const [[{total}]] = await db.query(`SELECT count(*)::int AS total FROM users ${filter}`, {replacements:{search}});
  const [rows] = await db.query(`SELECT ${publicFields}, "cI" FROM users ${filter}
    ORDER BY "lastName", "firstName", id LIMIT :limit OFFSET :offset`, {
      replacements: {search, limit, offset: (page - 1) * limit},
    });
  const users = rows.map(({cI, ...user}) => ({...user, protected: isSuperAdmin({cI})}));
  res.set('Cache-Control', 'private, no-store').json({users,total,page,limit});
}));

router.get('/admin/users/:id/expediente', verify, readUsers, catchError(getParticipantRecord));

router.patch('/admin/users/:id', verify, readUsers, permissionAccess('users.update'), catchError(async (req, res) => {
  const { id } = req.params;
  const body = req.body;
  const fields = ['firstName', 'lastName', 'cellular'];
  if (!uuid.test(id) || !body || Array.isArray(body) || Object.keys(body).length !== fields.length ||
      !fields.every(field => typeof body[field] === 'string')) {
    return res.status(400).json({message:'Envía únicamente nombres, apellidos y celular.'});
  }
  const firstName = body.firstName.trim();
  const lastName = body.lastName.trim();
  const cellular = body.cellular.trim();
  if (!firstName || !lastName || firstName.length > 100 || lastName.length > 100 ||
      cellular.length > 30 || !/^[0-9+() .-]*$/.test(cellular)) {
    return res.status(400).json({message:'Revisa los nombres, apellidos y celular.'});
  }

  const result = await db.transaction(async transaction => {
    const query = async (sql, replacements) => (await db.query(sql, {replacements, transaction}))[0];
    const [account] = await query('SELECT id, "cI", "firstName", "lastName", cellular FROM users WHERE id=:id FOR UPDATE', {id});
    if (!account) return {status:404, message:'Usuario no encontrado.'};
    if (isSuperAdmin(account)) return {status:403, message:'Cuenta principal protegida.'};

    const values = {firstName,lastName,cellular:cellular || null};
    const changed = fields.filter(field => values[field] !== account[field]);
    if (changed.length) {
      await query(`UPDATE users SET "firstName"=:firstName, "lastName"=:lastName,
        cellular=:cellular, "updatedAt"=now() WHERE id=:id`, {id,...values});
      await query(`INSERT INTO permission_audit_logs(actor_id,action,details)
        VALUES (:actor,'user_profile_update',CAST(:details AS jsonb))`, {
          actor:req.user.id,details:JSON.stringify({id,fields:changed}),
        });
    }
    return {status:200, ...values};
  });
  if (result.status !== 200) return res.status(result.status).json({message:result.message});
  const {status,...user} = result;
  return res.json({id,...user});
}));

module.exports = router;
