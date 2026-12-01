require('dotenv').config();
const { exec } = require('child_process');
const app = require('./app');
const pool = require('./db');

const PORT = process.env.PORT || 3000;
const URL = `http://localhost:${PORT}`;

function openChrome(url) {
  if (process.env.NO_OPEN === '1' || process.argv.includes('--no-open')) return;
  if (process.platform === 'win32') {
    exec(`cmd /c start "" chrome "${url}"`, (err) => {
      if (err) exec(`cmd /c start "" "${url}"`);
    });
  } else if (process.platform === 'darwin') {
    exec(`open -a "Google Chrome" "${url}"`, (err) => {
      if (err) exec(`open "${url}"`);
    });
  } else {
    exec(`xdg-open "${url}"`);
  }
}

pool.ensureReady()
  .then(() => {
    const mode = pool.isSqlite ? `SQLite (${pool.dbPath})` : `MySQL (${process.env.DB_NAME || 'school_erp'})`;
    const server = app.listen(PORT, () => {
      console.log(`School ERP running at ${URL} [${mode}]`);
      openChrome(URL);
    });
    server.on('error', (err) => {
      if (err.code === 'EADDRINUSE') {
        console.log(`School ERP is already running at ${URL}. Opening Chrome...`);
        openChrome(URL);
        return;
      }
      console.error('Server error:', err.message);
      process.exit(1);
    });
  })
  .catch((e) => {
    console.error('\nDatabase startup error:', e.message);
    console.error('Check DB_* values in your .env file or use DB_CLIENT=sqlite, then run "npm run setup".\n');
    process.exit(1);
  });
