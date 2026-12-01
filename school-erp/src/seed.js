const bcrypt = require('bcryptjs');

function pastWeekdays(n) {
  const out = [];
  const d = new Date();
  while (out.length < n) {
    d.setDate(d.getDate() - 1);
    if (d.getDay() !== 0 && d.getDay() !== 6) {
      out.push(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`);
    }
  }
  return out;
}

const TEACHERS = [
  ['t.sharma', 'Anita', 'Sharma', 'anita.sharma@school.test', '9876500001', 'Mathematics'],
  ['t.rao', 'Ravi', 'Rao', 'ravi.rao@school.test', '9876500002', 'Science'],
  ['t.khan', 'Imran', 'Khan', 'imran.khan@school.test', '9876500003', 'English'],
];

const STUDENTS = [
  ['Aarav', 'Reddy'], ['Diya', 'Patel'], ['Kabir', 'Singh'], ['Meera', 'Nair'],
  ['Rohan', 'Das'], ['Sana', 'Ali'], ['Vihaan', 'Gupta'], ['Isha', 'Verma'],
  ['Arjun', 'Menon'], ['Priya', 'Iyer'], ['Neha', 'Joshi'], ['Karan', 'Mehta'],
];

async function seedSampleData(exec) {
  const adminHash = await bcrypt.hash('Admin@123', 10);
  const teacherHash = await bcrypt.hash('Teacher@123', 10);
  const studentHash = await bcrypt.hash('Student@123', 10);

  const insertUser = async (username, hash, role) => {
    const [r] = await exec('INSERT INTO users(username,password_hash,role) VALUES (?,?,?)', [username, hash, role]);
    return r.insertId;
  };

  await insertUser('admin', adminHash, 'admin');

  const tid = [];
  let markerUserId = 2;
  for (const [un, fn, ln, em, ph, sub] of TEACHERS) {
    const uid = await insertUser(un, teacherHash, 'teacher');
    if (un === 't.sharma') markerUserId = uid;
    const [tr] = await exec(
      'INSERT INTO teachers(user_id,first_name,last_name,email,phone,subject) VALUES (?,?,?,?,?,?)',
      [uid, fn, ln, em, ph, sub]
    );
    tid.push(tr.insertId);
  }

  const classes = [['8', 'A', tid[0]], ['9', 'A', tid[1]], ['10', 'B', null]];
  const cid = [];
  for (const [n, s, t] of classes) {
    const [cr] = await exec(
      'INSERT INTO classes(name,section,academic_year,teacher_id) VALUES (?,?,?,?)',
      [n, s, '2025-26', t]
    );
    cid.push(cr.insertId);
  }

  const sid = [];
  for (let i = 0; i < STUDENTS.length; i++) {
    const adm = `S${String(i + 1).padStart(3, '0')}`;
    const uid = await insertUser(adm.toLowerCase(), studentHash, 'student');
    const [r] = await exec(
      `INSERT INTO students(user_id,admission_no,first_name,last_name,dob,gender,email,parent_name,parent_phone)
       VALUES (?,?,?,?,?,?,?,?,?)`,
      [
        uid, adm, STUDENTS[i][0], STUDENTS[i][1],
        `201${i % 3}-0${(i % 9) + 1}-1${i % 9}`,
        i % 2 ? 'Female' : 'Male',
        `${STUDENTS[i][0].toLowerCase()}@mail.test`,
        `Parent of ${STUDENTS[i][0]}`,
        `98765${String(10000 + i).slice(-5)}`,
      ]
    );
    sid.push(r.insertId);
    await exec('INSERT INTO enrollments(student_id,class_id) VALUES (?,?)', [r.insertId, cid[i < 6 ? 0 : i < 10 ? 1 : 2]]);
  }

  const days = pastWeekdays(8);
  for (let di = 0; di < days.length; di++) {
    const d = days[di];
    for (let si = 0; si < 10; si++) {
      const k = (si * 3 + di * 5) % 11;
      const status = k === 0 ? 'absent' : k === 5 ? 'late' : 'present';
      await exec(
        'INSERT INTO attendance(student_id,class_id,attendance_date,status,marked_by) VALUES (?,?,?,?,?)',
        [sid[si], cid[si < 6 ? 0 : 1], d, status, markerUserId]
      );
    }
  }
}

function seedSqliteSync(sqliteDb, schemaSql) {
  const adminHash = bcrypt.hashSync('Admin@123', 10);
  const teacherHash = bcrypt.hashSync('Teacher@123', 10);
  const studentHash = bcrypt.hashSync('Student@123', 10);

  sqliteDb.exec(schemaSql);
  sqliteDb.exec('BEGIN IMMEDIATE');
  try {
    const insUser = sqliteDb.prepare('INSERT INTO users(username,password_hash,role) VALUES (?,?,?)');
    const insTeacher = sqliteDb.prepare('INSERT INTO teachers(user_id,first_name,last_name,email,phone,subject) VALUES (?,?,?,?,?,?)');
    const insClass = sqliteDb.prepare('INSERT INTO classes(name,section,academic_year,teacher_id) VALUES (?,?,?,?)');
    const insStudent = sqliteDb.prepare('INSERT INTO students(user_id,admission_no,first_name,last_name,dob,gender,email,parent_name,parent_phone) VALUES (?,?,?,?,?,?,?,?,?)');
    const insEnr = sqliteDb.prepare('INSERT INTO enrollments(student_id,class_id) VALUES (?,?)');
    const insAtt = sqliteDb.prepare('INSERT INTO attendance(student_id,class_id,attendance_date,status,marked_by) VALUES (?,?,?,?,?)');

    insUser.run('admin', adminHash, 'admin');

    const tid = [];
    let markerUserId = 2;
    for (const [un, fn, ln, em, ph, sub] of TEACHERS) {
      const uid = Number(insUser.run(un, teacherHash, 'teacher').lastInsertRowid);
      if (un === 't.sharma') markerUserId = uid;
      tid.push(Number(insTeacher.run(uid, fn, ln, em, ph, sub).lastInsertRowid));
    }

    const classes = [['8', 'A', tid[0]], ['9', 'A', tid[1]], ['10', 'B', null]];
    const cid = classes.map(([n, s, t]) => Number(insClass.run(n, s, '2025-26', t).lastInsertRowid));

    const sid = [];
    for (let i = 0; i < STUDENTS.length; i++) {
      const adm = `S${String(i + 1).padStart(3, '0')}`;
      const uid = Number(insUser.run(adm.toLowerCase(), studentHash, 'student').lastInsertRowid);
      const sId = Number(insStudent.run(
        uid, adm, STUDENTS[i][0], STUDENTS[i][1],
        `201${i % 3}-0${(i % 9) + 1}-1${i % 9}`,
        i % 2 ? 'Female' : 'Male',
        `${STUDENTS[i][0].toLowerCase()}@mail.test`,
        `Parent of ${STUDENTS[i][0]}`,
        `98765${String(10000 + i).slice(-5)}`
      ).lastInsertRowid);
      sid.push(sId);
      insEnr.run(sId, cid[i < 6 ? 0 : i < 10 ? 1 : 2]);
    }

    const days = pastWeekdays(8);
    days.forEach((d, di) => {
      for (let si = 0; si < 10; si++) {
        const k = (si * 3 + di * 5) % 11;
        const status = k === 0 ? 'absent' : k === 5 ? 'late' : 'present';
        insAtt.run(sid[si], cid[si < 6 ? 0 : 1], d, status, markerUserId);
      }
    });
    sqliteDb.exec('COMMIT');
  } catch (e) {
    try { sqliteDb.exec('ROLLBACK'); } catch {}
    throw e;
  }
}

module.exports = { seedSampleData, seedSqliteSync };
