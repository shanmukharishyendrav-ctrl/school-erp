// Run with:  npm test      (needs the MySQL database from "npm run setup")
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const app = require('../src/app');
const pool = require('../src/db');
const { today } = require('../src/util');

let server, base;
const tokens = {};

async function call(method, path, { token, body } = {}) {
  const res = await fetch(base + path, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  let json = null;
  try { json = await res.json(); } catch { /* empty body */ }
  return { status: res.status, body: json };
}
const login = async (u, p) => call('POST', '/api/auth/login', { body: { username: u, password: p } });

before(async () => {
  server = app.listen(0);
  base = `http://127.0.0.1:${server.address().port}`;
  tokens.admin = (await login('admin', 'Admin@123')).body.token;
  tokens.sharma = (await login('t.sharma', 'Teacher@123')).body.token;
  tokens.rao = (await login('t.rao', 'Teacher@123')).body.token;
  tokens.s001 = (await login('s001', 'Student@123')).body.token;
});
after(async () => { server.close(); await pool.end(); });

// ---------- Authentication ----------
test('login succeeds and never returns the password hash', async () => {
  const r = await login('admin', 'Admin@123');
  assert.equal(r.status, 200);
  assert.ok(r.body.token);
  assert.equal(r.body.user.role, 'admin');
  assert.ok(!JSON.stringify(r.body).includes('password'));
});

test('wrong password and unknown user get the same safe 401', async () => {
  const a = await login('admin', 'wrong-password');
  const b = await login('nobody', 'whatever1');
  assert.equal(a.status, 401);
  assert.equal(b.status, 401);
  assert.equal(a.body.error, b.body.error);
});

test('protected routes reject missing or garbage tokens', async () => {
  assert.equal((await call('GET', '/api/students')).status, 401);
  assert.equal((await call('GET', '/api/students', { token: 'abc.def.ghi' })).status, 401);
});

test('passwords are stored hashed (bcrypt), not in plain text', async () => {
  const [rows] = await pool.query("SELECT password_hash FROM users WHERE username='admin'");
  assert.match(rows[0].password_hash, /^\$2[aby]\$/);
  assert.notEqual(rows[0].password_hash, 'Admin@123');
});

// ---------- Authorization ----------
test('teacher cannot create students or teachers (403)', async () => {
  const body = { admission_no: 'X1', first_name: 'Test', last_name: 'User' };
  assert.equal((await call('POST', '/api/students', { token: tokens.sharma, body })).status, 403);
  assert.equal((await call('GET', '/api/teachers', { token: tokens.sharma })).status, 403);
});

test('teacher only sees students of own classes', async () => {
  const r = await call('GET', '/api/students', { token: tokens.sharma });
  assert.equal(r.status, 200);
  assert.ok(r.body.length > 0);
  assert.ok(r.body.every((s) => s.classes && s.classes.includes('8-A')));
  const all = await call('GET', '/api/students', { token: tokens.admin });
  assert.ok(all.body.length > r.body.length);
});

test('student can read own profile but not another student or the list', async () => {
  const me = await call('GET', '/api/students/me', { token: tokens.s001 });
  assert.equal(me.status, 200);
  assert.equal(me.body.admission_no, 'S001');
  const all = await call('GET', '/api/students', { token: tokens.admin });
  const other = all.body.find((s) => s.admission_no === 'S002');
  assert.equal((await call('GET', `/api/students/${other.id}`, { token: tokens.s001 })).status, 403);
  assert.equal((await call('GET', '/api/students', { token: tokens.s001 })).status, 403);
});

// ---------- Admin CRUD: create, validate, duplicate, deactivate, delete ----------
test('admin student lifecycle: create, validate, duplicate, deactivate, delete', async () => {
  const adm = 'T' + Date.now().toString().slice(-8);
  const body = { admission_no: adm, first_name: 'Test', last_name: 'Student', parent_phone: '9876543210', password: 'Pass@1234' };

  const bad = await call('POST', '/api/students', { token: tokens.admin, body: { admission_no: '', first_name: '1', last_name: '' } });
  assert.equal(bad.status, 400);

  const created = await call('POST', '/api/students', { token: tokens.admin, body });
  assert.equal(created.status, 201);
  const id = created.body.id;
  assert.equal(created.body.password_hash, undefined);

  assert.equal((await call('POST', '/api/students', { token: tokens.admin, body })).status, 409);

  const edited = await call('PUT', `/api/students/${id}`, { token: tokens.admin, body: { ...body, first_name: 'Changed' } });
  assert.equal(edited.body.first_name, 'Changed');

  // deactivated students can no longer log in
  assert.equal((await login(adm, 'Pass@1234')).status, 200);
  assert.equal((await call('PATCH', `/api/students/${id}/active`, { token: tokens.admin, body: { is_active: false } })).body.is_active, 0);
  assert.equal((await login(adm, 'Pass@1234')).status, 401);

  assert.equal((await call('DELETE', `/api/students/${id}`, { token: tokens.admin })).status, 200);
  assert.equal((await call('GET', `/api/students/${id}`, { token: tokens.admin })).status, 404);
});

test('missing or invalid ids return 404 / 400, not 500', async () => {
  assert.equal((await call('GET', '/api/students/999999', { token: tokens.admin })).status, 404);
  assert.equal((await call('GET', '/api/students/abc', { token: tokens.admin })).status, 400);
  assert.equal((await call('GET', '/api/classes/999999', { token: tokens.admin })).status, 404);
});

// ---------- Core workflow: attendance ----------
test('teacher marks and corrects attendance; summary reflects it', async () => {
  const classes = (await call('GET', '/api/classes', { token: tokens.sharma })).body;
  assert.equal(classes.length, 1);
  const cls = classes[0];
  const date = today();

  const roll = await call('GET', `/api/attendance?class_id=${cls.id}&date=${date}`, { token: tokens.sharma });
  assert.equal(roll.status, 200);
  assert.ok(roll.body.records.length > 0);

  const mark = (status) => roll.body.records.map((r) => ({ student_id: r.student_id, status }));
  assert.equal((await call('PUT', '/api/attendance', { token: tokens.sharma, body: { class_id: cls.id, date, records: mark('present') } })).status, 200);

  const first = roll.body.records[0].student_id;
  const fix = await call('PUT', '/api/attendance', {
    token: tokens.sharma, body: { class_id: cls.id, date, records: [{ student_id: first, status: 'absent' }] } });
  assert.equal(fix.status, 200);

  const after = await call('GET', `/api/attendance?class_id=${cls.id}&date=${date}`, { token: tokens.sharma });
  assert.equal(after.body.records.find((r) => r.student_id === first).status, 'absent');
  assert.equal(after.body.records.find((r) => r.student_id !== first).status, 'present');

  const rep = await call('GET', `/api/classes/${cls.id}/report`, { token: tokens.sharma });
  assert.equal(rep.status, 200);
  assert.ok(rep.body.students.every((s) => s.total > 0 && s.percentage >= 0 && s.percentage <= 100));

  const dash = await call('GET', '/api/dashboard', { token: tokens.admin });
  assert.ok(dash.body.today.absent >= 1);
});

test('teacher cannot read or mark attendance for another teacher\'s class', async () => {
  const raoClass = (await call('GET', '/api/classes', { token: tokens.rao })).body[0];
  const date = today();
  assert.equal((await call('GET', `/api/attendance?class_id=${raoClass.id}&date=${date}`, { token: tokens.sharma })).status, 403);
  const r = await call('PUT', '/api/attendance', {
    token: tokens.sharma, body: { class_id: raoClass.id, date, records: [{ student_id: 1, status: 'present' }] } });
  assert.equal(r.status, 403);
});

test('attendance validation: future date, bad status, non-enrolled student', async () => {
  const cls = (await call('GET', '/api/classes', { token: tokens.sharma })).body[0];
  const roll = (await call('GET', `/api/attendance?class_id=${cls.id}&date=${today()}`, { token: tokens.sharma })).body.records;
  const sid = roll[0].student_id;
  const put = (b) => call('PUT', '/api/attendance', { token: tokens.sharma, body: { class_id: cls.id, ...b } });

  assert.equal((await put({ date: '2999-01-01', records: [{ student_id: sid, status: 'present' }] })).status, 400);
  assert.equal((await put({ date: today(), records: [{ student_id: sid, status: 'maybe' }] })).status, 400);
  assert.equal((await put({ date: today(), records: [{ student_id: 999999, status: 'present' }] })).status, 400);
  assert.equal((await put({ date: 'not-a-date', records: [] })).status, 400);
});

test('student sees only own attendance with a percentage', async () => {
  const r = await call('GET', '/api/attendance/me', { token: tokens.s001 });
  assert.equal(r.status, 200);
  assert.ok(r.body.summary.total > 0);
  assert.ok(r.body.records.length > 0);
  assert.equal((await call('GET', '/api/attendance/me', { token: tokens.sharma })).status, 403);
});

test('admin can create student and teacher portals with class assignment and login works', async () => {
  const classes = (await call('GET', '/api/classes', { token: tokens.admin })).body;
  const unassigned = classes.find((c) => !c.teacher_id) || classes[0];
  const suffix = Date.now().toString().slice(-6);

  const st = await call('POST', '/api/students', {
    token: tokens.admin,
    body: {
      admission_no: 'P' + suffix,
      username: 'stu.' + suffix,
      first_name: 'Portal',
      last_name: 'Student',
      password: 'StuPass@1',
      class_id: unassigned.id,
    },
  });
  assert.equal(st.status, 201);
  assert.equal(st.body.username, 'stu.' + suffix);
  assert.ok(st.body.classes && st.body.classes.includes(`${unassigned.name}-${unassigned.section}`));

  const stLogin = await login('stu.' + suffix, 'StuPass@1');
  assert.equal(stLogin.status, 200);
  assert.equal(stLogin.body.user.role, 'student');

  const tc = await call('POST', '/api/teachers', {
    token: tokens.admin,
    body: {
      username: 'tch.' + suffix,
      first_name: 'Portal',
      last_name: 'Teacher',
      email: `tch.${suffix}@school.test`,
      subject: 'Physics',
      password: 'TchPass@1',
      class_id: unassigned.id,
    },
  });
  assert.equal(tc.status, 201);
  assert.equal(tc.body.class_count, 1);

  const tcLogin = await login('tch.' + suffix, 'TchPass@1');
  assert.equal(tcLogin.status, 200);
  assert.equal(tcLogin.body.user.role, 'teacher');

  // clean up created portal test accounts
  assert.equal((await call('DELETE', `/api/students/${st.body.id}`, { token: tokens.admin })).status, 200);
  assert.equal((await call('DELETE', `/api/teachers/${tc.body.id}`, { token: tokens.admin })).status, 200);
});

test('forgot password resets password only with matching verification and allows login with new password', async () => {
  const adm = 'R' + Date.now().toString().slice(-7);
  const st = await call('POST', '/api/students', {
    token: tokens.admin,
    body: { admission_no: adm, first_name: 'Reset', last_name: 'User', email: `${adm.toLowerCase()}@school.test`, password: 'OldPass@1' },
  });
  assert.equal(st.status, 201);

  const badReset = await call('POST', '/api/auth/reset-password', {
    body: { username: adm.toLowerCase(), verification: 'wrong@school.test', new_password: 'NewPass@1' },
  });
  assert.equal(badReset.status, 400);

  const okReset = await call('POST', '/api/auth/reset-password', {
    body: { username: adm.toLowerCase(), verification: `${adm.toLowerCase()}@school.test`, new_password: 'NewPass@1' },
  });
  assert.equal(okReset.status, 200);

  assert.equal((await login(adm.toLowerCase(), 'OldPass@1')).status, 401);
  assert.equal((await login(adm.toLowerCase(), 'NewPass@1')).status, 200);

  assert.equal((await call('DELETE', `/api/students/${st.body.id}`, { token: tokens.admin })).status, 200);
});
