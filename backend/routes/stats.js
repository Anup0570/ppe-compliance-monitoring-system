const express = require('express');
const router = express.Router();
const { getPool } = require('../db');
const { authenticateToken } = require('./auth');

// GET /api/stats - Aggregate stats for dashboards
router.get('/', authenticateToken, async (req, res) => {
  try {
    const pool = getPool();

    // 1. Core KPIs
    const [totalDetectionsRes] = await pool.query('SELECT COUNT(*) as count FROM detections');
    const totalDetections = totalDetectionsRes[0].count;

    const [compliantDetectionsRes] = await pool.query('SELECT COUNT(*) as count FROM detections WHERE is_compliant = 1');
    const compliantDetections = compliantDetectionsRes[0].count;
    
    const complianceRate = totalDetections > 0 
      ? Math.round((compliantDetections / totalDetections) * 100) 
      : 100;

    const [unresolvedAlertsRes] = await pool.query('SELECT COUNT(*) as count FROM alerts WHERE status = "unresolved"');
    const activeAlerts = unresolvedAlertsRes[0].count;

    const [activeWorkersRes] = await pool.query('SELECT COUNT(*) as count FROM workers WHERE status = "active"');
    const activeWorkers = activeWorkersRes[0].count;

    // 2. Missing Items Distribution
    const [missingItemsRes] = await pool.query(`
      SELECT 
        SUM(CASE WHEN helmet_detected = 0 THEN 1 ELSE 0 END) as missing_helmet,
        SUM(CASE WHEN vest_detected = 0 THEN 1 ELSE 0 END) as missing_vest,
        SUM(CASE WHEN gloves_detected = 0 THEN 1 ELSE 0 END) as missing_gloves,
        SUM(CASE WHEN mask_detected = 0 THEN 1 ELSE 0 END) as missing_mask,
        COUNT(*) as total
      FROM detections
    `);
    
    const itemStats = missingItemsRes[0];
    const missingDistribution = {
      helmet: itemStats.missing_helmet || 0,
      safety_vest: itemStats.missing_vest || 0,
      gloves: itemStats.missing_gloves || 0,
      mask: itemStats.missing_mask || 0
    };

    // 3. Compliance Trend (past 7 days)
    const [trendRes] = await pool.query(`
      SELECT 
        DATE_FORMAT(timestamp, '%Y-%m-%d') as date,
        COUNT(*) as total,
        SUM(CASE WHEN is_compliant = 1 THEN 1 ELSE 0 END) as compliant
      FROM detections
      WHERE timestamp >= DATE_SUB(NOW(), INTERVAL 7 DAY)
      GROUP BY DATE_FORMAT(timestamp, '%Y-%m-%d')
      ORDER BY date ASC
    `);

    const dailyTrend = trendRes.map(t => ({
      date: t.date,
      total: t.total,
      compliant: t.compliant,
      rate: Math.round((t.compliant / t.total) * 100)
    }));

    if (dailyTrend.length === 0) {
      const today = new Date();
      for (let i = 6; i >= 0; i--) {
        const date = new Date(today);
        date.setDate(today.getDate() - i);
        const dateStr = date.toISOString().split('T')[0];
        dailyTrend.push({
          date: dateStr,
          total: 0,
          compliant: 0,
          rate: 100
        });
      }
    }

    // 4. Department Compliance
    const [deptRes] = await pool.query(`
      SELECT 
        w.department,
        COUNT(d.id) as total_scans,
        SUM(CASE WHEN d.is_compliant = 1 THEN 1 ELSE 0 END) as compliant_scans
      FROM detections d
      JOIN workers w ON d.worker_id = w.id
      GROUP BY w.department
    `);
    
    const departmentStats = deptRes.map(d => ({
      department: d.department,
      total: d.total_scans,
      rate: Math.round((d.compliant_scans / d.total_scans) * 100)
    }));

    res.json({
      kpis: {
        totalDetections,
        complianceRate,
        activeAlerts,
        activeWorkers
      },
      missingDistribution,
      dailyTrend,
      departmentStats
    });
  } catch (error) {
    console.error('Fetch stats error:', error);
    res.status(500).json({ message: 'Internal server error' });
  }
});

module.exports = router;
