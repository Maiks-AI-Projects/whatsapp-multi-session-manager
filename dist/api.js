"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = __importDefault(require("express"));
const manager_1 = require("./whatsapp/manager");
const logger_1 = require("./utils/logger");
const database_1 = __importDefault(require("./database"));
const router = express_1.default.Router();
router.get('/api/sessions', async (req, res) => {
    const dbSessions = await database_1.default.session.findMany();
    // Only show sessions that are actually in memory (connected) OR have a QR code (pending)
    const activeIds = Array.from(new Set([...Array.from(manager_1.activeSessions.keys()), ...Array.from(manager_1.qrCodes.keys())]));
    const data = activeIds.map(id => {
        const isConnected = !!manager_1.activeSessions.get(id)?.authState?.creds?.me?.id;
        const hasQR = manager_1.qrCodes.has(id);
        const dbSession = dbSessions.find(s => s.id === id);
        return {
            id,
            connected: isConnected,
            hasQR,
            deletionMode: dbSession?.deletionMode || 'EVERYONE',
            deleteReceived: dbSession?.deleteReceived ?? true,
            deleteAfterReadMs: dbSession?.deleteAfterReadMs ?? 300000,
            deleteAfterSentMs: dbSession?.deleteAfterSentMs ?? 1800000
        };
    });
    res.json(data);
});
router.patch('/api/sessions/:id', async (req, res) => {
    const { id } = req.params;
    const { deletionMode, deleteReceived, deleteAfterReadMs, deleteAfterSentMs } = req.body;
    try {
        await database_1.default.session.update({
            where: { id },
            data: { deletionMode, deleteReceived, deleteAfterReadMs, deleteAfterSentMs }
        });
        res.json({ message: 'Preferences updated' });
    }
    catch (err) {
        res.status(500).json({ error: err.message });
    }
});
router.post('/api/sessions/:id', async (req, res) => {
    const sessionId = req.params.id;
    try {
        await (0, manager_1.createSession)(sessionId);
        res.json({ message: `Session ${sessionId} created/started`, sessionId });
    }
    catch (err) {
        res.status(500).json({ error: err.message });
    }
});
router.get('/api/sessions/:id/qr', (req, res) => {
    const sessionId = req.params.id;
    const qr = manager_1.qrCodes.get(sessionId);
    if (qr) {
        res.json({ qr });
    }
    else {
        res.status(404).json({ error: 'QR not found' });
    }
});
router.get('/api/sessions/:id/status', (req, res) => {
    const sessionId = req.params.id;
    const isConnected = !!manager_1.activeSessions.get(sessionId)?.authState?.creds?.me?.id;
    res.json({ connected: isConnected });
});
router.delete('/api/sessions/:id', (req, res) => {
    const sessionId = req.params.id;
    (0, manager_1.deleteSession)(sessionId);
    res.json({ message: `Session ${sessionId} deleted` });
});
router.get('/api/setup/verify', async (req, res) => {
    const { token } = req.query;
    if (!token)
        return res.status(400).json({ error: 'Token required' });
    const tokenRecord = await database_1.default.settingToken.findFirst({
        where: {
            token: token,
            used: false,
            expiresAt: { gt: new Date() }
        },
        include: { session: true }
    });
    if (!tokenRecord) {
        return res.status(401).json({ error: 'Invalid or expired link' });
    }
    res.json({
        sessionId: tokenRecord.sessionId,
        deletionMode: tokenRecord.session.deletionMode,
        deleteReceived: tokenRecord.session.deleteReceived,
        deleteAfterReadMs: tokenRecord.session.deleteAfterReadMs,
        deleteAfterSentMs: tokenRecord.session.deleteAfterSentMs
    });
});
router.post('/api/setup/update', async (req, res) => {
    const { token, deletionMode, deleteReceived, deleteAfterReadMs, deleteAfterSentMs } = req.body;
    const { activeSessions } = await Promise.resolve().then(() => __importStar(require('./whatsapp/manager')));
    const tokenRecord = await database_1.default.settingToken.findFirst({
        where: {
            token: token,
            used: false,
            expiresAt: { gt: new Date() }
        }
    });
    if (!tokenRecord) {
        return res.status(401).json({ error: 'Invalid or expired link' });
    }
    await database_1.default.$transaction([
        database_1.default.session.update({
            where: { id: tokenRecord.sessionId },
            data: { deletionMode, deleteReceived, deleteAfterReadMs, deleteAfterSentMs }
        }),
        database_1.default.settingToken.update({
            where: { id: tokenRecord.id },
            data: { used: true }
        })
    ]);
    // Delete the URL message locally after setup is complete
    const sock = activeSessions.get(tokenRecord.sessionId);
    if (sock && tokenRecord.messageKey) {
        setTimeout(async () => {
            const keys = Array.isArray(tokenRecord.messageKey) ? tokenRecord.messageKey : [tokenRecord.messageKey];
            for (const key of keys) {
                if (!key)
                    continue;
                try {
                    await sock.chatModify({
                        deleteForMe: { deleteMedia: false, key: key, timestamp: Math.floor(Date.now() / 1000) }
                    }, key.remoteJid);
                    logger_1.logger.info(`API: Deleted setup URL message locally for ${tokenRecord.sessionId}`);
                }
                catch (err) {
                    logger_1.logger.error({ err }, 'Failed to delete setup URL message locally');
                }
            }
        }, 2000);
    }
    res.json({ message: 'Settings updated successfully' });
});
exports.default = router;
