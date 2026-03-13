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
    if (qr) {
        // Return HTML if requested by browser
        if (req.accepts('html')) {
            res.send(qrHTML(qr, sessionId));
        }
        else {
            res.json({ sessionId, qr });
        }
    }
    else {
        res.status(404).json({ error: 'QR code not found or session already connected/not started.' });
    }
});
app.delete('/sessions/:id', (req, res) => {
    const sessionId = req.params.id;
    (0, manager_1.deleteSession)(sessionId);
    res.json({ message: `Session ${sessionId} deleted` });
});
const startServer = (port) => {
    app.listen(port, () => {
        logger_1.logger.info(`Express server running on http://localhost:${port}`);
    });
};
exports.startServer = startServer;
//# sourceMappingURL=server.js.map