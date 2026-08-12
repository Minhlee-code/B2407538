const mysql = require('mysql2/promise');
require('dotenv').config();
const DEVICES = require('./devices');

async function setupDatabase() {
    const conn = await mysql.createConnection({
        host: process.env.DB_HOST || 'localhost',
        port: process.env.DB_PORT || 3306,
        user: process.env.DB_USER || 'root',
        password: process.env.DB_PASSWORD || ''
    });


    await conn.query(`CREATE DATABASE IF NOT EXISTS ${process.env.DB_NAME || 'smart_energy_monitor'} CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);
    await conn.query(`USE ${process.env.DB_NAME || 'smart_energy_monitor'}`);

    await conn.query(`
        CREATE TABLE IF NOT EXISTS devices (
            id INT AUTO_INCREMENT PRIMARY KEY,
            device_id VARCHAR(50) UNIQUE NOT NULL,
            device_name VARCHAR(100) NOT NULL,
            device_type VARCHAR(50) DEFAULT 'unknown',
            max_power INT DEFAULT 2000,
            location VARCHAR(100) DEFAULT '',
            is_active BOOLEAN DEFAULT TRUE,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
    `);

    await conn.query(`
        CREATE TABLE IF NOT EXISTS energy_readings (
            id BIGINT AUTO_INCREMENT PRIMARY KEY,
            device_id VARCHAR(50) NOT NULL,
            voltage DOUBLE DEFAULT 0,
            current_amp DOUBLE DEFAULT 0,
            power INT DEFAULT 0,
            energy_consumed DOUBLE DEFAULT 0,
            cost INT DEFAULT 0,
            recorded_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            INDEX idx_device_id (device_id),
            INDEX idx_recorded_at (recorded_at),
            FOREIGN KEY (device_id) REFERENCES devices(device_id) ON DELETE CASCADE
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
    `);

    await conn.query(`
        CREATE TABLE IF NOT EXISTS alerts (
            id INT AUTO_INCREMENT PRIMARY KEY,
            device_id VARCHAR(50) NOT NULL,
            alert_type VARCHAR(50) NOT NULL,
            message TEXT NOT NULL,
            power_value INT DEFAULT 0,
            is_read BOOLEAN DEFAULT FALSE,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            INDEX idx_device_id (device_id),
            FOREIGN KEY (device_id) REFERENCES devices(device_id) ON DELETE CASCADE
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
    `);
    for (const d of DEVICES) {
        await conn.query(`
            INSERT IGNORE INTO devices (device_id, device_name, device_type, max_power, location)
            VALUES (?, ?, ?, ?, ?)
        `, [d.device_id, d.device_name, d.device_type, d.max_power, d.location]);
    }

    console.log('Database setup completed successfully!');
    await conn.end();
}

setupDatabase().catch(err => {
    console.error('Database setup failed:', err.message);
    process.exit(1);
});
