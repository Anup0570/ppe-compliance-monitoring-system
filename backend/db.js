const mysql = require('mysql2/promise');
const fs = require('fs');
const path = require('path');
require('dotenv').config();

const dbConfig = {
  host: process.env.DB_HOST || '127.0.0.1',
  user: process.env.DB_USER || 'root',
  password: process.env.DB_PASSWORD || '',
  database: process.env.DB_NAME || 'ppe_monitoring',
  multipleStatements: true // Required to run the full schema script
};

let pool;

async function connectDB() {
  if (pool) return pool;

  try {
    // First, connect without a database to create it if it doesn't exist
    const tempConnection = await mysql.createConnection({
      host: dbConfig.host,
      user: dbConfig.user,
      password: dbConfig.password
    });
    
    await tempConnection.query(`CREATE DATABASE IF NOT EXISTS \`${dbConfig.database}\`;`);
    await tempConnection.end();

    // Now establish the connection pool with the database specified
    pool = mysql.createPool(dbConfig);
    console.log('Connected to MySQL database pool successfully.');

    // Initialize Schema
    await initSchema();

    return pool;
  } catch (error) {
    console.error('MySQL Connection Error:', error.message);
    console.error('Please ensure your MySQL server is running and configured correctly in backend/.env');
    throw error;
  }
}

async function initSchema() {
  try {
    const schemaPath = path.join(__dirname, 'schema.sql');
    if (fs.existsSync(schemaPath)) {
      const sql = fs.readFileSync(schemaPath, 'utf8');
      // Run the schema queries
      await pool.query(sql);
      console.log('Database schema verified/initialized successfully.');

      // Check if admin user exists, if not seed a default admin
      const [rows] = await pool.query('SELECT * FROM users WHERE username = ?', ['admin']);
      if (rows.length === 0) {
        const bcrypt = require('bcryptjs');
        const salt = await bcrypt.genSalt(10);
        const hashedPassword = await bcrypt.hash('admin123', salt);
        await pool.query(
          'INSERT INTO users (username, email, password_hash, role) VALUES (?, ?, ?, ?)',
          ['admin', 'admin@industrial.com', hashedPassword, 'admin']
        );
        console.log('Default admin seeded (username: admin, password: admin123).');
      }

      // Check if there are workers, if not seed some mock workers
      const [workerRows] = await pool.query('SELECT COUNT(*) as count FROM workers');
      if (workerRows[0].count === 0) {
        await pool.query(`
          INSERT INTO workers (name, employee_code, department, status) VALUES
          ('John Doe', 'EMP001', 'Assembly Line A', 'active'),
          ('Jane Smith', 'EMP002', 'Welding Shop', 'active'),
          ('Bob Johnson', 'EMP003', 'Chemical Storage', 'active'),
          ('Alice Brown', 'EMP004', 'Loading Dock', 'active')
        `);
        console.log('Mock workers seeded.');
      }
    }
  } catch (error) {
    console.error('Failed to initialize schema:', error.message);
  }
}

module.exports = {
  connectDB,
  getPool: () => {
    if (!pool) {
      throw new Error('Database pool has not been initialized. Call connectDB() first.');
    }
    return pool;
  }
};
