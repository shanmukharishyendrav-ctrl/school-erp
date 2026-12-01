/* School ERP - frontend (plain JavaScript, no build step) */
const $ = (s, r = document) => r.querySelector(s);
const app = $('#app');

// Clear any legacy persisted auto-login tokens so fresh sessions always require password entry
localStorage.removeItem('token');
localStorage.removeItem('user');

function readStoredUser() {
  try { return JSON.parse(sessionStorage.getItem('user') || 'null'); }
  catch { sessionStorage.removeItem('user'); return null; }
}

let token = sessionStorage.getItem('token');
let me = readStoredUser();
let currentView = null;

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const todayStr = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const initials = (a, b) => ((a?.[0] || '') + (b?.[0] || '')).toUpperCase() || '?';

const ROLE_IMG = {
  admin: 'images/avatar-admin.jpg',
  teacher: 'images/avatar-teacher.jpg',
  student: 'images/avatar-student.jpg',
};
const ROLE_TIP = {
  admin: 'Full school control',
  teacher: 'Assigned classes & attendance',
  student: 'Profile & attendance summary',
};

const ICONS = {
  dashboard: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="7" height="9" rx="1.5"/><rect x="14" y="3" width="7" height="5" rx="1.5"/><rect x="14" y="12" width="7" height="9" rx="1.5"/><rect x="3" y="16" width="7" height="5" rx="1.5"/></svg>',
  students: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>',
  teachers: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z"/><path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z"/></svg>',
  classes: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M4 19.5v-15A2.5 2.5 0 0 1 6.5 2H20v20H6.5a2.5 2.5 0 0 1 0-5H20"/></svg>',
  attendance: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M9 11l3 3L22 4"/><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"/></svg>',
  audit: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/></svg>',
  portals: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M16 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="8.5" cy="7" r="4"/><line x1="20" y1="8" x2="20" y2="14"/><line x1="23" y1="11" x2="17" y2="11"/></svg>',
  profile: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>',
  myattendance: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>',
};

function toast(msg, isErr) {
  const t = $('#toast');
  t.textContent = msg;
  t.className = 'show' + (isErr ? ' err' : '');
  clearTimeout(toast.t);
  toast.t = setTimeout(() => (t.className = ''), 3000);
}

async function api(path, opts = {}) {
  let res;
  try {
    res = await fetch('/api' + path, {
      method: opts.method || 'GET',
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) },
      body: opts.body ? JSON.stringify(opts.body) : undefined,
    });
  } catch {
    throw new Error('Cannot reach the server. Start it with "npm start" and open http://localhost:3000.');
  }
  const ct = res.headers.get('content-type') || '';
  let data = null;
  if (ct.includes('application/json')) {
    try { data = await res.json(); } catch { /* empty */ }
  } else if (!res.ok) {
    throw new Error('Backend API not reachable here. Please open http://localhost:3000.');
  }
  if (res.status === 401 && path !== '/auth/login') {
    logout();
    throw new Error('Session expired, please log in again');
  }
  if (!res.ok) throw new Error((data && data.error) || 'Request failed');
  return data;
}

function logout() {
  token = null;
  me = null;
  sessionStorage.removeItem('token');
  sessionStorage.removeItem('user');
  renderLogin();
}

/* ---------- login ---------- */
function renderLogin() {
  app.innerHTML = `<div class="login-wrap"><div class="login-shell">
    <section class="login-showcase">
      <div class="login-showcase-top">
        <img src="images/school-logo.jpg" alt="School ERP emblem">
        <div>
          <div class="brand-title">School ERP</div>
          <div class="brand-sub">Academic &amp; Attendance Management</div>
        </div>
      </div>
      <div class="campus-frame">
        <img src="images/campus-hero.jpg" alt="Modern school campus illustration">
      </div>
      <div class="showcase-copy">
        <h2>Clear daily operations for every role</h2>
        <p>Manage students, teachers, classes, enrollments, and attendance from one fast, unified workspace.</p>
        <div class="feature-pills">
          <span>Admin Directory</span>
          <span>Teacher Roll Call</span>
          <span>Student Portal</span>
        </div>
      </div>
    </section>

    <section class="login-panel">
      <form id="lf" novalidate>
        <h1>Sign in</h1>
        <p class="sub">Enter your username and password to access your portal.</p>

        <label>Username
          <input name="username" id="un" placeholder="Enter your username" autocomplete="username" required autofocus>
        </label>
        <label>Password
          <div class="pwd-wrap">
            <input name="password" id="pw" type="password" placeholder="Enter your password" autocomplete="current-password" required>
            <button type="button" class="pwd-toggle" id="togglePw">Show</button>
          </div>
        </label>
        <div class="login-links">
          <button type="button" class="link-btn" id="forgotBtn">Forgot password?</button>
        </div>
        <div class="error" id="err" role="alert"></div>
        <button class="primary" style="width:100%;padding:11px" id="go">Sign in to Portal</button>
      </form>
    </section>
  </div></div>`;

  $('#togglePw').onclick = () => {
    const pw = $('#pw');
    const hidden = pw.type === 'password';
    pw.type = hidden ? 'text' : 'password';
    $('#togglePw').textContent = hidden ? 'Hide' : 'Show';
  };

  $('#forgotBtn').onclick = () => openResetModal($('#un').value.trim());

  async function doLogin(username, password) {
    const clean = username.trim();
    if (!clean || !password) {
      $('#err').textContent = 'Enter both username and password.';
      return;
    }
    $('#go').disabled = true;
    $('#go').textContent = 'Signing in…';
    $('#err').textContent = '';
    try {
      const r = await api('/auth/login', { method: 'POST', body: { username: clean, password } });
      token = r.token;
      me = r.user;
      sessionStorage.setItem('token', token);
      sessionStorage.setItem('user', JSON.stringify(me));
      renderShell();
    } catch (er) {
      $('#err').textContent = er.message;
      $('#go').disabled = false;
      $('#go').textContent = 'Sign in to Portal';
    }
  }

  $('#lf').onsubmit = (e) => {
    e.preventDefault();
    doLogin($('#un').value, $('#pw').value);
  };
}

