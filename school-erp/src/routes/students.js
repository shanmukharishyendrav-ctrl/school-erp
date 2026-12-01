const router = require('express').Router();
const bcrypt = require('bcryptjs');
const pool = require('../db');
const { ah, httpErr, cleanPerson, checkPassword, idParam, validId, blank, audit } = require('../util');
const { authenticate, requireRole } = require('../middleware/auth');

router.use(authenticate);

const DEFAULT_PASSWORD = 'Student@123';
const CLASSES_EXPR = pool.isSqlite
  ? "GROUP_CONCAT(CONCAT(c.name,'-',c.section), ', ')"
  : "GROUP_CONCAT(CONCAT(c.name,'-',c.section) ORDER BY c.name SEPARATOR ', ')";
const SELECT = `SELECT s.id, s.admission_no, u.username, s.first_name, s.last_name, s.dob, s.gender, s.email,
  s.parent_name, s.parent_phone, s.is_active,
  (SELECT ${CLASSES_EXPR}
     FROM enrollments e JOIN classes c ON c.id = e.class_id WHERE e.student_id = s.id) AS classes
  FROM students s JOIN users u ON u.id = s.user_id`;

async function getStudent(id) {
  const [rows] = await pool.query(`${SELECT} WHERE s.id = ?`, [id]);
  return rows[0];
}

// ---- Student: own profile (must be declared before /:id)
router.get('/me', requireRole('student'), ah(async (req, res) => {
  const s = await getStudent(req.user.studentId);
  if (!s) throw httpErr(404, 'Student profile not found');
  res.json(s);
}));

// ---- Admin + Teacher: list / search / filter
router.get('/', requireRole('admin', 'teacher'), ah(async (req, res) => {
  const { search, class_id, active } = req.query;
  const where = [], p = [];
  if (req.user.role === 'teacher') {
    where.push(`EXISTS (SELECT 1 FROM enrollments e JOIN classes c ON c.id = e.class_id
                         WHERE e.student_id = s.id AND c.teacher_id = ?)`);
    p.push(req.user.teacherId);
  }
  if (search) {
    const q = `%${String(search).slice(0, 60)}%`;
    where.push(`(s.first_name LIKE ? OR s.last_name LIKE ? OR s.admission_no LIKE ? OR CONCAT(s.first_name,' ',s.last_name) LIKE ?)`);
    p.push(q, q, q, q);
  }
  if (class_id) {
    const cid = validId(class_id);
    if (!cid) throw httpErr(400, 'Invalid class_id');
    where.push('EXISTS (SELECT 1 FROM enrollments e WHERE e.student_id = s.id AND e.class_id = ?)');
    p.push(cid);
  }
  if (active === '0' || active === '1') { where.push('s.is_active = ?'); p.push(Number(active)); }
  const [rows] = await pool.query(
    `${SELECT} ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY s.first_name, s.last_name`, p);
  res.json(rows);
}));

// ---- One student (admin: any; teacher: only students in own classes; student: self)
router.get('/:id', ah(async (req, res) => {
  const id = idParam(req.params.id);
  const s = await getStudent(id);
  if (!s) throw httpErr(404, 'Student not found');
  if (req.user.role === 'student' && req.user.studentId !== id) throw httpErr(403, 'You can only view your own profile');
  if (req.user.role === 'teacher') {
    const [r] = await pool.query(
      `SELECT 1 FROM enrollments e JOIN classes c ON c.id = e.class_id
        WHERE e.student_id = ? AND c.teacher_id = ? LIMIT 1`, [id, req.user.teacherId]);
    if (!r.length) throw httpErr(403, 'This student is not in your classes');
  }
  res.json(s);
}));

// ---- Admin only below
router.post('/', requireRole('admin'), ah(async (req, res) => {
  const { data, errs } = cleanPerson(req.body, 'student');
  const rawUser = typeof req.body.username === 'string' ? req.body.username.trim() : '';
  if (rawUser && !/^[A-Za-z0-9._-]{3,30}$/.test(rawUser)) {
    errs.push('username must be 3-30 letters, digits, . _ -');
  }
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
  const username = (rawUser || data.admission_no).toLowerCase();
  const pwd = checkPassword(req.body.password, false) || DEFAULT_PASSWORD;
  const hash = await bcrypt.hash(pwd, 10);

  const id = await pool.tx(async (c) => {
    const [u] = await c.query('INSERT INTO users(username,password_hash,role) VALUES (?,?,?)',
      [username, hash, 'student']);
    const [s] = await c.query(
      `INSERT INTO students(user_id,admission_no,first_name,last_name,dob,gender,email,parent_name,parent_phone)
       VALUES (?,?,?,?,?,?,?,?,?)`,
      [u.insertId, data.admission_no, data.first_name, data.last_name, data.dob, data.gender, data.email, data.parent_name, data.parent_phone]);
    if (classId) {
      await c.query('INSERT INTO enrollments(student_id,class_id) VALUES (?,?)', [s.insertId, classId]);
    }
    return s.insertId;
  });
  await audit(req.user.id, 'create', 'student', id, username);
  res.status(201).json(await getStudent(id));
}));

router.put('/:id', requireRole('admin'), ah(async (req, res) => {
  const id = idParam(req.params.id);
  const existing = await getStudent(id);
  if (!existing) throw httpErr(404, 'Student not found');
  const { data, errs } = cleanPerson({ ...req.body, admission_no: existing.admission_no }, 'student');
  if (errs.length) throw httpErr(400, errs.join('; '));
  const pwd = checkPassword(req.body.password, false);

  await pool.tx(async (c) => {
    await c.query(
      `UPDATE students SET first_name=?, last_name=?, dob=?, gender=?, email=?, parent_name=?, parent_phone=? WHERE id=?`,
      [data.first_name, data.last_name, data.dob, data.gender, data.email, data.parent_name, data.parent_phone, id]);
    if (pwd) await c.query('UPDATE users SET password_hash=? WHERE id=(SELECT user_id FROM students WHERE id=?)',
      [await bcrypt.hash(pwd, 10), id]);
  });
  await audit(req.user.id, 'update', 'student', id, existing.admission_no);
  res.json(await getStudent(id));
}));

router.patch('/:id/active', requireRole('admin'), ah(async (req, res) => {
  const id = idParam(req.params.id);
  if (typeof req.body.is_active !== 'boolean') throw httpErr(400, 'is_active (true/false) is required');
  if (!(await getStudent(id))) throw httpErr(404, 'Student not found');
  const v = req.body.is_active ? 1 : 0;
  await pool.tx(async (c) => {
    await c.query('UPDATE students SET is_active=? WHERE id=?', [v, id]);
    await c.query('UPDATE users SET is_active=? WHERE id=(SELECT user_id FROM students WHERE id=?)', [v, id]);
  });
  await audit(req.user.id, v ? 'activate' : 'deactivate', 'student', id);
  res.json(await getStudent(id));
}));

router.delete('/:id', requireRole('admin'), ah(async (req, res) => {
  const id = idParam(req.params.id);
  const s = await getStudent(id);
  if (!s) throw httpErr(404, 'Student not found');
  // deleting the user row cascades to student, enrollments and attendance
  await pool.query('DELETE FROM users WHERE id=(SELECT user_id FROM students WHERE id=?)', [id]);
  await audit(req.user.id, 'delete', 'student', id, s.admission_no);
  res.json({ message: 'Student deleted' });
}));

module.exports = router;
