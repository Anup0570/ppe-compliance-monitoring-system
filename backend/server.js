const express = require('express');
const cors = require('cors');
const path = require('path');
const fs = require('fs');
require('dotenv').config();

const { connectDB } = require('./db');
const { router: authRouter } = require('./routes/auth');
const detectionsRouter = require('./routes/detections');
const alertsRouter = require('./routes/alerts');
const workersRouter = require('./routes/workers');
const statsRouter = require('./routes/stats');

const app = express();
const PORT = process.env.PORT || 5001;

// Middlewares
app.use(cors());
app.use(express.json());

// Ensure uploads directory exists
const uploadsDir = path.join(__dirname, 'uploads');
if (!fs.existsSync(uploadsDir)) {
  fs.mkdirSync(uploadsDir, { recursive: true });
}

// Serve processed and uploaded files
app.use('/uploads', express.static(uploadsDir));

// Route bindings
app.use('/api/auth', authRouter);
app.use('/api/detections', detectionsRouter);
app.use('/api/alerts', alertsRouter);
app.use('/api/workers', workersRouter);
app.use('/api/stats', statsRouter);

// Basic health check route
app.get('/api/health', (req, res) => {
  res.json({ status: 'OK', message: 'PPE Compliance Monitoring API is running' });
});

// Global error handler
app.use((err, req, res, next) => {
  console.error('Unhandled Error:', err.message);
  res.status(err.status || 500).json({
    message: err.message || 'Internal server error'
  });
});

// Initialize DB and boot Server
async function startServer() {
  try {
    await connectDB();
    app.listen(PORT, () => {
      console.log(`Server successfully started on port ${PORT}`);
      console.log(`Access the API at http://localhost:${PORT}`);
    });
  } catch (error) {
    console.error('Failed to start server due to database connection issue:', error.message);
    process.exit(1);
  }
}

startServer();
