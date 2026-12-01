const router = require('express').Router();
const pool = require('../db');
const { ah } = require('../util');
const { authenticate, requireRole } = require('../middleware/auth');

router.get('/', authenticate, requireRole('admin'), ah(async (req, res) => {
  const [rows] = await pool.query(
    `SELECT a.id, a.action, a.entity, a.entity_id, a.details, a.created_at, u.username
       FROM audit_log a LEFT JOIN users u ON u.id = a.user_id ORDER BY a.id DESC LIMIT 100`);
  res.json(rows);
}));

module.exports = router;
