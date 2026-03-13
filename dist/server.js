"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.startServer = void 0;
const express_1 = __importDefault(require("express"));
const manager_1 = require("./whatsapp/manager");
const logger_1 = require("./utils/logger");
const app = (0, express_1.default)();
app.use(express_1.default.json());
app.get('/', (req, res) => {
    const sessions = Array.from(new Set([...Array.from(manager_1.activeSessions.keys()), ...Array.from(manager_1.qrCodes.keys())]));
    let sessionList = sessions.map(id => {
        const isConnected = manager_1.activeSessions.get(id)?.authState?.creds?.me?.id;
        const hasQR = manager_1.qrCodes.has(id);
        const status = isConnected ? '<span style="color: green;">Connected</span>' : (hasQR ? '<span style="color: blue;">QR Ready</span>' : 'Connecting...');
        const qrLink = hasQR ? ` | <a href="/sessions/${id}/qr">View QR</a>` : (isConnected ? ` | <a href="/sessions/${id}/qr">Status</a>` : '');
        return `<li><strong>${id}</strong>: ${status}${qrLink}</li>`;
    }).join('');
    res.send(`
        <head><title>WA Manager</title><style>body{font-family:sans-serif;max-width:600px;margin:2rem auto;line-height:1.6;}</style></head>
        <h1>WhatsApp Multi-Session Manager</h1>
        <h3>Active Sessions:</h3>
        <ul>${sessionList || '<li>No active sessions</li>'}</ul>
        <hr>
        <button onclick="const sid='session-'+Date.now(); fetch('/sessions/'+sid, {method:'POST'}).then(()=>location.href='/sessions/'+sid+'/qr')" style="padding:10px 20px; background:#25D366; color:white; border:none; border-radius:5px; cursor:pointer; font-weight:bold;">+ Connect New Device</button>
        <p><small>Clicking the button will generate a new session and show you the QR code immediately.</small></p>
    `);
});
app.get('/sessions/:id/status', (req, res) => {
    const sessionId = req.params.id;
    const isConnected = !!manager_1.activeSessions.get(sessionId)?.authState?.creds?.me?.id;
    res.json({ connected: isConnected });
});
// HTML Template for QR code
const qrHTML = (qrData, sessionId) => `
<!DOCTYPE html>
<html>
<head>
    <title>QR Code - Session ${sessionId}</title>
    <script src="https://cdn.rawgit.com/davidshimjs/qrcodejs/gh-pages/qrcode.min.js"></script>
    <style>
        body { font-family: sans-serif; display: flex; flex-direction: column; align-items: center; justify-content: center; height: 100vh; background-color: #f0f2f5; }
        .container { background: white; padding: 2rem; border-radius: 12px; box-shadow: 0 4px 12px rgba(0,0,0,0.1); text-align: center; }
        #qrcode { margin: 20px auto; }
        p { color: #555; }
    </style>
</head>
<body>
    <div class="container">
        <h2>Scan to Link WhatsApp</h2>
        <p>Session ID: <strong>${sessionId}</strong></p>
        <div id="qrcode"></div>
        <p style="font-size: 0.9em; word-break: break-all; margin-top: 15px;">Raw Data: <code>${qrData}</code></p>
        <button onclick="window.location.reload()" style="margin-top: 20px; padding: 10px 20px; cursor: pointer;">Refresh QR</button>
    </div>
    <script>
        new QRCode(document.getElementById("qrcode"), {
            text: "${qrData}",
            width: 256,
            height: 256,
        });

        // Auto-refresh when connected
        setInterval(() => {
            fetch('/sessions/${sessionId}/status')
                .then(r => r.json())
                .then(data => {
                    if (data.connected) {
                        alert('WhatsApp Linked Successfully!');
                        location.href = '/';
                    }
                });
        }, 3000);
    </script>
</body>
</html>
`;
app.post('/sessions/:id', async (req, res) => {
    const sessionId = req.params.id;
    try {
        await (0, manager_1.createSession)(sessionId);
        res.json({ message: `Session ${sessionId} created/started`, sessionId });
    }
    catch (err) {
        res.status(500).json({ error: err.message });
    }
});
app.get('/sessions/:id/qr', (req, res) => {
    const sessionId = req.params.id;
    const qr = manager_1.qrCodes.get(sessionId);
    const isConnected = manager_1.activeSessions.get(sessionId)?.authState?.creds?.me?.id;
    if (qr) {
        // Return HTML if requested by browser
        if (req.accepts('html')) {
            res.send(qrHTML(qr, sessionId));
        }
        else {
            res.json({ sessionId, qr });
        }
    }
    else if (isConnected) {
        res.send(`
            <h1>Session ${sessionId}</h1>
            <p style="color: green; font-weight: bold;">CONNECTED</p>
            <p>Ready to process messages.</p>
            <a href="/">Back to Home</a>
        `);
    }
    else {
        res.status(404).send(`
            <h1>Session ${sessionId}</h1>
            <p style="color: orange;">QR code not found or session not started.</p>
            <p>If you just created it, please wait a few seconds and refresh.</p>
            <a href="/">Back to Home</a>
        `);
    }
});
app.delete('/sessions/:id', (req, res) => {
    const sessionId = req.params.id;
    (0, manager_1.deleteSession)(sessionId);
    res.json({ message: `Session ${sessionId} deleted` });
});
const startServer = (port) => {
    app.listen(port, '0.0.0.0', () => {
        logger_1.logger.info(`Express server running on port ${port} and accessible from all interfaces.`);
    });
};
exports.startServer = startServer;
