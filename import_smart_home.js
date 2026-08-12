require('dotenv').config();
const fs = require('fs');
const readline = require('readline');
const mysql = require('mysql2/promise');
const DEVICES = require('./devices');

const CSV_FILE = 'HomeC.csv';
const BATCH_SIZE = 500;
const ELECTRIC_PRICE_PER_KWH = parseInt(process.env.ELECTRIC_PRICE_PER_KWH) || 2100;

async function main() {
    const db = await mysql.createPool({
        host: process.env.DB_HOST || 'localhost',
        port: process.env.DB_PORT || 3306,
        user: process.env.DB_USER || 'root',
        password: process.env.DB_PASSWORD || '',
        database: process.env.DB_NAME || 'smart_energy_monitor',
        charset: 'utf8mb4'
    });

    console.log('[1/3] Xóa dữ liệu cũ...');
    await db.query('DELETE FROM energy_readings');
    await db.query('DELETE FROM alerts');
    await db.query('DELETE FROM devices');

    console.log('[2/3] Tạo thiết bị...');
    for (const d of DEVICES) {
        await db.query(
            'INSERT INTO devices (device_id, device_name, device_type, max_power, location) VALUES (?, ?, ?, ?, ?)',
            [d.device_id, d.device_name, d.device_type, d.max_power, d.location]
        );
    }
    console.log(`  -> Đã tạo ${DEVICES.length} thiết bị`);

    console.log('[3/3] Đọc CSV và import...');

    // Tính toán offset: map data 2016 → 7 ngày gần nhất
    const now = new Date();
    const msPerDay = 24 * 60 * 60 * 1000;
    const KEEP_DAYS = 7;
    const csvStartTime = 1451624400 * 1000; // 2016-01-01
    const csvEndTime = csvStartTime + (503910 * 1000); // ~503K seconds later
    const csvDurationMs = csvEndTime - csvStartTime;
    const targetStartDate = new Date(now.getTime() - KEEP_DAYS * msPerDay);

    const CSV_DEVICES = DEVICES.filter(d => d.col !== null);

    const energyAccum = {};
    CSV_DEVICES.forEach(d => { energyAccum[d.device_id] = 0; });

    let importedRows = 0;
    let skippedRows = 0;
    let batch = [];

    const fileStream = fs.createReadStream(CSV_FILE, { encoding: 'utf-8' });
    const rl = readline.createInterface({ input: fileStream, crlfDelay: Infinity });

    let isFirstLine = true;
    let lineIndex = 0;

    for await (const line of rl) {
        if (isFirstLine) { isFirstLine = false; continue; }

        const parts = line.split(',');
        if (parts.length < 19) continue;

        const timeUnix = parseFloat(parts[0]);
        if (isNaN(timeUnix)) { skippedRows++; continue; }

        // Map timestamp
        const csvOffsetMs = (timeUnix * 1000) - csvStartTime;
        const ratio = csvOffsetMs / csvDurationMs;
        const mappedDate = new Date(targetStartDate.getTime() + ratio * KEEP_DAYS * msPerDay);
        const timestamp = formatMysql(mappedDate);

        // Voltage giả lập (215-235V)
        const voltage = 215 + Math.random() * 20;

        for (const d of DEVICES) {
            if (d.col === null) continue;
            const powerKw = parseFloat(parts[d.col]);
            if (isNaN(powerKw)) continue;

            const powerW = Math.round(powerKw * 1000);
            const current = parseFloat((powerKw * 1000 / voltage).toFixed(2));

            const energyKwh = powerKw / 60; // 1 phút = 1/60 giờ
            energyAccum[d.device_id] += energyKwh;
            const totalEnergy = parseFloat(energyAccum[d.device_id].toFixed(4));
            const cost = Math.round(totalEnergy * ELECTRIC_PRICE_PER_KWH);

            batch.push([d.device_id, voltage, current, powerW, totalEnergy, cost, timestamp]);
        }

        importedRows++;

        if (batch.length >= BATCH_SIZE * CSV_DEVICES.length) {
            await flushBatch(db, batch);
            batch = [];
            process.stdout.write(`\r  -> Đã import ${importedRows.toLocaleString()} dòng...`);
        }
    }

    if (batch.length > 0) {
        await flushBatch(db, batch);
    }

    console.log(`\n  -> Hoàn tất!`);
    console.log(`  -> Dòng CSV: ${importedRows.toLocaleString()} (bỏ qua: ${skippedRows})`);
    console.log(`  -> Tổng readings: ${(importedRows * CSV_DEVICES.length).toLocaleString()}`);
    console.log(`  -> ${CSV_DEVICES.length} thiết bị riêng biệt`);
    console.log(`  -> Phạm vi: ${KEEP_DAYS} ngày gần nhất`);

    await db.end();
}

async function flushBatch(db, batch) {
    if (batch.length === 0) return;
    const sql = 'INSERT INTO energy_readings (device_id, voltage, current_amp, power, energy_consumed, cost, recorded_at) VALUES ?';
    await db.query(sql, [batch]);
}

function formatMysql(date) {
    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, '0');
    const d = String(date.getDate()).padStart(2, '0');
    const h = String(date.getHours()).padStart(2, '0');
    const min = String(date.getMinutes()).padStart(2, '0');
    const s = String(date.getSeconds()).padStart(2, '0');
    return `${y}-${m}-${d} ${h}:${min}:${s}`;
}

main().catch(err => {
    console.error('Lỗi:', err.message);
    process.exit(1);
});
