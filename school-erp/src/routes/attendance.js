const router = require('express').Router();
const pool = require('../db');
const { ah, httpErr, validId, validDate, today, audit } = require('../util');
const { authenticate, requireRole } = require('../middleware/auth');

router.use(authenticate);
const STATUSES = ['present', 'absent', 'late'];

async function ownedClass(req, classId) {
  if (!classId) throw httpErr(400, 'class_id is required');
  const [rows] = await pool.query('SELECT id, teacher_id FROM classes WHERE id=?', [classId]);
  if (!rows.length) throw httpErr(404, 'Class not found');
  if (req.user.role === 'teacher' && (!req.user.teacherId || rows[0].teacher_id !== req.user.teacherId)) {
    throw httpErr(403, 'This is not your class');
  }
  return rows[0];
}

// ---- Student: own attendance + summary
router.get('/me', requireRole('student'), ah(async (req, res) => {
  const [records] = await pool.query(
    `SELECT a.attendance_date AS date, a.status, CONCAT(c.name,'-',c.section) AS class
       FROM attendance a JOIN classes c ON c.id = a.class_id
      WHERE a.student_id = ? ORDER BY a.attendance_date DESC LIMIT 300`, [req.user.studentId]);
  const count = (s) => records.filter((r) => r.status === s).length;
  const total = records.length;
  res.json({
    summary: {
      total, present: count('present'), late: count('late'), absent: count('absent'),
      percentage: total ? Math.round(((count('present') + count('late')) / total) * 1000) / 10 : null,
    },
    records,
  });
}));

// ---- Teacher/Admin: roll for a class on a date (everyone enrolled, with current status if marked)
router.get('/', requireRole('admin', 'teacher'), ah(async (req, res) => {
  const classId = validId(req.query.class_id);
  const date = req.query.date;
  if (!validDate(date)) throw httpErr(400, 'date must be YYYY-MM-DD');
  await ownedClass(req, classId);
  const [rows] = await pool.query(
    `SELECT s.id AS student_id, s.admission_no, s.first_name, s.last_name, a.status
       FROM enrollments e JOIN students s ON s.id = e.student_id AND s.is_active = 1
       LEFT JOIN attendance a ON a.student_id = s.id AND a.class_id = e.class_id AND a.attendance_date = ?
      WHERE e.class_id = ? ORDER BY s.first_name, s.last_name`, [date, classId]);
  res.json({ class_id: classId, date, records: rows });
}));

// ---- Mark OR correct attendance (upsert). A teacher may correct only for their own classes.
router.put('/', requireRole('admin', 'teacher'), ah(async (req, res) => {
  const { class_id, date, records } = req.body || {};
  const classId = validId(class_id);
  if (!validDate(date)) throw httpErr(400, 'date must be YYYY-MM-DD');
  if (date > today()) throw httpErr(400, 'Cannot mark attendance for a future date');
  if (!Array.isArray(records) || !records.length || records.length > 500) throw httpErr(400, 'records must be a non-empty list');
  await ownedClass(req, classId);

  const seen = new Set();
  for (const r of records) {
    const sid = validId(r && r.student_id);
    if (!sid) throw httpErr(400, 'Every record needs a valid student_id');
    if (!STATUSES.includes(r.status)) throw httpErr(400, `status must be one of: ${STATUSES.join(', ')}`);
    if (seen.has(sid)) throw httpErr(400, 'Duplicate student in records');
    seen.add(sid);
  }
  const ids = [...seen];
  const placeholders = ids.map(() => '?').join(',');
  const [enrolled] = await pool.query(
    `SELECT student_id FROM enrollments WHERE class_id=? AND student_id IN (${placeholders})`,
    [classId, ...ids]
  );
  if (enrolled.length !== seen.size) throw httpErr(400, 'One or more students are not enrolled in this class');

  const values = records.map((r) => [Number(r.student_id), classId, date, r.status, req.user.id]);
  await pool.upsertAttendance(values);
  await audit(req.user.id, 'attendance', 'class', classId, `${date}: ${records.length} records`);
  res.json({ message: 'Attendance saved', saved: records.length });
}));

module.exports = router;
