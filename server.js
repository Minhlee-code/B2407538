require('dotenv').config();
const express = require('express');
const http = require('http');
const { WebSocketServer } = require('ws');
const mysql = require('mysql2/promise');
const mqtt = require('mqtt');
const DEVICES = require('./devices');

const HTTP_PORT = process.env.HTTP_PORT || 3000;
const WS_PORT = process.env.WS_PORT || 8080;
const MAX_POWER_LIMIT = parseInt(process.env.MAX_POWER_LIMIT) || 2000;
const ELECTRIC_PRICE_PER_KWH = parseInt(process.env.ELECTRIC_PRICE_PER_KWH) || 2100;
const MQTT_BROKER = process.env.MQTT_BROKER || 'mqtt://test.mosquitto.org';
const MQTT_PREFIX = process.env.MQTT_TOPIC_PREFIX || 'smart-home';
const MQTT_ENABLED = process.env.MQTT_ENABLED === 'true';

const db = mysql.createPool({
    host: process.env.DB_HOST || 'localhost',
    port: process.env.DB_PORT || 3306,
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASSWORD || '',
    database: process.env.DB_NAME || 'smart_energy_monitor',
    waitForConnections: true,
    connectionLimit: 10,
    charset: 'utf8mb4'
});

const app = express();
app.use(express.json());
app.use(express.static('public'));

let mqttClient = null;
const deviceStates = {};

if (MQTT_ENABLED) {
    mqttClient = mqtt.connect(MQTT_BROKER);
    mqttClient.on('connect', () => {
        console.log(`[MQTT] Connected to ${MQTT_BROKER}`);
        mqttClient.subscribe(`${MQTT_PREFIX}/+/reading`);
        mqttClient.subscribe(`${MQTT_PREFIX}/+/command`);
    });
    mqttClient.on('message', async (topic, payload) => {
        try {
            const parts = topic.split('/');
            const deviceId = parts[1];
            const msgType = parts[2];
            if (msgType === 'reading') {
                const data = JSON.parse(payload.toString());
                const now = new Date();
                const power = data.power || 0;
                const voltage = data.voltage || 220;
                const current = +(power / voltage).toFixed(2);
                const cost = Math.round((data.energy || 0) * ELECTRIC_PRICE_PER_KWH);
                await db.query(
                    'INSERT INTO energy_readings (device_id, voltage, current_amp, power, energy_consumed, cost, recorded_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
                    [deviceId, voltage, current, power, data.energy || 0, cost, formatMysql(now)]
                );
                if (!deviceStates[deviceId]) deviceStates[deviceId] = { power: 0, energy: 0 };
                deviceStates[deviceId].power = power;
                deviceStates[deviceId].energy = data.energy || 0;
                if (power > MAX_POWER_LIMIT) {
                    const msg = `QUÁ TẢI (MQTT): "${getName(deviceId)}" đang ${power}W!`;
                    db.query('INSERT INTO alerts (device_id, alert_type, message, power_value) VALUES (?, ?, ?, ?)',
                        [deviceId, 'overload', msg, power]).catch(() => {});
                    broadcastAlert(deviceId, msg, power);
                }
                broadcastMQTTUpdate(deviceId, data);
            }
        } catch (err) { console.error('[MQTT] Parse error:', err.message); }
    });
    mqttClient.on('error', (err) => console.error('[MQTT] Error:', err.message));
}

function broadcastMQTTUpdate(deviceId, data) {
    const payload = {
        type: 'mqtt_update',
        device_id: deviceId,
        device_name: getName(deviceId),
        power: data.power,
        voltage: data.voltage,
        energy: data.energy,
        recorded_at: new Date().toISOString()
    };
    wss.clients.forEach(c => { if (c.readyState === 1) c.send(JSON.stringify(payload)); });
}

function broadcastAlert(deviceId, message, power) {
    const payload = { type: 'alert', device_id: deviceId, message, power, timestamp: new Date().toISOString() };
    wss.clients.forEach(c => { if (c.readyState === 1) c.send(JSON.stringify(payload)); });
}

app.get('/api/devices', async (req, res) => {
    try {
        const [rows] = await db.query('SELECT * FROM devices ORDER BY id');
        res.json(rows);
    } catch (err) { res.status(500).json({ error: err.message }); }
});

