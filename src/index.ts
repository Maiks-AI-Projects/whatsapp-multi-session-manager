import express from 'express';
import next from 'next';
import { logger } from './utils/logger';
import * as fs from 'fs';
import * as path from 'path';
import { createSession, activeSessions } from './whatsapp/manager';
import apiRouter from './api';
import { startSettingTokenExpiryWorker, startTTLWorker } from './automation/deleter';

// Global error handlers
process.on('uncaughtException', (err) => {
    logger.fatal({ err }, 'Uncaught Exception! Shutting down gracefully...');
    process.exit(1);
});

process.on('unhandledRejection', (reason, promise) => {
    logger.error({ reason, promise }, 'Unhandled Rejection at Promise');
});

const dev = process.env.NODE_ENV !== 'production';
const app = next({ dev });
const handle = app.getRequestHandler();

const PORT = parseInt(process.env.PORT || '4000', 10);
const SESSIONS_DIR = path.join(__dirname, '../sessions');

const bootstrap = async () => {
    logger.info('Starting WhatsApp Multi-Session Manager with Next.js...');
    
    // Ensure directories exist
    if (!fs.existsSync(SESSIONS_DIR)) {
        fs.mkdirSync(SESSIONS_DIR, { recursive: true });
    }

    await app.prepare();
    const server = express();
    server.use(express.json());

    // Use our API router
    server.use(apiRouter);

    // Auto-start existing sessions
    try {
        const existingSessions = fs.readdirSync(SESSIONS_DIR, { withFileTypes: true })
            .filter(dirent => dirent.isDirectory())
            .map(dirent => dirent.name);
        
        logger.info(`Found ${existingSessions.length} existing sessions. Booting them...`);
        for (const sessionId of existingSessions) {
            await createSession(sessionId);
        }

        // Start background workers
        startSettingTokenExpiryWorker(activeSessions);
        startTTLWorker(activeSessions);
    } catch (err) {
        logger.error({ err }, 'Failed to read sessions directory');
    }

    // Next.js handler
    server.use((req, res) => {
        return handle(req, res);
    });

    server.listen(PORT, (err?: any) => {
        if (err) throw err;
        logger.info(`> Ready on http://localhost:${PORT}`);
    });
};

bootstrap().catch(err => {
    logger.error({ err }, 'Unhandled error during bootstrap');
    process.exit(1);
});