const router = require('express').Router();
const pool = require('../db');
const { ah, httpErr, idParam, validId, validDate, str, blank, audit } = require('../util');
const { authenticate, requireRole } = require('../middleware/auth');

router.use(authenticate);

const SELECT = `SELECT c.id, c.name, c.section, c.academic_year, c.teacher_id,
  CASE WHEN t.id IS NULL THEN NULL ELSE CONCAT(t.first_name,' ',t.last_name) END AS teacher_name,
  (SELECT COUNT(*) FROM enrollments e WHERE e.class_id = c.id) AS student_count
  FROM classes c LEFT JOIN teachers t ON t.id = c.teacher_id`;

async function getClass(id) {
  const [rows] = await pool.query(`${SELECT} WHERE c.id = ?`, [id]);
  return rows[0];
}
// admin: any class; teacher: only the classes assigned to them
async function classFor(req, id) {
  const c = await getClass(id);
  if (!c) throw httpErr(404, 'Class not found');
  if (req.user.role === 'teacher' && (!req.user.teacherId || c.teacher_id !== req.user.teacherId)) throw httpErr(403, 'This is not your class');
  if (req.user.role === 'student') throw httpErr(403, 'Not allowed');
  return c;
}

async function cleanClass(b) {
  b = b || {};
  const errs = [];
  const name = str(b.name), section = str(b.section), year = str(b.academic_year);
  if (!/^[A-Za-z0-9 ]{1,30}$/.test(name || '')) errs.push('name is required (e.g. 8, Grade 8)');
  if (!/^[A-Za-z0-9]{1,10}$/.test(section || '')) errs.push('section is required (e.g. A)');
  if (!/^\d{4}-\d{2}$/.test(year || '')) errs.push('academic_year must look like 2025-26');
  let teacher_id = null;
  if (!blank(b.teacher_id)) {
    teacher_id = validId(b.teacher_id);
    if (!teacher_id) errs.push('teacher_id is invalid');
    else {
      const [t] = await pool.query('SELECT is_active FROM teachers WHERE id=?', [teacher_id]);
      if (!t.length) errs.push('teacher does not exist');
      else if (!t[0].is_active) errs.push('teacher is deactivated');
    }
  }
  if (errs.length) throw httpErr(400, errs.join('; '));
  return { name, section, academic_year: year, teacher_id };
}

router.get('/', requireRole('admin', 'teacher'), ah(async (req, res) => {
  const [rows] = req.user.role === 'teacher'
    ? await pool.query(`${SELECT} WHERE c.teacher_id = ? ORDER BY c.name, c.section`, [req.user.teacherId])
    : await pool.query(`${SELECT} ORDER BY c.academic_year DESC, c.name, c.section`);
  res.json(rows);
}));

router.get('/:id', requireRole('admin', 'teacher'), ah(async (req, res) => {
  res.json(await classFor(req, idParam(req.params.id)));
}));

router.post('/', requireRole('admin'), ah(async (req, res) => {
  const d = await cleanClass(req.body);
  const [r] = await pool.query('INSERT INTO classes(name,section,academic_year,teacher_id) VALUES (?,?,?,?)',
    [d.name, d.section, d.academic_year, d.teacher_id]);
  await audit(req.user.id, 'create', 'class', r.insertId, `${d.name}-${d.section}`);
  res.status(201).json(await getClass(r.insertId));
}));

router.put('/:id', requireRole('admin'), ah(async (req, res) => {
  const id = idParam(req.params.id);
  if (!(await getClass(id))) throw httpErr(404, 'Class not found');
  const d = await cleanClass(req.body);
  await pool.query('UPDATE classes SET name=?, section=?, academic_year=?, teacher_id=? WHERE id=?',
    [d.name, d.section, d.academic_year, d.teacher_id, id]);
  await audit(req.user.id, 'update', 'class', id, d.teacher_id ? `teacher ${d.teacher_id}` : 'no teacher');
  res.json(await getClass(id));
}));

