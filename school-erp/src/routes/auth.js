const router = require('express').Router();
const bcrypt = require('bcryptjs');
const pool = require('../db');
const { ah, httpErr, checkPassword, audit } = require('../util');
const { authenticate, sign } = require('../middleware/auth');

const DUMMY = bcrypt.hashSync('not-a-real-password', 10); // keeps timing equal for unknown users
const fails = new Map(); // simple brute-force guard: key -> {n, until}
const MAX = 20, WINDOW = 15 * 60 * 1000;

router.post('/login', ah(async (req, res) => {
  const { username, password } = req.body || {};
  if (typeof username !== 'string' || typeof password !== 'string' || !username.trim() || !password)
    throw httpErr(400, 'Username and password are required');

  const cleanUser = username.trim();
  const key = `${req.ip}|${cleanUser.toLowerCase()}`;
  const f = fails.get(key);
  if (f && f.until > Date.now() && f.n >= MAX) throw httpErr(429, 'Too many failed attempts. Try again later.');

  const [rows] = await pool.query(
    `SELECT u.id, u.username, u.password_hash, u.role, u.is_active,
            t.first_name AS t_first, t.last_name AS t_last,
            s.first_name AS s_first, s.last_name AS s_last
       FROM users u
       LEFT JOIN teachers t ON t.user_id = u.id
       LEFT JOIN students s ON s.user_id = u.id
      WHERE LOWER(u.username) = LOWER(?)`,
    [cleanUser]
  );
  const u = rows[0];
  const ok = await bcrypt.compare(password, u ? u.password_hash : DUMMY);
  if (!u || !ok || !u.is_active) {
    const cur = f && f.until > Date.now() ? f : { n: 0, until: Date.now() + WINDOW };
    cur.n++; fails.set(key, cur);
    throw httpErr(401, 'Invalid username or password'); // same message for every failure
  }
  fails.delete(key);
  const displayName = u.t_first ? `${u.t_first} ${u.t_last}` : u.s_first ? `${u.s_first} ${u.s_last}` : 'Administrator';
  res.json({ token: sign(u), user: { id: u.id, username: u.username, role: u.role, displayName } });
}));

router.post('/reset-password', ah(async (req, res) => {
  const { username, verification, new_password } = req.body || {};
  if (typeof username !== 'string' || typeof verification !== 'string' || !username.trim() || !verification.trim()) {
    throw httpErr(400, 'Username and verification email/phone/code are required');
  }
  const pwd = checkPassword(new_password, true);
  const cleanUser = username.trim();
  const key = `reset|${req.ip}|${cleanUser.toLowerCase()}`;
  const f = fails.get(key);
  if (f && f.until > Date.now() && f.n >= MAX) throw httpErr(429, 'Too many failed attempts. Try again later.');

  const [rows] = await pool.query(
    `SELECT u.id, u.username, u.role, u.is_active,
            t.email AS t_email, t.phone AS t_phone,
            s.email AS s_email, s.parent_phone AS s_phone
       FROM users u
       LEFT JOIN teachers t ON t.user_id = u.id
       LEFT JOIN students s ON s.user_id = u.id
      WHERE LOWER(u.username) = LOWER(?)`,
    [cleanUser]
  );
  const u = rows[0];
  const v = verification.trim();
  const normPhone = (p) => String(p || '').replace(/[\s-]/g, '');
  let verified = false;
  if (u && u.is_active) {
    if (u.role === 'teacher') {
      verified = Boolean((u.t_email && u.t_email.toLowerCase() === v.toLowerCase()) ||
        (u.t_phone && normPhone(u.t_phone) === normPhone(v)));
    } else if (u.role === 'student') {
      verified = Boolean((u.s_email && u.s_email.toLowerCase() === v.toLowerCase()) ||
        (u.s_phone && normPhone(u.s_phone) === normPhone(v)));
    } else if (u.role === 'admin') {
      const code = (process.env.ADMIN_RESET_CODE || '').trim();
      verified = Boolean(code && v === code);
    }
  }

  if (!verified) {
    const cur = f && f.until > Date.now() ? f : { n: 0, until: Date.now() + WINDOW };
    cur.n++; fails.set(key, cur);
    throw httpErr(400, 'Username or verification details did not match');
  }

  fails.delete(key);
  const hash = await bcrypt.hash(pwd, 10);
  await pool.query('UPDATE users SET password_hash=? WHERE id=?', [hash, u.id]);
  await audit(u.id, 'reset_password', 'user', u.id, u.username);
  res.json({ message: 'Password updated successfully. You can now sign in.' });
}));

router.get('/me', authenticate, (req, res) => res.json({ user: req.user }));

module.exports = router;
