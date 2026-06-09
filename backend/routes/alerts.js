const express = require('express');
const router = express.Router();
const { getPool } = require('../db');
const { authenticateToken } = require('./auth');

// GET /api/alerts - Fetch alerts with optional filtering
router.get('/', authenticateToken, async (req, res) => {
  const { status, severity } = req.query;
  
  try {
    const pool = getPool();
    let query = `
      SELECT a.*, 
             w.name as worker_name, w.employee_code, w.department,
             d.image_path, d.helmet_detected, d.vest_detected, d.gloves_detected, d.mask_detected,
             u.username as resolved_by_username
      FROM alerts a
      LEFT JOIN detections d ON a.detection_id = d.id
      LEFT JOIN workers w ON a.worker_id = w.id
      LEFT JOIN users u ON a.resolved_by = u.id
    `;
    
    const queryParams = [];
    const conditions = [];
    
    if (status) {
      conditions.push('a.status = ?');
      queryParams.push(status);
    }
    
    if (severity) {
      conditions.push('a.severity = ?');
      queryParams.push(severity);
    }
    
    if (conditions.length > 0) {
      query += ' WHERE ' + conditions.join(' AND ');
    }
    
    query += ' ORDER BY a.timestamp DESC';
    
    const [alerts] = await pool.query(query, queryParams);
    res.json(alerts);
  } catch (error) {
    console.error('Fetch alerts error:', error);
    res.status(500).json({ message: 'Internal server error' });
  }
});

// PUT /api/alerts/:id/resolve - Mark an alert as resolved
router.put('/:id/resolve', authenticateToken, async (req, res) => {
  const { id } = req.params;
  const { notes } = req.body;
  const userId = req.user.id; // Logged in user id from token
  
  try {
    const pool = getPool();
    
    // Check if alert exists
    const [alerts] = await pool.query('SELECT * FROM alerts WHERE id = ?', [id]);
    if (alerts.length === 0) {
      return res.status(404).json({ message: 'Alert not found' });
    }
    
    if (alerts[0].status === 'resolved') {
      return res.status(400).json({ message: 'Alert is already resolved' });
    }
    
    await pool.query(
      `UPDATE alerts 
       SET status = 'resolved', 
           resolved_by = ?, 
           resolved_at = NOW(), 
           notes = ? 
       WHERE id = ?`,
      [userId, notes || '', id]
    );
    
    // Fetch updated alert
    const [updatedAlert] = await pool.query(
      `SELECT a.*, u.username as resolved_by_username 
       FROM alerts a 
       LEFT JOIN users u ON a.resolved_by = u.id 
       WHERE a.id = ?`,
      [id]
    );
    
    res.json({
      message: 'Alert resolved successfully',
      alert: updatedAlert[0]
    });
  } catch (error) {
    console.error('Resolve alert error:', error);
    res.status(500).json({ message: 'Internal server error' });
  }
});

module.exports = router;
