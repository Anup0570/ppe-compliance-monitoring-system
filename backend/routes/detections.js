const express = require('express');
const router = express.Router();
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const { execFile } = require('child_process');
const { getPool } = require('../db');
const { authenticateToken } = require('./auth');

// Setup multer for storage
const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    const uploadPath = path.join(__dirname, '../uploads');
    if (!fs.existsSync(uploadPath)) {
      fs.mkdirSync(uploadPath, { recursive: true });
    }
    cb(null, uploadPath);
  },
  filename: (req, file, cb) => {
    const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1e9);
    cb(null, file.fieldname + '-' + uniqueSuffix + path.extname(file.originalname));
  }
});

// Filter to check if file is image or video
const fileFilter = (req, file, cb) => {
  const filetypes = /jpeg|jpg|png|mp4|avi|mov|mkv/i;
  const extname = filetypes.test(path.extname(file.originalname).toLowerCase());
  const mimetype = filetypes.test(file.mimetype);

  if (extname && mimetype) {
    return cb(null, true);
  }
  cb(new Error('Only images (jpeg, jpg, png) and videos (mp4, avi, mov, mkv) are allowed!'));
};

const upload = multer({
  storage: storage,
  limits: { fileSize: 50 * 1024 * 1024 }, // 50MB limit
  fileFilter: fileFilter
});

// GET /api/detections - Get all detections with filter/pagination
router.get('/', authenticateToken, async (req, res) => {
  const { limit = 20, offset = 0, is_compliant, worker_id } = req.query;
  
  try {
    const pool = getPool();
    let query = `
      SELECT d.*, w.name as worker_name, w.employee_code, w.department 
      FROM detections d
      LEFT JOIN workers w ON d.worker_id = w.id
    `;
    
    const queryParams = [];
    const conditions = [];
    
    if (is_compliant !== undefined) {
      conditions.push('d.is_compliant = ?');
      queryParams.push(is_compliant === 'true' ? 1 : 0);
    }
    
    if (worker_id !== undefined) {
      const parsedWorkerId = parseInt(worker_id, 10);
      if (!isNaN(parsedWorkerId)) {
        conditions.push('d.worker_id = ?');
        queryParams.push(parsedWorkerId);
      }
    }
    
    if (conditions.length > 0) {
      query += ' WHERE ' + conditions.join(' AND ');
    }
    
    let parsedLimit = parseInt(limit, 10);
    let parsedOffset = parseInt(offset, 10);
    if (isNaN(parsedLimit) || parsedLimit < 0) parsedLimit = 20;
    if (isNaN(parsedOffset) || parsedOffset < 0) parsedOffset = 0;
    
    query += ' ORDER BY d.timestamp DESC LIMIT ? OFFSET ?';
    queryParams.push(parsedLimit, parsedOffset);
    
    const [detections] = await pool.query(query, queryParams);
    
    // Count total for pagination
    let countQuery = 'SELECT COUNT(*) as count FROM detections d';
    const countParams = [];
    if (conditions.length > 0) {
      countQuery += ' WHERE ' + conditions.join(' AND ');
      countParams.push(...queryParams.slice(0, -2)); // omit limit & offset
    }
    const [countRows] = await pool.query(countQuery, countParams);
    
    res.json({
      detections,
      total: countRows[0].count,
      limit: parsedLimit,
      offset: parsedOffset
    });
  } catch (error) {
    console.error('Fetch detections error:', error);
    res.status(500).json({ message: 'Internal server error' });
  }
});

