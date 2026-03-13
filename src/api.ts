import express from 'express';
import { createSession, deleteSession, qrCodes, activeSessions } from './whatsapp/manager';
import { logger } from './utils/logger';
import prisma from './database';

const router = express.Router();

router.get('/api/sessions', async (req, res) => {
    const dbSessions = await prisma.session.findMany();
    
    // Only show sessions that are actually in memory (connected) OR have a QR code (pending)
    const activeIds = Array.from(new Set([...Array.from(activeSessions.keys()), ...Array.from(qrCodes.keys())]));
    
    const data = activeIds.map(id => {
        const isConnected = !!activeSessions.get(id)?.authState?.creds?.me?.id;
        const hasQR = qrCodes.has(id);
        const dbSession = dbSessions.find(s => s.id === id) as any;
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
        await prisma.session.update({
            where: { id },
            data: { deletionMode, deleteReceived, deleteAfterReadMs, deleteAfterSentMs }
        });
        res.json({ message: 'Preferences updated' });
    } catch (err: any) {
        res.status(500).json({ error: err.message });
    }
});

router.post('/api/sessions/:id', async (req, res) => {
    const sessionId = req.params.id;
    try {
        await createSession(sessionId);
        res.json({ message: `Session ${sessionId} created/started`, sessionId });
    } catch (err: any) {
        res.status(500).json({ error: err.message });
    }
});

router.get('/api/sessions/:id/qr', (req, res) => {
    const sessionId = req.params.id;
    const qr = qrCodes.get(sessionId);
    if (qr) {
        res.json({ qr });
    } else {
        res.status(404).json({ error: 'QR not found' });
    }
});

router.get('/api/sessions/:id/status', (req, res) => {
    const sessionId = req.params.id;
    const isConnected = !!activeSessions.get(sessionId)?.authState?.creds?.me?.id;
    res.json({ connected: isConnected });
});

router.delete('/api/sessions/:id', (req, res) => {
    const sessionId = req.params.id;
    deleteSession(sessionId);
    res.json({ message: `Session ${sessionId} deleted` });
});

router.get('/api/setup/verify', async (req, res) => {
    const { token } = req.query;
    if (!token) return res.status(400).json({ error: 'Token required' });

    const tokenRecord = await prisma.settingToken.findFirst({
        where: { 
            token: token as string,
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
    const { activeSessions } = await import('./whatsapp/manager');
    
    const tokenRecord = await prisma.settingToken.findFirst({
        where: { 
            token: token as string,
            used: false,
            expiresAt: { gt: new Date() }
        }
    });

    if (!tokenRecord) {
        return res.status(401).json({ error: 'Invalid or expired link' });
    }

    await prisma.$transaction([
        prisma.session.update({
            where: { id: tokenRecord.sessionId },
            data: { deletionMode, deleteReceived, deleteAfterReadMs, deleteAfterSentMs }
        }),
        prisma.settingToken.update({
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
                if (!key) continue;
                try {
                    await sock.chatModify({
                        deleteForMe: { deleteMedia: false, key: key as any, timestamp: Math.floor(Date.now() / 1000) }
                    }, (key as any).remoteJid!);
                    logger.info(`API: Deleted setup URL message locally for ${tokenRecord.sessionId}`);
                } catch (err) {
                    logger.error({ err }, 'Failed to delete setup URL message locally');
                }
            }
        }, 2000);
    }

    res.json({ message: 'Settings updated successfully' });
});

export default router;