function openResetModal(prefillUsername = '') {
  const m = openModal(`
    <form id="rf" novalidate>
      <h3>Reset Password</h3>
      <p class="page-sub" style="margin-bottom:14px">Students &amp; teachers: verify with your registered email or phone. Admins: enter the recovery code from <code>.env</code>.</p>
      <label>Username *
        <input name="username" id="ru" value="${esc(prefillUsername)}" required placeholder="e.g. s001, t.sharma, or admin" autocomplete="username">
      </label>
      <label>Registered Email, Phone, or Admin Recovery Code *
        <input name="verification" id="rv" required placeholder="e.g. aarav@mail.test or phone number">
      </label>
      <label>New Password *
        <input name="new_password" id="rp1" type="password" required minlength="6" maxlength="72" placeholder="Min 6 characters" autocomplete="new-password">
      </label>
      <label>Confirm New Password *
        <input name="confirm_password" id="rp2" type="password" required minlength="6" maxlength="72" placeholder="Re-enter new password" autocomplete="new-password">
      </label>
      <div class="error" id="rerr" role="alert"></div>
      <div class="actions">
        <button type="button" class="cancel">Cancel</button>
        <button class="primary" id="rbtn">Reset Password</button>
      </div>
    </form>`);

  $('.cancel', m).onclick = () => m.remove();
  $('#rf', m).onsubmit = async (e) => {
    e.preventDefault();
    const u = $('#ru', m).value.trim();
    const v = $('#rv', m).value.trim();
    const p1 = $('#rp1', m).value;
    const p2 = $('#rp2', m).value;
    if (!u || !v || !p1) { $('#rerr', m).textContent = 'All fields are required.'; return; }
    if (p1.length < 6) { $('#rerr', m).textContent = 'Password must be at least 6 characters.'; return; }
    if (p1 !== p2) { $('#rerr', m).textContent = 'Passwords do not match.'; return; }
    $('#rerr', m).textContent = '';
    $('#rbtn', m).disabled = true;
    try {
      await api('/auth/reset-password', { method: 'POST', body: { username: u, verification: v, new_password: p1 } });
      m.remove();
      if ($('#un')) $('#un').value = u;
      if ($('#pw')) { $('#pw').value = ''; $('#pw').focus(); }
      toast('Password reset! Enter your new password to sign in.');
    } catch (er) {
      $('#rerr', m).textContent = er.message;
      $('#rbtn', m).disabled = false;
    }
  };
}

/* ---------- shell + navigation ---------- */
const NAV = {
  admin: [['dashboard', 'Dashboard'], ['portals', 'Create Portals'], ['students', 'Students'], ['teachers', 'Teachers'], ['classes', 'Classes'], ['attendance', 'Attendance'], ['audit', 'Audit log']],
  teacher: [['dashboard', 'Dashboard'], ['classes', 'My classes'], ['students', 'My students'], ['attendance', 'Attendance']],
  student: [['dashboard', 'Dashboard'], ['profile', 'My profile'], ['myattendance', 'My attendance']],
};
const VIEWS = { dashboard: viewDashboard, portals: viewPortals, students: viewStudents, teachers: viewTeachers, classes: viewClasses, attendance: viewAttendance, audit: viewAudit, profile: viewProfile, myattendance: viewMyAttendance };

function renderShell() {
  const avatar = ROLE_IMG[me.role] || ROLE_IMG.student;
  const display = me.displayName || me.username;
  app.innerHTML = `<header>
      <button id="menu" aria-label="Menu">☰</button>
      <div class="brand-wrap">
        <img class="brand-logo" src="images/school-logo.jpg" alt="School ERP logo">
        <span class="brand">School ERP</span>
        <span class="year-pill">2025–26</span>
      </div>
      <span class="grow"></span>
      <div class="user-chip">
        <img src="${avatar}" alt="${esc(me.role)} avatar">
        <div class="user-meta">
          <span class="uname">${esc(display)}</span>
          <span class="urole">${esc(me.role)} · ${esc(me.username)}</span>
        </div>
      </div>
      <button id="lo">Logout</button>
    </header>
    <div class="layout">
      <nav id="nav">
        <div class="nav-links">
          ${NAV[me.role].map(([k, l]) => `<button data-v="${k}">${ICONS[k] || ''}<span>${l}</span></button>`).join('')}
        </div>
        <div class="nav-tip">
          <img src="${avatar}" alt="${esc(me.role)}">
          <div>
            <strong>${esc(me.role)} workspace</strong>
            <span>${ROLE_TIP[me.role] || ''}</span>
          </div>
        </div>
      </nav>
      <main id="main"></main>
    </div>`;
  $('#lo').onclick = logout;
  $('#menu').onclick = () => $('#nav').classList.toggle('open');
  $('#nav').onclick = (e) => { const b = e.target.closest('button[data-v]'); if (b) go(b.dataset.v); };
  go('dashboard');
}

function go(view) {
  currentView = view;
  $('#nav').classList.remove('open');
  document.querySelectorAll('#nav button').forEach((b) => b.classList.toggle('active', b.dataset.v === view));
  $('#main').innerHTML = '<div class="card"><p class="muted" style="margin:0">Loading…</p></div>';
  VIEWS[view]().catch((e) => { $('#main').innerHTML = `<div class="card"><p class="error">${esc(e.message)}</p></div>`; });
}

/* ---------- helpers: tables, modals, forms ---------- */
const badge = (on) => `<span class="badge ${on ? '' : 'off'}">${on ? 'Active' : 'Inactive'}</span>`;
const bar = (p) => p == null ? '<span class="muted">–</span>' : `<div style="display:flex;gap:8px;align-items:center;min-width:130px"><div class="bar-track" style="flex:1"><div class="bar-fill" style="width:${p}%"></div></div><strong>${p}%</strong></div>`;