app.get('/api/readings/:deviceId', async (req, res) => {
    try {
        const { limit = 100, from, to } = req.query;
        let sql = 'SELECT * FROM energy_readings WHERE device_id = ?';
        const params = [req.params.deviceId];
        if (from) { sql += ' AND recorded_at >= ?'; params.push(from); }
        if (to) { sql += ' AND recorded_at <= ?'; params.push(to); }
        sql += ' ORDER BY id DESC LIMIT ?';
        params.push(parseInt(limit));
        const [rows] = await db.query(sql, params);
        res.json(rows);
    } catch (err) { res.status(500).json({ error: err.message }); }
});

app.get('/api/statistics/:deviceId', async (req, res) => {
    try {
        const { period = 'day' } = req.query;
        let groupBy, interval;
        if (period === 'day') { groupBy = "DATE_FORMAT(recorded_at, '%Y-%m-%d %H:00:00')"; interval = '24 HOUR'; }
        else if (period === 'week') { groupBy = "DATE(recorded_at)"; interval = '7 DAY'; }
        else { groupBy = "DATE_FORMAT(recorded_at, '%Y-%m-01')"; interval = '3 MONTH'; }

        const [rows] = await db.query(`
            SELECT ${groupBy} AS time_bucket,
                ROUND(AVG(power), 1) AS avg_power, MAX(power) AS max_power, MIN(power) AS min_power,
                ROUND(MAX(energy_consumed) - MIN(energy_consumed), 4) AS total_energy,
                MAX(cost) AS total_cost, COUNT(*) AS sample_count
            FROM energy_readings WHERE device_id = ? AND recorded_at >= DATE_SUB(NOW(), INTERVAL ${interval})
            GROUP BY time_bucket ORDER BY time_bucket
        `, [req.params.deviceId]);
        res.json(rows);
    } catch (err) { res.status(500).json({ error: err.message }); }
});

app.get('/api/alerts', async (req, res) => {
    try {
        const [rows] = await db.query(
            'SELECT * FROM alerts ORDER BY created_at DESC LIMIT ?', [parseInt(req.query.limit || 50)]
        );
        res.json(rows);
    } catch (err) { res.status(500).json({ error: err.message }); }
});

app.get('/api/dashboard', async (req, res) => {
    try {
        const [devices] = await db.query('SELECT * FROM devices WHERE is_active = TRUE');
        const deviceStats = [];
        for (const device of devices) {
            const [latest] = await db.query(
                'SELECT * FROM energy_readings WHERE device_id = ? ORDER BY id DESC LIMIT 1', [device.device_id]
            );
            deviceStats.push({ ...device, latest_reading: latest[0] || null });
        }
        let totalEnergy = 0, totalCost = 0;
        deviceStats.forEach(d => {
            if (d.latest_reading) { totalEnergy += d.latest_reading.energy_consumed || 0; totalCost += d.latest_reading.cost || 0; }
        });
        const [alertCount] = await db.query('SELECT COUNT(*) AS count FROM alerts WHERE is_read = FALSE');
        res.json({ devices: deviceStats, total_cost: totalCost, total_energy: parseFloat(totalEnergy.toFixed(2)), unread_alerts: alertCount[0]?.count || 0 });
    } catch (err) { res.status(500).json({ error: err.message }); }
});

app.get('/api/mqtt-status', (req, res) => {
    res.json({
        enabled: MQTT_ENABLED,
        broker: MQTT_BROKER,
        connected: mqttClient ? mqttClient.connected : false,
        prefix: MQTT_PREFIX
    });
});

app.post('/api/subscribe', (req, res) => {
    const { endpoint, keys } = req.body;
    if (endpoint) {
        console.log('[Notification] New subscription:', endpoint);
        res.json({ ok: true });
    } else {
        res.status(400).json({ error: 'Missing endpoint' });
    }
});

const httpServer = http.createServer(app);
httpServer.listen(HTTP_PORT, () => console.log(`HTTP: http://localhost:${HTTP_PORT}`));

const wss = new WebSocketServer({ port: WS_PORT });
console.log(`WebSocket: port ${WS_PORT}`);
console.log(`MQTT: ${MQTT_ENABLED ? `enabled (${MQTT_BROKER})` : 'disabled'}`);

const DEVICE_NAME_MAP = Object.fromEntries(DEVICES.map(d => [d.device_id, d.device_name]));
const getName = id => DEVICE_NAME_MAP[id] || id;

function formatMysql(d) {
    return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')} ${String(d.getHours()).padStart(2,'0')}:${String(d.getMinutes()).padStart(2,'0')}:${String(d.getSeconds()).padStart(2,'0')}`;
}

