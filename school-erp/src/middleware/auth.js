const jwt = require('jsonwebtoken');
const pool = require('../db');
const { httpErr, ah } = require('../util');

const SECRET = process.env.JWT_SECRET || 'dev-secret-change-me';

// Verifies the token AND re-checks the user in the DB, so a deactivated user is locked out immediately.
const authenticate = ah(async (req, res, next) => {
  const h = req.headers.authorization || '';
  if (!h.startsWith('Bearer ')) throw httpErr(401, 'Authentication required');
  let payload;
  try { payload = jwt.verify(h.slice(7), SECRET); } catch { throw httpErr(401, 'Invalid or expired token'); }

  const [rows] = await pool.query(
    `SELECT u.id, u.username, u.role, u.is_active,
            t.id AS teacher_id, t.first_name AS t_first, t.last_name AS t_last,
            s.id AS student_id, s.first_name AS s_first, s.last_name AS s_last
       FROM users u
       LEFT JOIN teachers t ON t.user_id = u.id
       LEFT JOIN students s ON s.user_id = u.id
      WHERE u.id = ?`, [payload.id]);
  const u = rows[0];
  if (!u || !u.is_active) throw httpErr(401, 'Account not available');
  const displayName = u.t_first ? `${u.t_first} ${u.t_last}` : u.s_first ? `${u.s_first} ${u.s_last}` : 'Administrator';
  req.user = { id: u.id, username: u.username, role: u.role, displayName, teacherId: u.teacher_id, studentId: u.student_id };
  next();
});

const requireRole = (...roles) => (req, res, next) =>
  roles.includes(req.user.role) ? next() : next(httpErr(403, 'You do not have permission to do this'));

const sign = (user) => jwt.sign({ id: user.id, role: user.role }, SECRET, { expiresIn: '8h' });

module.exports = { authenticate, requireRole, sign };
