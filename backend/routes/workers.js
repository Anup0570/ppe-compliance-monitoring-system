const express = require('express');
const router = express.Router();
const { getPool } = require('../db');
const { authenticateToken } = require('./auth');

// GET /api/workers - List all workers
router.get('/', authenticateToken, async (req, res) => {
  try {
    const pool = getPool();
    const [workers] = await pool.query('SELECT * FROM workers ORDER BY name ASC');
    res.json(workers);
  } catch (error) {
    console.error('Fetch workers error:', error);
    res.status(500).json({ message: 'Internal server error' });
  }
});

// POST /api/workers - Create new worker
router.post('/', authenticateToken, async (req, res) => {
  const { name, employee_code, department, status } = req.body;

  if (!name || !employee_code || !department) {
    return res.status(400).json({ message: 'Name, employee code, and department are required' });
  }

  try {
    const pool = getPool();
    // Check if code already exists
    const [existing] = await pool.query('SELECT id FROM workers WHERE employee_code = ?', [employee_code]);
    if (existing.length > 0) {
      return res.status(400).json({ message: 'Employee code already exists' });
    }

    const [result] = await pool.query(
      'INSERT INTO workers (name, employee_code, department, status) VALUES (?, ?, ?, ?)',
      [name, employee_code, department, status || 'active']
    );

    res.status(201).json({
      id: result.insertId,
      name,
      employee_code,
      department,
      status: status || 'active'
    });
  } catch (error) {
    console.error('Create worker error:', error);
    res.status(500).json({ message: 'Internal server error' });
  }
});

// PUT /api/workers/:id - Update worker
router.put('/:id', authenticateToken, async (req, res) => {
  const { id } = req.params;
  const { name, employee_code, department, status } = req.body;

  if (!name || !employee_code || !department) {
    return res.status(400).json({ message: 'Name, employee code, and department are required' });
  }

  try {
    const pool = getPool();
    // Check if employee code is used by another worker
    const [existing] = await pool.query('SELECT id FROM workers WHERE employee_code = ? AND id != ?', [employee_code, id]);
    if (existing.length > 0) {
      return res.status(400).json({ message: 'Employee code is already assigned to another worker' });
    }

    await pool.query(
      'UPDATE workers SET name = ?, employee_code = ?, department = ?, status = ? WHERE id = ?',
      [name, employee_code, department, status, id]
    );

    res.json({ id, name, employee_code, department, status });
  } catch (error) {
    console.error('Update worker error:', error);
    res.status(500).json({ message: 'Internal server error' });
  }
});

// DELETE /api/workers/:id - Delete worker
router.delete('/:id', authenticateToken, async (req, res) => {
  const { id } = req.params;

  try {
    const pool = getPool();
    await pool.query('DELETE FROM workers WHERE id = ?', [id]);
    res.json({ message: 'Worker deleted successfully' });
  } catch (error) {
    console.error('Delete worker error:', error);
    res.status(500).json({ message: 'Internal server error' });
  }
});

module.exports = router;
