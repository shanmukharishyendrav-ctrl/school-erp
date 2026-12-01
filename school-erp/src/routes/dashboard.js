const router = require('express').Router();
const pool = require('../db');
const { ah, today } = require('../util');
const { authenticate } = require('../middleware/auth');

router.use(authenticate);
const pct = (att, total) => (total ? Math.round((att / total) * 1000) / 10 : null);

router.get('/', ah(async (req, res) => {
  const { role, teacherId, studentId } = req.user;
  const d = today();

  if (role === 'student') {
    const [[r]] = await pool.query(
      `SELECT COUNT(*) total, COALESCE(SUM(status='present'),0) present, COALESCE(SUM(status='late'),0) late,
              COALESCE(SUM(status='absent'),0) absent FROM attendance WHERE student_id=?`, [studentId]);
    return res.json({ role, total: +r.total, present: +r.present, late: +r.late, absent: +r.absent,
      percentage: pct(+r.present + +r.late, +r.total) });
  }

  const scope = role === 'teacher' ? 'WHERE c.teacher_id = ?' : '';
  const sp = role === 'teacher' ? [teacherId] : [];
  const [classes] = await pool.query(
    `SELECT c.id, CONCAT(c.name,'-',c.section) AS label, c.academic_year,
       (SELECT COUNT(*) FROM enrollments e WHERE e.class_id=c.id) AS students,
       (SELECT COUNT(*) FROM attendance a WHERE a.class_id=c.id AND a.attendance_date=?) AS marked_today,
       (SELECT COUNT(*) FROM attendance a WHERE a.class_id=c.id) AS total_records,
       (SELECT COUNT(*) FROM attendance a WHERE a.class_id=c.id AND a.status<>'absent') AS attended
     FROM classes c ${scope} ORDER BY c.name, c.section`, [d, ...sp]);

  const [[todayRow]] = await pool.query(
    `SELECT COALESCE(SUM(a.status='present'),0) present, COALESCE(SUM(a.status='late'),0) late,
            COALESCE(SUM(a.status='absent'),0) absent
       FROM attendance a JOIN classes c ON c.id=a.class_id ${scope ? scope + ' AND' : 'WHERE'} a.attendance_date=?`, [...sp, d]);

  const classRows = classes.map((c) => ({
    id: c.id, label: c.label, academic_year: c.academic_year, students: +c.students,
    marked_today: +c.marked_today > 0, percentage: pct(+c.attended, +c.total_records),
  }));
  const totalRecords = classes.reduce((a, c) => a + +c.total_records, 0);
  const attended = classes.reduce((a, c) => a + +c.attended, 0);
  const out = {
    role, date: d, classes: classRows, overall_percentage: pct(attended, totalRecords),
    today: { present: +todayRow.present, late: +todayRow.late, absent: +todayRow.absent },
  };

  if (role === 'admin') {
    const [[t]] = await pool.query(
      `SELECT (SELECT COUNT(*) FROM students WHERE is_active=1) students,
              (SELECT COUNT(*) FROM students WHERE is_active=0) inactive_students,
              (SELECT COUNT(*) FROM teachers WHERE is_active=1) teachers,
              (SELECT COUNT(*) FROM classes) classes`);
    out.totals = { students: +t.students, inactive_students: +t.inactive_students, teachers: +t.teachers, classes: +t.classes };
  } else {
    const [[t]] = await pool.query(
      `SELECT COUNT(DISTINCT e.student_id) students FROM enrollments e JOIN classes c ON c.id=e.class_id WHERE c.teacher_id=?`, [teacherId]);
    out.totals = { classes: classes.length, students: +t.students };
  }
  res.json(out);
}));

module.exports = router;