router.delete('/:id', requireRole('admin'), ah(async (req, res) => {
  const id = idParam(req.params.id);
  if (!(await getClass(id))) throw httpErr(404, 'Class not found');
  await pool.query('DELETE FROM classes WHERE id=?', [id]); // enrollments + attendance cascade
  await audit(req.user.id, 'delete', 'class', id);
  res.json({ message: 'Class deleted' });
}));

// ---- students in a class (admin or assigned teacher)
router.get('/:id/students', requireRole('admin', 'teacher'), ah(async (req, res) => {
  const id = idParam(req.params.id);
  await classFor(req, id);
  const [rows] = await pool.query(
    `SELECT s.id, s.admission_no, s.first_name, s.last_name, s.parent_name, s.parent_phone, s.is_active
       FROM enrollments e JOIN students s ON s.id = e.student_id
      WHERE e.class_id = ? ORDER BY s.first_name, s.last_name`, [id]);
  res.json(rows);
}));

router.post('/:id/students', requireRole('admin'), ah(async (req, res) => {
  const id = idParam(req.params.id);
  if (!(await getClass(id))) throw httpErr(404, 'Class not found');
  const sid = validId(req.body && req.body.student_id);
  if (!sid) throw httpErr(400, 'student_id is required');
  const [s] = await pool.query('SELECT is_active FROM students WHERE id=?', [sid]);
  if (!s.length) throw httpErr(404, 'Student not found');
  if (!s[0].is_active) throw httpErr(400, 'Cannot enroll a deactivated student');
  try {
    await pool.query('INSERT INTO enrollments(student_id,class_id) VALUES (?,?)', [sid, id]);
  } catch (e) {
    if (e.code === 'ER_DUP_ENTRY') throw httpErr(409, 'Student is already in this class');
    throw e;
  }
  await audit(req.user.id, 'enroll', 'class', id, `student ${sid}`);
  res.status(201).json({ message: 'Student enrolled' });
}));

router.delete('/:id/students/:sid', requireRole('admin'), ah(async (req, res) => {
  const id = idParam(req.params.id), sid = idParam(req.params.sid);
  const [r] = await pool.query('DELETE FROM enrollments WHERE class_id=? AND student_id=?', [id, sid]);
  if (!r.affectedRows) throw httpErr(404, 'Enrollment not found');
  await audit(req.user.id, 'unenroll', 'class', id, `student ${sid}`);
  res.json({ message: 'Student removed from class' });
}));

// ---- class-wise attendance report with percentage
router.get('/:id/report', requireRole('admin', 'teacher'), ah(async (req, res) => {
  const id = idParam(req.params.id);
  const cls = await classFor(req, id);
  const { from, to } = req.query;
  const p = [id], cond = [];
  if (from) { if (!validDate(from)) throw httpErr(400, 'from must be YYYY-MM-DD'); cond.push('a.attendance_date >= ?'); p.push(from); }
  if (to) { if (!validDate(to)) throw httpErr(400, 'to must be YYYY-MM-DD'); cond.push('a.attendance_date <= ?'); p.push(to); }
  const [rows] = await pool.query(
    `SELECT s.id, s.admission_no, s.first_name, s.last_name,
            COALESCE(SUM(a.status='present'),0) AS present, COALESCE(SUM(a.status='late'),0) AS late,
            COALESCE(SUM(a.status='absent'),0) AS absent, COUNT(a.id) AS total
       FROM enrollments e JOIN students s ON s.id = e.student_id
       LEFT JOIN attendance a ON a.student_id = s.id AND a.class_id = e.class_id ${cond.map(c => 'AND ' + c).join(' ')}
      WHERE e.class_id = ? GROUP BY s.id ORDER BY s.first_name`,
    [...p.slice(1), id]);
  const students = rows.map((r) => {
    const present = Number(r.present), late = Number(r.late), absent = Number(r.absent), total = Number(r.total);
    return { ...r, present, late, absent, total, percentage: total ? Math.round(((present + late) / total) * 1000) / 10 : null };
  });
  res.json({ class: cls, students });
}));

module.exports = router;