function table(cols, rows) {
  return `<div class="tablewrap"><table><thead><tr>${cols.map((c) => `<th>${c.h}</th>`).join('')}</tr></thead><tbody>${
    rows.map((r) => `<tr>${cols.map((c) => `<td class="${c.cls || ''}">${c.f(r)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
}

function openModal(html, wide) {
  const m = document.createElement('div');
  m.className = 'modal';
  m.innerHTML = `<div class="card ${wide ? 'wide' : ''}">${html}</div>`;
  m.addEventListener('mousedown', (e) => { if (e.target === m) m.remove(); });
  document.body.append(m);
  return m;
}

function field(f, v) {
  const val = v[f.name] ?? '';
  const attrs = `name="${f.name}" ${f.required ? 'required' : ''} ${f.pattern ? `pattern="${f.pattern}"` : ''} ${f.title ? `title="${esc(f.title)}"` : ''} ${f.max ? `max="${f.max}"` : ''} ${f.maxlength ? `maxlength="${f.maxlength}"` : ''} ${f.minlength ? `minlength="${f.minlength}"` : ''} ${f.readonly ? 'readonly' : ''} ${f.placeholder ? `placeholder="${esc(f.placeholder)}"` : ''}`;
  if (f.type === 'select')
    return `<label>${f.label}<select ${attrs}>${f.options.map(([k, t]) => `<option value="${esc(k)}" ${String(val) === String(k) ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select></label>`;
  return `<label>${f.label}<input type="${f.type || 'text'}" value="${esc(val)}" ${attrs}></label>`;
}

function formModal(title, fields, values, submit) {
  const m = openModal(`<form novalidate><h3>${esc(title)}</h3><div class="row">${fields.map((f) => field(f, values)).join('')}</div>
    <div class="error" id="ferr"></div><div class="actions"><button type="button" class="cancel">Cancel</button><button class="primary">Save</button></div></form>`);
  const form = $('form', m);
  $('.cancel', m).onclick = () => m.remove();
  form.onsubmit = async (e) => {
    e.preventDefault();
    if (!form.checkValidity()) { form.reportValidity(); return; }
    const data = Object.fromEntries(new FormData(form));
    $('.primary', m).disabled = true;
    try { await submit(data); m.remove(); }
    catch (er) { $('#ferr', m).textContent = er.message; $('.primary', m).disabled = false; }
  };
}

async function fill(el, loader, empty, render) {
  el.innerHTML = '<div class="card"><p class="muted" style="margin:0">Loading…</p></div>';
  try {
    const data = await loader();
    el.innerHTML = (Array.isArray(data) && !data.length) ? `<div class="card empty">${empty}</div>` : render(data);
    return data;
  } catch (e) { el.innerHTML = `<div class="card"><p class="error">${esc(e.message)}</p></div>`; }
}

const NAME_PAT = "[\\p{L}][\\p{L} .'\\-]*";
const PHONE_PAT = "\\+?[0-9 \\-]{7,15}";

/* ---------- dashboard ---------- */
async function viewDashboard() {
  const d = await api('/dashboard');
  const avatar = ROLE_IMG[me.role] || ROLE_IMG.student;
  const display = me.displayName || me.username;
  const stat = (n, l, cls = '') => `<div class="card stat ${cls}"><div class="n">${n ?? '–'}</div><div class="l">${l}</div></div>`;

  if (d.role === 'student') {
    const dayLbl = (n, w) => `${Number(n) === 1 ? 'Day' : 'Days'} ${w}`;
    $('#main').innerHTML = `
      <div class="hero-banner">
        <div class="hero-left">
          <div class="hero-identity">
            <img class="hero-avatar" src="${avatar}" alt="Student avatar">
            <div>
              <h2>Welcome, ${esc(display)}</h2>
              <p>Student Portal · Track your daily attendance and class details</p>
            </div>
          </div>
          <div class="hero-actions">
            <button class="hero-primary" id="goAtt">View Attendance History</button>
            <button id="goProf">My Profile</button>
          </div>
        </div>
        <div class="hero-art"><img src="images/campus-hero.jpg" alt="Campus illustration"></div>
      </div>
      <div class="cards">
        ${stat(d.percentage == null ? '–' : d.percentage + '%', 'Attendance Rate')}
        ${stat(d.present, dayLbl(d.present, 'Present'), 'ok')}
        ${stat(d.late, dayLbl(d.late, 'Late'), 'warn')}
        ${stat(d.absent, dayLbl(d.absent, 'Absent'), 'danger')}
      </div>`;
    $('#goAtt').onclick = () => go('myattendance');
    $('#goProf').onclick = () => go('profile');
    return;
  }

  const t = d.totals;
  const isAdmin = me.role === 'admin';
  const cards = isAdmin
    ? stat(t.students, 'Active students') + stat(t.teachers, 'Active teachers') + stat(t.classes, 'Active classes')
    : stat(t.classes, 'Assigned classes') + stat(t.students, 'Enrolled students');

  $('#main').innerHTML = `
    <div class="hero-banner">
      <div class="hero-left">
        <div class="hero-identity">
          <img class="hero-avatar" src="${avatar}" alt="${esc(me.role)} avatar">
          <div>
            <h2>Welcome back, ${esc(display)}</h2>
            <p>${isAdmin ? 'School Administrator' : 'Faculty Portal'} · ${esc(d.date)}</p>
          </div>
        </div>
        <div class="hero-actions">
          ${isAdmin ? '<button class="hero-primary" id="qPortal">+ Create Student / Teacher Portal</button><button id="qAtt">Mark Attendance</button><button id="qCls">Manage Classes</button>' : '<button class="hero-primary" id="qAtt">Mark Attendance</button><button id="qCls">My Classes</button>'}
        </div>
      </div>
      <div class="hero-art"><img src="images/campus-hero.jpg" alt="Campus illustration"></div>
    </div>

    <div class="cards">${cards}${stat(d.overall_percentage == null ? '–' : d.overall_percentage + '%', 'Overall Attendance', 'ok')}</div>
    <h3>Today's Attendance (${esc(d.date)})</h3>
    <div class="cards">
      ${stat(d.today.present, 'Present today', 'ok')}
      ${stat(d.today.late, 'Late today', 'warn')}
      ${stat(d.today.absent, 'Absent today', 'danger')}
    </div>
    <h3>Classes Overview</h3>
    ${d.classes.length ? table([
      { h: 'Class', f: (c) => `<strong>${esc(c.label)}</strong>` },
      { h: 'Academic Year', f: (c) => esc(c.academic_year) },
      { h: 'Students', f: (c) => c.students },
      { h: 'Today Status', f: (c) => c.marked_today ? '<span class="badge">Marked</span>' : '<span class="badge late">Pending</span>' },
      { h: 'Attendance', f: (c) => bar(c.percentage) },
    ], d.classes) : '<div class="card empty">No classes yet.</div>'}`;

  $('#qAtt').onclick = () => go('attendance');
  $('#qCls').onclick = () => go('classes');
  if ($('#qPortal')) $('#qPortal').onclick = () => go('portals');
}

function showPortalCredentials(roleLabel, avatar, name, username, password, extraClass) {
  const m = openModal(`
    <div class="portal-head" style="margin-bottom:12px">
      <img src="${avatar}" alt="${esc(roleLabel)}">
      <div>
        <h3>${esc(roleLabel)} Portal Created</h3>
        <p>${esc(name)} can now sign in with these credentials.</p>
      </div>
    </div>
    <div class="cred-box">
      <div class="cred-row"><span>Account Type</span><strong>${esc(roleLabel)} Portal</strong></div>
      <div class="cred-row"><span>Username</span><code>${esc(username)}</code></div>
      <div class="cred-row"><span>Password</span><code>${esc(password)}</code></div>
      ${extraClass ? `<div class="cred-row"><span>Assigned Class</span><strong>${esc(extraClass)}</strong></div>` : ''}
    </div>
    <div class="actions">
      <button type="button" id="copyCreds">Copy Login Details</button>
      <button type="button" class="primary" id="closeCreds">Done</button>
    </div>`);
  $('#copyCreds', m).onclick = async () => {
    const text = `${roleLabel} Portal\nURL: ${location.origin}\nUsername: ${username}\nPassword: ${password}`;
    try { await navigator.clipboard.writeText(text); toast('Login details copied'); }
    catch { toast('Copy failed — please note the credentials above', true); }
  };
  $('#closeCreds', m).onclick = () => m.remove();
}

/* ---------- admin: create student & teacher portals ---------- */
async function viewPortals() {
  const classes = await api('/classes');
  const clsOpts = [['', 'None (assign later)'], ...classes.map((c) => [c.id, `${c.name}-${c.section} (${c.academic_year})`])];
  const clsLabel = (id) => {
    const found = classes.find((c) => String(c.id) === String(id));
    return found ? `${found.name}-${found.section} (${found.academic_year})` : '';
  };

  $('#main').innerHTML = `
    <div class="bar">
      <div>
        <h2>Create Student &amp; Teacher Portals</h2>
        <p class="page-sub">Provision new Student or Teacher portal accounts with login credentials and optional class assignment.</p>
      </div>
    </div>
    <div class="portal-grid">
      <section class="card portal-card">
        <div class="portal-head">
          <img src="images/avatar-student.jpg" alt="Student portal avatar">
          <div>
            <h3>Create Student Portal</h3>
            <p>Creates student profile + login account</p>
          </div>
        </div>
        <form class="portal-form" id="spForm" novalidate>
          <div class="row">
            <label>Admission no *<input name="admission_no" required pattern="[A-Za-z0-9\\-]{1,30}" placeholder="e.g. S013" title="Letters, digits and dash only"></label>
            <label>Portal username (optional)<input name="username" pattern="[A-Za-z0-9._\\-]{3,30}" placeholder="Defaults to admission no"></label>
            <label>First name *<input name="first_name" required pattern="${NAME_PAT}" maxlength="60" placeholder="First name"></label>
            <label>Last name *<input name="last_name" required pattern="${NAME_PAT}" maxlength="60" placeholder="Last name"></label>
            <label>Portal password *<input name="password" type="password" required minlength="6" maxlength="72" placeholder="Min 6 characters"></label>
            <label>Enroll in class<select name="class_id">${clsOpts.map(([k, t]) => `<option value="${esc(k)}">${esc(t)}</option>`).join('')}</select></label>
            <label>Email<input name="email" type="email" placeholder="student@school.test"></label>
            <label>Gender<select name="gender"><option value="">—</option><option value="Male">Male</option><option value="Female">Female</option><option value="Other">Other</option></select></label>
            <label>Parent / guardian<input name="parent_name" maxlength="120" placeholder="Parent full name"></label>
            <label>Parent phone<input name="parent_phone" pattern="${PHONE_PAT}" title="7-15 digits" placeholder="9876543210"></label>
          </div>
          <div class="error" id="spErr"></div>
          <button class="primary" style="width:100%" id="spBtn">Create Student Portal</button>
        </form>
      </section>

      <section class="card portal-card">
        <div class="portal-head">
          <img src="images/avatar-teacher.jpg" alt="Teacher portal avatar">
          <div>
            <h3>Create Teacher Portal</h3>
            <p>Creates faculty profile + login account</p>
          </div>
        </div>
        <form class="portal-form" id="tpForm" novalidate>
          <div class="row">
            <label>Portal username *<input name="username" required pattern="[A-Za-z0-9._\\-]{3,30}" placeholder="e.g. t.verma" title="3-30 letters, digits, . _ -"></label>
            <label>Portal password *<input name="password" type="password" required minlength="6" maxlength="72" placeholder="Min 6 characters"></label>
            <label>First name *<input name="first_name" required pattern="${NAME_PAT}" maxlength="60" placeholder="First name"></label>
            <label>Last name *<input name="last_name" required pattern="${NAME_PAT}" maxlength="60" placeholder="Last name"></label>
            <label>Email *<input name="email" type="email" required placeholder="teacher@school.test"></label>
            <label>Phone<input name="phone" pattern="${PHONE_PAT}" title="7-15 digits" placeholder="9876500004"></label>
            <label>Subject<input name="subject" maxlength="60" placeholder="e.g. Physics"></label>
            <label>Assign class<select name="class_id">${clsOpts.map(([k, t]) => `<option value="${esc(k)}">${esc(t)}</option>`).join('')}</select></label>
          </div>
          <div class="error" id="tpErr"></div>
          <button class="primary" style="width:100%" id="tpBtn">Create Teacher Portal</button>
        </form>
      </section>
    </div>`;

  $('#spForm').onsubmit = async (e) => {
    e.preventDefault();
    const form = e.target;
    if (!form.checkValidity()) { form.reportValidity(); return; }
    const data = Object.fromEntries(new FormData(form));
    $('#spErr').textContent = '';
    $('#spBtn').disabled = true;
    try {
      const created = await api('/students', { method: 'POST', body: data });
      form.reset();
      toast('Student portal created');
      showPortalCredentials('Student', 'images/avatar-student.jpg', `${created.first_name} ${created.last_name}`, created.username || created.admission_no.toLowerCase(), data.password, clsLabel(data.class_id));
    } catch (er) {
      $('#spErr').textContent = er.message;
    } finally {
      $('#spBtn').disabled = false;
    }
  };

  $('#tpForm').onsubmit = async (e) => {
    e.preventDefault();
    const form = e.target;
    if (!form.checkValidity()) { form.reportValidity(); return; }
    const data = Object.fromEntries(new FormData(form));
    $('#tpErr').textContent = '';
    $('#tpBtn').disabled = true;
    try {
      const created = await api('/teachers', { method: 'POST', body: data });
      form.reset();
      toast('Teacher portal created');
      showPortalCredentials('Teacher', 'images/avatar-teacher.jpg', `${created.first_name} ${created.last_name}`, created.username, data.password, clsLabel(data.class_id));
    } catch (er) {
      $('#tpErr').textContent = er.message;
    } finally {
      $('#tpBtn').disabled = false;
    }
  };
}

/* ---------- students ---------- */
async function viewStudents() {
  const admin = me.role === 'admin';
  const classes = await api('/classes');
  $('#main').innerHTML = `
    <div class="bar">
      <div><h2>${admin ? 'Students Directory' : 'My Students'}</h2><p class="page-sub">${admin ? 'Add, update, activate, or manage student records' : 'Students enrolled in your assigned classes'}</p></div>
      ${admin ? '<button class="primary" id="add">+ Add student</button>' : ''}
    </div>
    <div class="filters">
      <input id="q" placeholder="Search name or admission no…">
      <select id="fc"><option value="">All classes</option>${classes.map((c) => `<option value="${c.id}">${esc(c.name)}-${esc(c.section)} (${esc(c.academic_year)})</option>`).join('')}</select>
      ${admin ? '<select id="fa"><option value="">All status</option><option value="1">Active</option><option value="0">Inactive</option></select>' : ''}
      <span class="count-pill" id="cnt">…</span>
    </div>
    <div id="list"></div>`;
  let rows = [];

  const load = async () => {
    const p = new URLSearchParams();
    if ($('#q').value.trim()) p.set('search', $('#q').value.trim());
    if ($('#fc').value) p.set('class_id', $('#fc').value);
    if (admin && $('#fa').value) p.set('active', $('#fa').value);
    rows = await fill($('#list'), () => api('/students?' + p), 'No students found matching your filters.', (r) => table([
      { h: 'Adm. no', f: (s) => `<span class="badge info">${esc(s.admission_no)}</span>${s.username ? `<span class="person-sub">@${esc(s.username)}</span>` : ''}` },
      { h: 'Student', f: (s) => `<div class="person-cell"><span class="initials">${esc(initials(s.first_name, s.last_name))}</span><div><strong>${esc(s.first_name + ' ' + s.last_name)}</strong>${s.email ? `<span class="person-sub">${esc(s.email)}</span>` : ''}</div></div>` },
      { h: 'Class', f: (s) => esc(s.classes || 'Unassigned') },
      { h: 'Parent / Guardian', f: (s) => esc(s.parent_name || '–') + (s.parent_phone ? `<span class="person-sub">${esc(s.parent_phone)}</span>` : '') },
      { h: 'Status', f: (s) => badge(s.is_active) },
      ...(admin ? [{ h: 'Actions', cls: 'actions', f: (s) => `<div class="btn-row"><button class="small" data-a="edit" data-id="${s.id}">Edit</button>
        <button class="small" data-a="toggle" data-id="${s.id}">${s.is_active ? 'Deactivate' : 'Activate'}</button>
        <button class="small danger" data-a="del" data-id="${s.id}">Delete</button></div>` }] : [])], r)) || [];
    $('#cnt').textContent = `${rows.length} student${rows.length === 1 ? '' : 's'}`;
  };

  let timer;
  $('#q').oninput = () => { clearTimeout(timer); timer = setTimeout(load, 250); };
  $('#fc').onchange = load;
  if (admin) $('#fa').onchange = load;

  const classOpts = [['', 'None (assign later)'], ...classes.map((c) => [c.id, `${c.name}-${c.section} (${c.academic_year})`])];
  const fields = (isNew) => [
    { name: 'admission_no', label: 'Admission no *', required: true, pattern: '[A-Za-z0-9\\-]{1,30}', title: 'Letters, digits and dash only', readonly: !isNew },
    ...(isNew ? [{ name: 'username', label: 'Portal username (optional)', pattern: '[A-Za-z0-9._\\-]{3,30}', placeholder: 'Defaults to admission no' }] : []),
    { name: 'first_name', label: 'First name *', required: true, pattern: NAME_PAT, maxlength: 60 },
    { name: 'last_name', label: 'Last name *', required: true, pattern: NAME_PAT, maxlength: 60 },
    { name: 'dob', label: 'Date of birth', type: 'date', max: todayStr() },
    { name: 'gender', label: 'Gender', type: 'select', options: [['', '—'], ['Male', 'Male'], ['Female', 'Female'], ['Other', 'Other']] },
    { name: 'email', label: 'Email', type: 'email' },
    { name: 'parent_name', label: 'Parent / guardian', maxlength: 120 },
    { name: 'parent_phone', label: 'Parent phone', pattern: PHONE_PAT, title: '7-15 digits' },
    ...(isNew ? [{ name: 'class_id', label: 'Enroll in class', type: 'select', options: classOpts }] : []),
    { name: 'password', label: isNew ? 'Portal password (default Student@123)' : 'New password (optional)', type: 'password', minlength: 6 },
  ];
  if (admin) {
    $('#add').onclick = () => formModal('Create student portal', fields(true), {}, async (d) => {
      const created = await api('/students', { method: 'POST', body: d });
      toast('Student portal created');
      load();
      showPortalCredentials('Student', 'images/avatar-student.jpg', `${created.first_name} ${created.last_name}`, created.username || created.admission_no.toLowerCase(), d.password || 'Student@123', created.classes || '');
    });
    $('#list').onclick = async (e) => {
      const b = e.target.closest('button[data-a]'); if (!b) return;
      const s = rows.find((x) => x.id == b.dataset.id);
      if (b.dataset.a === 'edit') formModal('Edit student', fields(false), s, async (d) => {
        await api('/students/' + s.id, { method: 'PUT', body: d }); toast('Student updated'); load();
      });
      if (b.dataset.a === 'toggle') {
        try { await api(`/students/${s.id}/active`, { method: 'PATCH', body: { is_active: !s.is_active } }); toast(s.is_active ? 'Deactivated' : 'Activated'); load(); }
        catch (er) { toast(er.message, true); }
      }
      if (b.dataset.a === 'del' && confirm(`Permanently delete ${s.first_name} ${s.last_name}? Their attendance records will also be deleted.`)) {
        try { await api('/students/' + s.id, { method: 'DELETE' }); toast('Student deleted'); load(); }
        catch (er) { toast(er.message, true); }
      }
    };
  }
  load();
}

/* ---------- teachers (admin) ---------- */
async function viewTeachers() {
  $('#main').innerHTML = `
    <div class="bar">
      <div><h2>Teachers Directory</h2><p class="page-sub">Manage faculty accounts, subjects, and status</p></div>
      <button class="primary" id="add">+ Add teacher</button>
    </div>
    <div class="filters">
      <input id="q" placeholder="Search name, email or subject…">
      <select id="fa"><option value="">All status</option><option value="1">Active</option><option value="0">Inactive</option></select>
      <span class="count-pill" id="cnt">…</span>
    </div>
    <div id="list"></div>`;
  let rows = [];
  const load = async () => {
    const p = new URLSearchParams();
    if ($('#q').value.trim()) p.set('search', $('#q').value.trim());
    if ($('#fa').value) p.set('active', $('#fa').value);
    rows = await fill($('#list'), () => api('/teachers?' + p), 'No teachers found.', (r) => table([
      { h: 'Teacher', f: (t) => `<div class="person-cell"><span class="initials teacher">${esc(initials(t.first_name, t.last_name))}</span><div><strong>${esc(t.first_name + ' ' + t.last_name)}</strong><span class="person-sub">@${esc(t.username)}</span></div></div>` },
      { h: 'Subject', f: (t) => t.subject ? `<span class="badge info">${esc(t.subject)}</span>` : '–' },
      { h: 'Contact', f: (t) => esc(t.email) + (t.phone ? `<span class="person-sub">${esc(t.phone)}</span>` : '') },
      { h: 'Classes', f: (t) => t.class_count },
      { h: 'Status', f: (t) => badge(t.is_active) },
      { h: 'Actions', cls: 'actions', f: (t) => `<div class="btn-row"><button class="small" data-a="edit" data-id="${t.id}">Edit</button>
        <button class="small" data-a="toggle" data-id="${t.id}">${t.is_active ? 'Deactivate' : 'Activate'}</button>
        <button class="small danger" data-a="del" data-id="${t.id}">Delete</button></div>` }], r)) || [];
    $('#cnt').textContent = `${rows.length} teacher${rows.length === 1 ? '' : 's'}`;
  };
  let timer; $('#q').oninput = () => { clearTimeout(timer); timer = setTimeout(load, 250); }; $('#fa').onchange = load;

  const fields = (isNew) => [
    { name: 'username', label: 'Username *', required: true, pattern: '[A-Za-z0-9._\\-]{3,30}', title: '3-30 letters, digits, . _ -', readonly: !isNew },
    { name: 'first_name', label: 'First name *', required: true, pattern: NAME_PAT, maxlength: 60 },
    { name: 'last_name', label: 'Last name *', required: true, pattern: NAME_PAT, maxlength: 60 },
    { name: 'email', label: 'Email *', type: 'email', required: true },
    { name: 'phone', label: 'Phone', pattern: PHONE_PAT, title: '7-15 digits' },
    { name: 'subject', label: 'Subject', maxlength: 60 },
    { name: 'password', label: isNew ? 'Password (default Teacher@123)' : 'New password (optional)', type: 'password', minlength: 6 },
  ];
  $('#add').onclick = async () => {
    const classes = await api('/classes');
    const classOpts = [['', 'None (assign later)'], ...classes.map((c) => [c.id, `${c.name}-${c.section} (${c.academic_year})`])];
    formModal('Create teacher portal', [...fields(true), { name: 'class_id', label: 'Assign class', type: 'select', options: classOpts }], {}, async (d) => {
      const created = await api('/teachers', { method: 'POST', body: d });
      toast('Teacher portal created');
      load();
      const cls = classes.find((c) => String(c.id) === String(d.class_id));
      showPortalCredentials('Teacher', 'images/avatar-teacher.jpg', `${created.first_name} ${created.last_name}`, created.username, d.password || 'Teacher@123', cls ? `${cls.name}-${cls.section} (${cls.academic_year})` : '');
    });
  };
  $('#list').onclick = async (e) => {
    const b = e.target.closest('button[data-a]'); if (!b) return;
    const t = rows.find((x) => x.id == b.dataset.id);
    if (b.dataset.a === 'edit') formModal('Edit teacher', fields(false), t, async (d) => { await api('/teachers/' + t.id, { method: 'PUT', body: d }); toast('Teacher updated'); load(); });
    if (b.dataset.a === 'toggle') {
      try { await api(`/teachers/${t.id}/active`, { method: 'PATCH', body: { is_active: !t.is_active } }); toast(t.is_active ? 'Deactivated' : 'Activated'); load(); }
      catch (er) { toast(er.message, true); }
    }
    if (b.dataset.a === 'del' && confirm(`Permanently delete ${t.first_name} ${t.last_name}? Their classes will become unassigned.`)) {
      try { await api('/teachers/' + t.id, { method: 'DELETE' }); toast('Teacher deleted'); load(); } catch (er) { toast(er.message, true); }
    }
  };
  load();
}

/* ---------- classes ---------- */
async function viewClasses() {
  const admin = me.role === 'admin';
  $('#main').innerHTML = `
    <div class="bar">
      <div><h2>${admin ? 'Classes & Sections' : 'My Classes'}</h2><p class="page-sub">${admin ? 'Organize grades, assign class teachers, and enroll students' : 'View your assigned classes and attendance reports'}</p></div>
      ${admin ? '<button class="primary" id="add">+ Add class</button>' : ''}
    </div>
    <div id="list"></div>`;
  let rows = [];
  const load = async () => {
    rows = await fill($('#list'), () => api('/classes'), admin ? 'No classes yet. Add one to get started.' : 'No classes are assigned to you yet.', (r) => table([
      { h: 'Class', f: (c) => `<strong>${esc(c.name)}-${esc(c.section)}</strong>` },
      { h: 'Academic Year', f: (c) => esc(c.academic_year) },
      { h: 'Class Teacher', f: (c) => c.teacher_name ? esc(c.teacher_name) : '<span class="badge late">Unassigned</span>' },
      { h: 'Students', f: (c) => `<span class="badge info">${c.student_count} enrolled</span>` },
      { h: 'Actions', cls: 'actions', f: (c) => `<div class="btn-row"><button class="small" data-a="students" data-id="${c.id}">Students</button>
        <button class="small" data-a="report" data-id="${c.id}">Report</button>` + (admin ? `
        <button class="small" data-a="edit" data-id="${c.id}">Edit</button>
        <button class="small danger" data-a="del" data-id="${c.id}">Delete</button>` : '') + '</div>' }], r)) || [];
  };
  const teacherOptions = async () => [['', 'Unassigned'], ...(await api('/teachers?active=1')).map((t) => [t.id, `${t.first_name} ${t.last_name}${t.subject ? ' (' + t.subject + ')' : ''}`])];
  const fields = (opts) => [
    { name: 'name', label: 'Class / grade *', required: true, maxlength: 30, placeholder: 'e.g. 8' },
    { name: 'section', label: 'Section *', required: true, maxlength: 10, placeholder: 'e.g. A' },
    { name: 'academic_year', label: 'Academic year *', required: true, pattern: '\\d{4}-\\d{2}', title: 'Format 2025-26', placeholder: '2025-26' },
    { name: 'teacher_id', label: 'Class teacher', type: 'select', options: opts },
  ];
  if (admin) $('#add').onclick = async () => {
    try { formModal('Add class', fields(await teacherOptions()), { academic_year: '2025-26' }, async (d) => { await api('/classes', { method: 'POST', body: d }); toast('Class added'); load(); }); }
    catch (e) { toast(e.message, true); }
  };
  $('#list').onclick = async (e) => {
    const b = e.target.closest('button[data-a]'); if (!b) return;
    const c = rows.find((x) => x.id == b.dataset.id);
    try {
      if (b.dataset.a === 'edit') formModal('Edit class', fields(await teacherOptions()), c, async (d) => { await api('/classes/' + c.id, { method: 'PUT', body: d }); toast('Class updated'); load(); });
      if (b.dataset.a === 'del' && confirm(`Delete class ${c.name}-${c.section}? Its enrollments and attendance records will be deleted too.`)) {
        await api('/classes/' + c.id, { method: 'DELETE' }); toast('Class deleted'); load();
      }
      if (b.dataset.a === 'students') classStudents(c, load);
      if (b.dataset.a === 'report') classReport(c);
    } catch (er) { toast(er.message, true); }
  };
  load();
}

async function classStudents(c, refresh) {
  const admin = me.role === 'admin';
  const m = openModal(`<h3>${esc(c.name)}-${esc(c.section)} · Enrolled Students</h3>
    ${admin ? '<div style="display:flex;gap:8px;margin-bottom:12px"><select id="pick" style="flex:1"></select><button class="primary" id="enr">Add to class</button></div>' : ''}
    <div id="cs"></div><div class="actions"><button class="cancel">Close</button></div>`, true);
  $('.cancel', m).onclick = () => { m.remove(); refresh(); };
  let list = [];
  const load = async () => {
    list = await fill($('#cs', m), () => api(`/classes/${c.id}/students`), 'No students enrolled yet.', (r) => table([
      { h: 'Adm. no', f: (s) => esc(s.admission_no) },
      { h: 'Name', f: (s) => esc(s.first_name + ' ' + s.last_name) },
      { h: 'Parent phone', f: (s) => esc(s.parent_phone || '–') },
      { h: 'Status', f: (s) => badge(s.is_active) },
      ...(admin ? [{ h: '', f: (s) => `<button class="small danger" data-id="${s.id}">Remove</button>` }] : [])], r)) || [];
    if (admin) {
      const all = await api('/students?active=1');
      const ids = new Set(list.map((s) => s.id));
      $('#pick', m).innerHTML = '<option value="">Select a student to add…</option>' + all.filter((s) => !ids.has(s.id)).map((s) => `<option value="${s.id}">${esc(s.admission_no)} – ${esc(s.first_name + ' ' + s.last_name)}</option>`).join('');
    }
  };
  if (admin) {
    $('#enr', m).onclick = async () => {
      const v = $('#pick', m).value; if (!v) return toast('Select a student first', true);
      try { await api(`/classes/${c.id}/students`, { method: 'POST', body: { student_id: Number(v) } }); toast('Student added to class'); load(); } catch (e) { toast(e.message, true); }
    };
    $('#cs', m).onclick = async (e) => {
      const b = e.target.closest('button[data-id]'); if (!b || !confirm('Remove this student from the class?')) return;
      try { await api(`/classes/${c.id}/students/${b.dataset.id}`, { method: 'DELETE' }); toast('Removed'); load(); } catch (er) { toast(er.message, true); }
    };
  }
  load();
}

async function classReport(c) {
  const m = openModal(`<h3>Attendance Report · ${esc(c.name)}-${esc(c.section)}</h3>
    <div class="filters"><label style="margin:0">From<input type="date" id="from"></label><label style="margin:0">To<input type="date" id="to" max="${todayStr()}"></label></div>
    <div id="rp"></div><div class="actions"><button class="cancel">Close</button></div>`, true);
  $('.cancel', m).onclick = () => m.remove();
  const load = () => {
    const p = new URLSearchParams(); if ($('#from', m).value) p.set('from', $('#from', m).value); if ($('#to', m).value) p.set('to', $('#to', m).value);
    fill($('#rp', m), async () => (await api(`/classes/${c.id}/report?` + p)).students, 'No students in this class.', (r) => table([
      { h: 'Adm. no', f: (s) => esc(s.admission_no) },
      { h: 'Name', f: (s) => esc(s.first_name + ' ' + s.last_name) },
      { h: 'Present', f: (s) => s.present },
      { h: 'Late', f: (s) => s.late },
      { h: 'Absent', f: (s) => s.absent },
      { h: 'Attendance', f: (s) => bar(s.percentage) }], r));
  };
  $('#from', m).onchange = load; $('#to', m).onchange = load; load();
}

/* ---------- attendance (teacher / admin) ---------- */
async function viewAttendance() {
  const classes = await api('/classes');
  if (!classes.length) {
    $('#main').innerHTML = '<div class="bar"><div><h2>Attendance</h2></div></div><div class="card empty">No classes available.</div>';
    return;
  }
  $('#main').innerHTML = `
    <div class="bar"><div><h2>Mark Attendance</h2><p class="page-sub">Select a class and date to record or update daily roll call</p></div></div>
    <div class="filters">
      <label style="margin:0">Class<select id="cls">${classes.map((c) => `<option value="${c.id}">${esc(c.name)}-${esc(c.section)} (${esc(c.academic_year)})</option>`).join('')}</select></label>
      <label style="margin:0">Date<input type="date" id="dt" value="${todayStr()}" max="${todayStr()}"></label>
    </div>
    <div id="roll"></div>`;
  let roll = [];

  const updateSummary = () => {
    const el = $('#rollSummary');
    if (!el) return;
    const checked = document.querySelectorAll('#roll input[type=radio]:checked');
    const c = { present: 0, late: 0, absent: 0 };
    checked.forEach((i) => { if (c[i.value] !== undefined) c[i.value]++; });
    el.textContent = `Marked ${checked.length}/${roll.length} · Present: ${c.present} · Late: ${c.late} · Absent: ${c.absent}`;
  };

  const load = async () => {
    if (!$('#dt').value) return;
    roll = await fill($('#roll'), async () => (await api(`/attendance?class_id=${$('#cls').value}&date=${$('#dt').value}`)).records, 'No active students are enrolled in this class.', (r) => `
      <div class="bar">
        <div>
          <span class="badge ${r.some((x) => x.status) ? '' : 'late'}">${r.some((x) => x.status) ? 'Recorded · edits will update' : 'Not marked yet'}</span>
          <span class="muted" id="rollSummary" style="margin-left:10px;font-size:13px"></span>
        </div>
        <button id="allp">Mark all present</button>
      </div>
      ${table([
        { h: 'Adm. no', f: (s) => `<span class="badge info">${esc(s.admission_no)}</span>${s.username ? `<span class="person-sub">@${esc(s.username)}</span>` : ''}` },
        { h: 'Student', f: (s) => `<div class="person-cell"><span class="initials">${esc(initials(s.first_name, s.last_name))}</span><strong>${esc(s.first_name + ' ' + s.last_name)}</strong></div>` },
        { h: 'Status', f: (s) => `<div class="radios">${['present', 'late', 'absent'].map((st) => `<label><input type="radio" name="s${s.student_id}" value="${st}" ${s.status === st ? 'checked' : ''}>${st[0].toUpperCase() + st.slice(1)}</label>`).join('')}</div>` },
      ], r)}
      <div class="actions" style="display:flex;justify-content:flex-end;margin-top:14px"><button class="primary" id="save">Save attendance</button></div>`) || [];
    if (!roll.length) return;
    updateSummary();
    $('#roll').onchange = updateSummary;
    $('#allp').onclick = () => {
      document.querySelectorAll('#roll input[value=present]').forEach((i) => (i.checked = true));
      updateSummary();
    };
    $('#save').onclick = async () => {
      const records = roll.map((s) => ({ student_id: s.student_id, status: (document.querySelector(`input[name=s${s.student_id}]:checked`) || {}).value })).filter((r) => r.status);
      if (!records.length) return toast('Select a status for at least one student', true);
      if (records.length < roll.length && !confirm(`${roll.length - records.length} student(s) have no status and will be skipped. Save anyway?`)) return;
      $('#save').disabled = true;
      try { await api('/attendance', { method: 'PUT', body: { class_id: Number($('#cls').value), date: $('#dt').value, records } }); toast('Attendance saved'); load(); }
      catch (e) { toast(e.message, true); $('#save').disabled = false; }
    };
  };
  $('#cls').onchange = load; $('#dt').onchange = load; load();
}

/* ---------- audit (admin) ---------- */
async function viewAudit() {
  $('#main').innerHTML = '<div class="bar"><div><h2>Audit Log</h2><p class="page-sub">Latest 100 administrative and attendance actions</p></div></div><div id="list"></div>';
  await fill($('#list'), () => api('/audit'), 'Nothing recorded yet.', (r) => table([
    { h: 'When', f: (a) => esc(a.created_at) },
    { h: 'User', f: (a) => esc(a.username || '–') },
    { h: 'Action', f: (a) => `<span class="badge info">${esc(a.action)}</span>` },
    { h: 'Entity', f: (a) => esc(a.entity) + (a.entity_id ? ' #' + a.entity_id : '') },
    { h: 'Details', f: (a) => esc(a.details || '–') }], r));
}

/* ---------- student: own profile + attendance ---------- */
async function viewProfile() {
  const s = await api('/students/me');
  const item = (l, v) => `<div class="detail-item"><span>${l}</span><strong>${esc(v || '–')}</strong></div>`;
  $('#main').innerHTML = `
    <div class="bar"><div><h2>My Profile</h2><p class="page-sub">Personal and guardian contact details</p></div></div>
    <div class="card profile-card">
      <img src="images/avatar-student.jpg" alt="Student avatar">
      <div>
        <h3 style="margin-bottom:6px">${esc(s.first_name + ' ' + s.last_name)}</h3>
        <div style="display:flex;gap:8px;flex-wrap:wrap">
          <span class="badge info">Adm: ${esc(s.admission_no)}</span>
          <span class="badge">${esc(s.classes || 'Not enrolled')}</span>
        </div>
      </div>
    </div>
    <div class="detail-grid">
      ${item('Admission No', s.admission_no)}
      ${item('Full Name', s.first_name + ' ' + s.last_name)}
      ${item('Class', s.classes)}
      ${item('Date of Birth', s.dob)}
      ${item('Gender', s.gender)}
      ${item('Email', s.email)}
      ${item('Parent / Guardian', s.parent_name)}
      ${item('Parent Phone', s.parent_phone)}
    </div>`;
}

async function viewMyAttendance() {
  const a = await api('/attendance/me');
  const sm = a.summary;
  $('#main').innerHTML = `
    <div class="bar"><div><h2>My Attendance</h2><p class="page-sub">Your attendance rate and daily log</p></div></div>
    <div class="cards">
      <div class="card stat"><div class="n">${sm.percentage == null ? '–' : sm.percentage + '%'}</div><div class="l">Attendance Rate</div></div>
      <div class="card stat ok"><div class="n">${sm.present}</div><div class="l">Present</div></div>
      <div class="card stat warn"><div class="n">${sm.late}</div><div class="l">Late</div></div>
      <div class="card stat danger"><div class="n">${sm.absent}</div><div class="l">Absent</div></div>
    </div>
    ${a.records.length ? table([
      { h: 'Date', f: (r) => esc(r.date) },
      { h: 'Class', f: (r) => `<strong>${esc(r.class)}</strong>` },
      { h: 'Status', f: (r) => `<span class="badge ${r.status === 'absent' ? 'off' : r.status === 'late' ? 'late' : ''}">${esc(r.status)}</span>` },
    ], a.records) : '<div class="card empty">No attendance recorded yet.</div>'}`;
}

/* ---------- start ---------- */
if (token && me) {
  api('/auth/me').then((r) => {
    if (r && r.user) {
      me = r.user;
      sessionStorage.setItem('user', JSON.stringify(me));
    }
    renderShell();
  }).catch(() => renderLogin());
} else {
  renderLogin();
}
