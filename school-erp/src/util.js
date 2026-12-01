const pool = require('./db');

const httpErr = (status, message) => Object.assign(new Error(message), { status });
const ah = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

const NAME = /^[\p{L}][\p{L} .'-]{0,59}$/u;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE = /^\+?[0-9 -]{7,15}$/;

const str = (v) => (typeof v === 'string' ? v.trim() : v);
const blank = (v) => v === undefined || v === null || v === '';

function today() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
function validDate(s) {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(s + 'T00:00:00Z');
  return !isNaN(d) && d.toISOString().slice(0, 10) === s;
}
function validId(v) {
  const n = Number(v);
  return Number.isInteger(n) && n > 0 ? n : null;
}
function idParam(v) {
  const n = validId(v);
  if (!n) throw httpErr(400, 'Invalid id');
  return n;
}

// shared checks for students / teachers
function cleanPerson(b, kind) {
  b = b || {};
  const errs = [];
  const o = {};
  o.first_name = str(b.first_name) || '';
  o.last_name = str(b.last_name) || '';
  if (!NAME.test(o.first_name)) errs.push('first_name is required (letters only, max 60)');
  if (!NAME.test(o.last_name)) errs.push('last_name is required (letters only, max 60)');

  const email = str(b.email);
  if (blank(email)) {
    o.email = null;
    if (kind === 'teacher') errs.push('email is required');
  } else if (!EMAIL.test(email) || email.length > 120) errs.push('email is not valid');
  else o.email = email;

  const phoneKey = kind === 'student' ? 'parent_phone' : 'phone';
  const phone = str(b[phoneKey]);
  if (blank(phone)) o[phoneKey] = null;
  else if (!PHONE.test(phone)) errs.push(`${phoneKey} is not valid`);
  else o[phoneKey] = phone;

  if (kind === 'student') {
    const adm = str(b.admission_no);
    if (!/^[A-Za-z0-9-]{1,30}$/.test(adm || '')) errs.push('admission_no is required (letters, digits, dash)');
    o.admission_no = adm;

    const dob = str(b.dob);
    if (blank(dob)) o.dob = null;
    else if (!validDate(dob) || dob > today()) errs.push('dob must be a valid past date (YYYY-MM-DD)');
    else o.dob = dob;

    const g = str(b.gender);
    if (blank(g)) o.gender = null;
    else if (!['Male', 'Female', 'Other'].includes(g)) errs.push('gender must be Male, Female or Other');
    else o.gender = g;

    const pn = str(b.parent_name);
    if (blank(pn)) o.parent_name = null;
    else if (String(pn).length > 120) errs.push('parent_name too long');
    else o.parent_name = pn;
  } else {
    o.username = str(b.username);
    const sub = str(b.subject);
    if (blank(sub)) o.subject = null;
    else if (String(sub).length > 60) errs.push('subject too long');
    else o.subject = sub;
  }
  return { data: o, errs };
}

function checkPassword(p, required) {
  if (blank(p)) {
    if (required) throw httpErr(400, 'password is required');
    return null;
  }
  if (typeof p !== 'string' || p.length < 6 || p.length > 72) throw httpErr(400, 'password must be 6-72 characters');
  return p;
}

async function audit(userId, action, entity, entityId, details) {
  try {
    await pool.query('INSERT INTO audit_log(user_id,action,entity,entity_id,details) VALUES (?,?,?,?,?)', [
      userId, action, entity, entityId || null, details ? String(details).slice(0, 255) : null,
    ]);
  } catch (e) { /* auditing must never break a request */ }
}

module.exports = { httpErr, ah, cleanPerson, checkPassword, validId, idParam, validDate, today, str, blank, audit };
