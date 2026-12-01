// Creates the database, tables and sample data. WARNING: drops existing tables of this database.
require('dotenv').config();
const fs = require('fs');
const path = require('path');
const pool = require('./db');
const { seedSampleData } = require('./seed');

(async () => {
  if (pool.isSqlite) {
    pool.resetAndSeed();
    console.log(`\nSQLite database ready at "${pool.dbPath}".\n`);
  } else {
    const mysql = require('mysql2/promise');
    const DB = process.env.DB_NAME || 'school_erp';
    if (!/^\w+$/.test(DB)) { console.error('DB_NAME may only contain letters, digits, underscore'); process.exit(1); }

    const c = await mysql.createConnection({
      host: process.env.DB_HOST || 'localhost',
      port: Number(process.env.DB_PORT) || 3306,
      user: process.env.DB_USER || 'root',
      password: process.env.DB_PASSWORD || '',
      multipleStatements: true,
    });
    await c.query(`CREATE DATABASE IF NOT EXISTS \`${DB}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);
    await c.query(`USE \`${DB}\``);
    await c.query(fs.readFileSync(path.join(__dirname, '..', 'sql', 'schema.sql'), 'utf8'));
    await seedSampleData((sql, params) => c.query(sql, params));
    await c.end();
    console.log(`\nMySQL database "${DB}" is ready.\n`);
  }

  console.log('Logins:\n  admin     / Admin@123\n  t.sharma  / Teacher@123   (class 8-A)\n  t.rao     / Teacher@123   (class 9-A)\n  s001      / Student@123   (student)\n');
  await pool.end();
})().catch((e) => { console.error('Setup failed:', e.message); process.exit(1); });
