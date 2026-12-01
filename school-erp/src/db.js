require('dotenv').config();
const fs = require('fs');
const path = require('path');

const clientPref = (process.env.DB_CLIENT || '').trim().toLowerCase();
const hasMysqlPassword = Boolean(process.env.DB_PASSWORD && process.env.DB_PASSWORD !== 'your_mysql_password');
const useMysql = clientPref === 'mysql' || (clientPref !== 'sqlite' && hasMysqlPassword);

let pool;

if (useMysql) {
  const mysql = require('mysql2/promise');
  const mysqlPool = mysql.createPool({
    host: process.env.DB_HOST || 'localhost',
    port: Number(process.env.DB_PORT) || 3306,
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASSWORD || '',
    database: process.env.DB_NAME || 'school_erp',
    waitForConnections: true,
    connectionLimit: 10,
    dateStrings: true,
  });

  mysqlPool.isSqlite = false;
  mysqlPool.tx = async (fn) => {
    const conn = await mysqlPool.getConnection();
    try {
      await conn.beginTransaction();
      const result = await fn(conn);
      await conn.commit();
      return result;
    } catch (e) {
      await conn.rollback();
      throw e;
    } finally {
      conn.release();
    }
  };
  mysqlPool.upsertAttendance = async (values) => {
    await mysqlPool.query(
      `INSERT INTO attendance(student_id,class_id,attendance_date,status,marked_by) VALUES ?
       ON DUPLICATE KEY UPDATE status=VALUES(status), marked_by=VALUES(marked_by)`,
      [values]
    );
  };
  mysqlPool.ensureReady = async () => {
    await mysqlPool.query('SELECT 1');
  };
  pool = mysqlPool;
} else {
  const { DatabaseSync } = require('node:sqlite');
  const { seedSqliteSync } = require('./seed');

  const dbPath = process.env.SQLITE_PATH || path.join(__dirname, '..', 'data', 'school_erp.db');
  fs.mkdirSync(path.dirname(dbPath), { recursive: true });

  const sqliteDb = new DatabaseSync(dbPath);
  sqliteDb.exec('PRAGMA foreign_keys = ON; PRAGMA journal_mode = WAL;');

  const schemaSql = fs.readFileSync(path.join(__dirname, '..', 'sql', 'schema.sqlite.sql'), 'utf8');
  const tableCheck = sqliteDb.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='users'").get();
  if (!tableCheck) {
    seedSqliteSync(sqliteDb, schemaSql);
  }

  const sanitize = (v) => {
    if (v === undefined) return null;
    if (typeof v === 'boolean') return v ? 1 : 0;
    if (v instanceof Date) return v.toISOString().slice(0, 19).replace('T', ' ');
    return v;
  };

  function runSqlite(sql, params = []) {
    const clean = params.map(sanitize);
    try {
      const stmt = sqliteDb.prepare(sql);
      if (/^\s*(SELECT|WITH|PRAGMA)\b/i.test(sql)) {
        const rows = stmt.all(...clean).map((r) => ({ ...r }));
        return [rows];
      }
      const info = stmt.run(...clean);
      return [{ insertId: Number(info.lastInsertRowid || 0), affectedRows: Number(info.changes || 0) }];
    } catch (err) {
      if (err && err.errcode === 2067) {
        const m = /UNIQUE constraint failed:\s*([^\s]+)/i.exec(err.message || '');
        const key = m ? m[1].split('.').pop() : 'value';
        const dup = new Error(err.message);
        dup.code = 'ER_DUP_ENTRY';
        dup.sqlMessage = `for key '${key}'`;
        throw dup;
      }
      throw err;
    }
  }

  let txChain = Promise.resolve();
  const connApi = { query: async (sql, params = []) => runSqlite(sql, params) };

  pool = {
    isSqlite: true,
    dbPath,
    query: async (sql, params = []) => runSqlite(sql, params),
    tx: (fn) => {
      const run = txChain.then(async () => {
        sqliteDb.exec('BEGIN IMMEDIATE');
        try {
          const result = await fn(connApi);
          sqliteDb.exec('COMMIT');
          return result;
        } catch (e) {
          try { sqliteDb.exec('ROLLBACK'); } catch {}
          throw e;
        }
      });
      txChain = run.catch(() => {});
      return run;
    },
    upsertAttendance: async (values) => {
      await pool.tx(async (c) => {
        for (const row of values) {
          await c.query(
            `INSERT INTO attendance(student_id,class_id,attendance_date,status,marked_by) VALUES (?,?,?,?,?)
             ON CONFLICT(student_id,class_id,attendance_date)
             DO UPDATE SET status=excluded.status, marked_by=excluded.marked_by, updated_at=datetime('now','localtime')`,
            row
          );
        }
      });
    },
    resetAndSeed: () => {
      seedSqliteSync(sqliteDb, schemaSql);
    },
    ensureReady: async () => {
      const exists = sqliteDb.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='users'").get();
      if (!exists) seedSqliteSync(sqliteDb, schemaSql);
    },
    end: async () => {
      try { sqliteDb.close(); } catch {}
    },
  };
}

module.exports = pool;
