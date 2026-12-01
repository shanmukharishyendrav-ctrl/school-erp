const express = require('express');
const path = require('path');

const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '200kb' }));
app.use((req, res, next) => { res.set('X-Content-Type-Options', 'nosniff'); next(); });
app.use(express.static(path.join(__dirname, '..', 'public')));

app.use('/api/auth', require('./routes/auth'));
app.use('/api/dashboard', require('./routes/dashboard'));
app.use('/api/students', require('./routes/students'));
app.use('/api/teachers', require('./routes/teachers'));
app.use('/api/classes', require('./routes/classes'));
app.use('/api/attendance', require('./routes/attendance'));
app.use('/api/audit', require('./routes/audit'));

app.use('/api', (req, res) => res.status(404).json({ error: 'Route not found' }));

// central error handler - never leaks stack traces or SQL
app.use((err, req, res, next) => {
  if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'Invalid JSON body' });
  if (err.type === 'entity.too.large') return res.status(413).json({ error: 'Request body too large' });
  if (err.status && err.expose === undefined) return res.status(err.status).json({ error: err.message });
  if (err.code === 'ER_DUP_ENTRY') {
    const m = /for key '(?:\w+\.)?(\w+)'/.exec(err.sqlMessage || '');
    const what = m ? m[1].replace(/^uq_|_UNIQUE$/g, '').replace(/_/g, ' ') : 'value';
    return res.status(409).json({ error: `Duplicate entry: ${what} already exists` });
  }
  console.error(err);
  res.status(500).json({ error: 'Something went wrong on the server' });
});

module.exports = app;