// POST /api/detections/upload - Upload an image/video and run YOLOv8
router.post('/upload', authenticateToken, (req, res, next) => {
  upload.single('media')(req, res, (err) => {
    if (err) {
      console.error('Multer file upload error:', err.message);
      // Map Multer limit and error codes to client status codes
      const status = err.status || (err.code === 'LIMIT_FILE_SIZE' ? 413 : 400);
      return res.status(status).json({
        message: err.message || 'File upload failed'
      });
    }
    next();
  });
}, async (req, res) => {
  if (!req.file) {
    return res.status(400).json({ message: 'No media file uploaded' });
  }

  const { worker_id } = req.body;
  const inputPath = req.file.path;
  const outputFilename = 'processed-' + req.file.filename;
  const outputPath = path.join(__dirname, '../uploads', outputFilename);
  const originalName = req.file.originalname || 'unknown';
  
  try {
    const pool = getPool();
    
    // Choose which Python executable to run: python3 or python
    const pythonCmd = 'python3';
    const scriptPath = path.join(__dirname, '../yolo_detector.py');
    
    // Build arguments
    const args = [
      scriptPath,
      '--input', inputPath,
      '--output', outputPath,
      '--original-name', originalName
    ];
    
    // Check if simulation mode is globally configured
    if (process.env.SIMULATION_MODE === 'true') {
      args.push('--simulate');
    }
    
    // Execute python script
    execFile(pythonCmd, args, async (error, stdout, stderr) => {
      // Clean up input file to save space (or keep it if you want, let's keep it but database refers to the processed image)
      if (error) {
        console.error('Python execution error:', error);
        console.error('Python Stderr:', stderr);
        // Fallback response if execution completely fails
        return res.status(500).json({ 
          message: 'Error executing CV detector script', 
          error: error.message, 
          stderr 
        });
      }
      
      try {
        const detectionResult = JSON.parse(stdout.trim());
        
        // Handle CV image loading / model errors reported in JSON
        if (detectionResult.error) {
          console.error('AI Detector script error:', detectionResult.error);
          // Delete uploaded temporary input file
          try { fs.unlinkSync(inputPath); } catch (_) {}
          return res.status(400).json({
            message: 'Image processing failed: ' + detectionResult.error
          });
        }
        
        let assignedWorkerId = worker_id ? parseInt(worker_id, 10) : null;
        if (isNaN(assignedWorkerId)) assignedWorkerId = null;
        
        // If worker_id is "auto" or empty, and worker was detected, pick a random active worker from the DB for demonstration, or keep it null
        if (!assignedWorkerId && detectionResult.worker_detected) {
          const [workers] = await pool.query('SELECT id FROM workers WHERE status = "active"');
          if (workers.length > 0) {
            // Pick a random worker from active workers to simulate identification
            const randomWorker = workers[Math.floor(Math.random() * workers.length)];
            assignedWorkerId = randomWorker.id;
          }
        }

        const isCompliant = detectionResult.is_compliant ? 1 : 0;
        const helmet = detectionResult.helmet_detected ? 1 : 0;
        const vest = detectionResult.vest_detected ? 1 : 0;
        const gloves = detectionResult.gloves_detected ? 1 : 0;
        const mask = detectionResult.mask_detected ? 1 : 0;
        
        const relativeOutputPath = '/uploads/' + outputFilename;

        // Save detection record in MySQL
        const [insertResult] = await pool.query(
          `INSERT INTO detections 
           (worker_id, image_path, helmet_detected, vest_detected, gloves_detected, mask_detected, is_compliant) 
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
          [assignedWorkerId, relativeOutputPath, helmet, vest, gloves, mask, isCompliant]
        );

        const detectionId = insertResult.insertId;

        // If non-compliant, trigger alert automatically
        let alert = null;
        if (!isCompliant && detectionResult.worker_detected) {
          const missingItems = [];
          if (!helmet) missingItems.push('Helmet');
          if (!vest) missingItems.push('Safety Vest');
          if (!gloves) missingItems.push('Gloves');
          if (!mask) missingItems.push('Mask');
          
          let violationType = 'Multiple Violations';
          if (missingItems.length === 1) {
            violationType = `Missing ${missingItems[0]}`;
          } else if (missingItems.length > 1) {
            violationType = `Missing ${missingItems.slice(0, -1).join(', ')} and ${missingItems[missingItems.length - 1]}`;
          }

          // Severity calculation
          let severity = 'low';
          if (!helmet || !vest) {
            severity = 'high'; // Helmet/Vest missing are high severity
          } else if (missingItems.length >= 2) {
            severity = 'medium';
          }

          const [alertResult] = await pool.query(
            `INSERT INTO alerts 
             (detection_id, worker_id, violation_type, severity, status) 
             VALUES (?, ?, ?, ?, ?)`,
            [detectionId, assignedWorkerId, violationType, severity, 'unresolved']
          );
          
          alert = {
            id: alertResult.insertId,
            detection_id: detectionId,
            worker_id: assignedWorkerId,
            violation_type: violationType,
            severity,
            status: 'unresolved'
          };
        }

        res.status(201).json({
          detection: {
            id: detectionId,
            worker_id: assignedWorkerId,
            image_path: relativeOutputPath,
            helmet_detected: !!helmet,
            vest_detected: !!vest,
            gloves_detected: !!gloves,
            mask_detected: !!mask,
            is_compliant: !!isCompliant,
            detections: detectionResult.detections
          },
          alert,
          message: isCompliant ? 'PPE Compliance OK' : 'PPE Compliance Violation Detected!'
        });
        
      } catch (parseError) {
        console.error('Failed to parse Python JSON output:', parseError);
        console.error('Python Stdout was:', stdout);
        res.status(500).json({ 
          message: 'Error parsing detector output', 
          stdout_preview: stdout.slice(0, 500) 
        });
      }
    });
    
  } catch (dbError) {
    console.error('Database insertion error:', dbError);
    res.status(500).json({ message: 'Internal database error' });
  }
});

module.exports = router;
