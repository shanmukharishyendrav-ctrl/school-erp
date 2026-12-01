# School ERP (MVP)

Manage students, teachers, classes and attendance. Node.js + Express + **built-in SQLite** (zero config) or optional **MySQL**, plain HTML/JS frontend (no build step).

## 1. Requirements
- **Node.js 22+** (uses built-in `node:sqlite` out of the box; no database password needed)
- *(Optional)* **MySQL 8** if you want to switch `DB_CLIENT=mysql` in `.env`
- VS Code (any editor works)

## 2. Run it
Open the `school-erp` folder (`school-erp/school-erp`) in your terminal and run:

```bash
npm install
npm start         # http://localhost:3000 (auto-creates & seeds SQLite DB on first run)
```
To reset sample data anytime:
```bash
npm run setup     # resets & re-seeds the active database
```
To switch to MySQL later, copy `.env.example` to `.env`, set `DB_CLIENT=mysql` with your `DB_USER` / `DB_PASSWORD`, and run `npm run setup`.

## 3. Demo logins
| Role    | Username   | Password     | Notes                      |
|---------|------------|--------------|----------------------------|
| Admin   | `admin`    | `Admin@123`  | everything                 |
| Teacher | `t.sharma` | `Teacher@123`| class 8-A                  |
| Teacher | `t.rao`    | `Teacher@123`| class 9-A                  |
| Student | `s001`     | `Student@123`| Aarav Reddy                |

New students log in with their admission number (lower-case) and default password `Student@123`; new teachers use the username you give them and `Teacher@123` (admin can set a different password in the form).

## 4. Role permissions
| Action | Admin | Teacher | Student |
|---|:-:|:-:|:-:|
| Create / edit / deactivate / delete students | ✅ | ❌ | ❌ |
| Create / edit / deactivate / delete teachers | ✅ | ❌ | ❌ |
| Create / edit / delete classes, assign teacher | ✅ | ❌ | ❌ |
| Enroll / remove students in a class | ✅ | ❌ | ❌ |
| View students | all | only students in **own** classes | ❌ (own profile only) |
| View classes / class students / report | all | only **own** classes | ❌ |
| Mark & correct attendance | any class | only **own** classes, not future dates | ❌ |
| View own profile & attendance | – | – | ✅ |
| Dashboard | school-wide | own classes | own attendance |
| Audit log | ✅ | ❌ | ❌ |

All of this is enforced in the backend (`requireRole` + ownership checks), not only hidden in the UI. Deactivated users are locked out immediately (the account is re-checked on every request).

## 5. API (all under `/api`, JSON, `Authorization: Bearer <token>` except login)
| Method & path | Who | Purpose |
|---|---|---|
| `POST /auth/login` | public | returns `{token,user}`; generic 401 on any failure |
| `GET /auth/me` | any | current user |
| `GET /dashboard` | any | totals + attendance summary for the caller's role |
| `GET /students?search=&class_id=&active=` | admin, teacher | list / search / filter |
| `GET /students/me` | student | own profile |
| `GET /students/:id` | admin, teacher(own class), student(self) | one student |
| `POST /students` · `PUT /students/:id` | admin | create / edit |
| `PATCH /students/:id/active` `{is_active:bool}` | admin | deactivate / activate |
| `DELETE /students/:id` | admin | permanent delete (+ attendance) |
| `GET/POST/PUT/DELETE /teachers[/:id]`, `PATCH /teachers/:id/active` | admin | same as students |
| `GET /classes`, `GET /classes/:id` | admin, teacher(own) | |
| `POST /classes`, `PUT /classes/:id`, `DELETE /classes/:id` | admin | create / edit / assign teacher / delete |
| `GET /classes/:id/students` | admin, teacher(own) | students in class |
| `POST /classes/:id/students` `{student_id}` · `DELETE /classes/:id/students/:sid` | admin | enroll / remove |
| `GET /classes/:id/report?from=&to=` | admin, teacher(own) | class-wise attendance % |
| `GET /attendance?class_id=&date=YYYY-MM-DD` | admin, teacher(own) | roll with current status |
| `PUT /attendance` `{class_id,date,records:[{student_id,status}]}` | admin, teacher(own) | mark **or correct** (upsert) |
| `GET /attendance/me` | student | own records + percentage |
| `GET /audit` | admin | last 100 actions |

Status codes: `200/201` ok · `400` validation · `401` not logged in / bad credentials · `403` not allowed · `404` not found · `409` duplicate · `429` too many logins · `500` generic (no stack traces or SQL leaked).
Attendance % = (present + late) ÷ total records.

## 6. Database
Tables: `users`, `teachers`, `students`, `classes` (with `academic_year`), `enrollments`, `attendance`, `audit_log` — see `sql/schema.sql`.
Primary keys everywhere, foreign keys with `ON DELETE CASCADE` / `SET NULL`, unique constraints (username, admission_no, teacher email, one class per name+section+year, one enrollment per student+class, **one attendance row per student+class+date**), and ENUMs for role/status.
Passwords are stored as **bcrypt** hashes; API responses never include them.

## 7. Tests
Needs the database from `npm run setup`:
```bash
npm test
```
13 automated tests: login success/failure, token protection, hashed passwords, teacher forbidden actions, teacher scoping, student self-access only, student create→edit→duplicate→deactivate→login blocked→delete, 404/400 handling, mark + correct attendance + report + dashboard, cross-teacher attendance blocked, attendance validation (future date / bad status / non-enrolled student), student attendance summary.

## 8. Troubleshooting
- **`ER_ACCESS_DENIED_ERROR`** – wrong `DB_USER` / `DB_PASSWORD` in `.env`.
- **`ECONNREFUSED`** – MySQL isn't running; start the MySQL service.
- **`Client does not support authentication protocol`** – run in MySQL: `ALTER USER 'root'@'localhost' IDENTIFIED WITH mysql_native_password BY 'your_password';`
- **Port 3000 busy** – change `PORT` in `.env`.
- See the data directly: MySQL Workbench or `SELECT * FROM school_erp.students;` – anything you add/delete in the app appears/disappears in these tables.

## 9. Structure
```
sql/schema.sql        tables & constraints
src/setup.js          creates DB + sample data
src/app.js server.js  Express app / start-up
src/routes/*.js       auth, students, teachers, classes, attendance, dashboard, audit
src/middleware/auth.js  JWT check + role guard
public/               index.html, app.js, style.css (the UI)
tests/api.test.js     automated tests
```
