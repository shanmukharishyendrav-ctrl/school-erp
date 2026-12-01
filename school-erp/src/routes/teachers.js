const router = require('express').Router();
const bcrypt = require('bcryptjs');
const pool = require('../db');
const { ah, httpErr, cleanPerson, checkPassword, idParam, validId, blank, audit } = require('../util');
const { authenticate, requireRole } = require('../middleware/auth');

router.use(authenticate, requireRole('admin')); // whole resource is admin-only

const DEFAULT_PASSWORD = 'Teacher@123';
const SELECT = `SELECT t.id, t.first_name, t.last_name, t.email, t.phone, t.subject, t.is_active, u.username,
  (SELECT COUNT(*) FROM classes c WHERE c.teacher_id = t.id) AS class_count
  FROM teachers t JOIN users u ON u.id = t.user_id`;

async function getTeacher(id) {
  const [rows] = await pool.query(`${SELECT} WHERE t.id = ?`, [id]);
  return rows[0];
}

router.get('/', ah(async (req, res) => {
  const { search, active } = req.query;
  const where = [], p = [];
  if (search) {
    const q = `%${String(search).slice(0, 60)}%`;
    where.push(`(t.first_name LIKE ? OR t.last_name LIKE ? OR t.email LIKE ? OR t.subject LIKE ?)`);
    p.push(q, q, q, q);
  }
  if (active === '0' || active === '1') { where.push('t.is_active = ?'); p.push(Number(active)); }
  const [rows] = await pool.query(`${SELECT} ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY t.first_name`, p);
  res.json(rows);
}));

router.get('/:id', ah(async (req, res) => {
  const t = await getTeacher(idParam(req.params.id));
  if (!t) throw httpErr(404, 'Teacher not found');
  res.json(t);
}));

router.post('/', ah(async (req, res) => {
  const { data, errs } = cleanPerson(req.body, 'teacher');
  if (!/^[A-Za-z0-9._-]{3,30}$/.test(data.username || '')) errs.push('username is required (3-30 letters, digits, . _ -)');
  let classId = null;
  if (!blank(req.body.class_id)) {
    classId = validId(req.body.class_id);
    if (!classId) errs.push('Invalid class_id');
  }
  if (errs.length) throw httpErr(400, errs.join('; '));
  if (classId) {
    const [cls] = await pool.query('SELECT id FROM classes WHERE id=?', [classId]);
    if (!cls.length) throw httpErr(404, 'Selected class not found');
  }
  const hash = await bcrypt.hash(checkPassword(req.body.password, false) || DEFAULT_PASSWORD, 10);

  const id = await pool.tx(async (c) => {
    const [u] = await c.query('INSERT INTO users(username,password_hash,role) VALUES (?,?,?)', [data.username, hash, 'teacher']);
    const [t] = await c.query(
      'INSERT INTO teachers(user_id,first_name,last_name,email,phone,subject) VALUES (?,?,?,?,?,?)',
      [u.insertId, data.first_name, data.last_name, data.email, data.phone, data.subject]);
    if (classId) {
      await c.query('UPDATE classes SET teacher_id=? WHERE id=?', [t.insertId, classId]);
    }
    return t.insertId;
  });
  await audit(req.user.id, 'create', 'teacher', id, data.username);
  res.status(201).json(await getTeacher(id));
}));

router.put('/:id', ah(async (req, res) => {
  const id = idParam(req.params.id);
  if (!(await getTeacher(id))) throw httpErr(404, 'Teacher not found');
  const { data, errs } = cleanPerson(req.body, 'teacher');
  if (errs.length) throw httpErr(400, errs.join('; '));
  const pwd = checkPassword(req.body.password, false);
  await pool.tx(async (c) => {
    await c.query('UPDATE teachers SET first_name=?, last_name=?, email=?, phone=?, subject=? WHERE id=?',
      [data.first_name, data.last_name, data.email, data.phone, data.subject, id]);
    if (pwd) await c.query('UPDATE users SET password_hash=? WHERE id=(SELECT user_id FROM teachers WHERE id=?)',
      [await bcrypt.hash(pwd, 10), id]);
  });
  await audit(req.user.id, 'update', 'teacher', id);
  res.json(await getTeacher(id));
}));

router.patch('/:id/active', ah(async (req, res) => {
  const id = idParam(req.params.id);
  if (typeof req.body.is_active !== 'boolean') throw httpErr(400, 'is_active (true/false) is required');
  if (!(await getTeacher(id))) throw httpErr(404, 'Teacher not found');
  const v = req.body.is_active ? 1 : 0;
  await pool.tx(async (c) => {
    await c.query('UPDATE teachers SET is_active=? WHERE id=?', [v, id]);
    await c.query('UPDATE users SET is_active=? WHERE id=(SELECT user_id FROM teachers WHERE id=?)', [v, id]);
  });
  await audit(req.user.id, v ? 'activate' : 'deactivate', 'teacher', id);
  res.json(await getTeacher(id));
}));

router.delete('/:id', ah(async (req, res) => {
  const id = idParam(req.params.id);
  if (!(await getTeacher(id))) throw httpErr(404, 'Teacher not found');
  // classes keep existing; their teacher_id becomes NULL (FK ON DELETE SET NULL)
  await pool.query('DELETE FROM users WHERE id=(SELECT user_id FROM teachers WHERE id=?)', [id]);
  await audit(req.user.id, 'delete', 'teacher', id);
  res.json({ message: 'Teacher deleted' });
}));

module.exports = router;