const PROFILES = {
    dishwasher:     { base: [30, 200],   spike: [1500, 2200], sc: 0.08 },
    furnace_1:      { base: [50, 300],   spike: [2000, 2800], sc: 0.10 },
    furnace_2:      { base: [40, 250],   spike: [1800, 2600], sc: 0.10 },
    home_office:    { base: [20, 80],    spike: [150, 300],   sc: 0.05 },
    fridge:         { base: [80, 150],   spike: [160, 200],   sc: 0.15 },
    wine_cellar:    { base: [30, 80],    spike: [100, 140],   sc: 0.05 },
    garage_door:    { base: [2, 5],      spike: [200, 400],   sc: 0.03 },
    kitchen_12:     { base: [5, 30],     spike: [800, 1400],  sc: 0.06 },
    kitchen_14:     { base: [5, 25],     spike: [700, 1200],  sc: 0.06 },
    kitchen_38:     { base: [5, 20],     spike: [500, 1000],  sc: 0.05 },
    barn:           { base: [10, 60],    spike: [200, 500],   sc: 0.04 },
    well:           { base: [5, 15],     spike: [500, 1200],  sc: 0.07 },
    microwave:      { base: [3, 10],     spike: [800, 1100],  sc: 0.08 },
    living_room:    { base: [20, 100],   spike: [150, 400],   sc: 0.06 },
    living_room_ac: { base: [800, 1500], spike: [2400, 2800], sc: 0.12 },
    bedroom_ac:     { base: [600, 1200], spike: [2100, 2500], sc: 0.10 },
    washing_machine:{ base: [300, 800],  spike: [2100, 2500], sc: 0.10 },
    light:          { base: [15, 50],    spike: [60, 80],     sc: 0.02 },
    fan:            { base: [40, 80],    spike: [100, 150],   sc: 0.03 },
};

const states = {};
for (const [id, p] of Object.entries(PROFILES)) {
    states[id] = { energy: 50 + Math.random() * 200, power: (p.base[0] + p.base[1]) / 2 };
}

const startTime = Date.now();
const cooldown = {};

setInterval(async () => {
    try {
        const now = new Date();
        const uptime = Date.now() - startTime;
        let totalPower = 0;
        const batch = [];

        for (const [id, p] of Object.entries(PROFILES)) {
            const s = states[id];
            let power;

            const canOverload = uptime > 60000 && !cooldown[id];
            if (canOverload && Math.random() < 0.04) {
                power = MAX_POWER_LIMIT + 200 + Math.round(Math.random() * 1500);
                cooldown[id] = true;
                setTimeout(() => delete cooldown[id], 30000);
            } else if (Math.random() < p.sc) {
                power = Math.round(p.spike[0] + Math.random() * (p.spike[1] - p.spike[0]));
            } else {
                const delta = (p.base[1] - p.base[0]) * 0.3;
                power = Math.round(s.power + (Math.random() - 0.5) * delta);
                power = Math.max(p.base[0], Math.min(p.base[1], power));
            }
            s.power = power;

            const voltage = +(215 + Math.random() * 20).toFixed(1);
            const current = +(power / voltage).toFixed(2);
            s.energy += (power / 1000) * (3 / 3600);
            const energy = +s.energy.toFixed(4);
            const cost = Math.round(energy * ELECTRIC_PRICE_PER_KWH);
            totalPower += power;

            if (power > MAX_POWER_LIMIT) {
                const msg = `QUÁ TẢI: "${getName(id)}" đang ${power}W (ngưỡng: ${MAX_POWER_LIMIT}W)!`;
                db.query('INSERT INTO alerts (device_id, alert_type, message, power_value) VALUES (?, ?, ?, ?)',
                    [id, 'overload', msg, power]).catch(() => {});
                broadcastAlert(id, msg, power);
            }

            batch.push([id, voltage, current, power, energy, cost, formatMysql(now)]);
        }

        if (batch.length) {
            await db.query('INSERT INTO energy_readings (device_id, voltage, current_amp, power, energy_consumed, cost, recorded_at) VALUES ?', [batch]);
        }

        const devices = Object.entries(states).map(([id, s]) => ({
            device_id: id, device_name: getName(id), power: s.power,
            energy_consumed: +s.energy.toFixed(4), cost: Math.round(s.energy * ELECTRIC_PRICE_PER_KWH),
            recorded_at: now.toISOString(),
            alert: s.power > MAX_POWER_LIMIT ? `QUÁ TẢI: ${getName(id)} đang ${s.power}W!` : undefined
        }));

        const payload = { type: 'live_update', total_power: totalPower, devices, timestamp: now.toISOString() };
        wss.clients.forEach(c => { if (c.readyState === 1) c.send(JSON.stringify(payload)); });
    } catch (err) { console.error('[Sim]', err.message); }
}, 3000);
