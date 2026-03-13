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
const next_1 = __importDefault(require("next"));
const logger_1 = require("./utils/logger");
const fs = __importStar(require("fs"));
const path = __importStar(require("path"));
const manager_1 = require("./whatsapp/manager");
const api_1 = __importDefault(require("./api"));
const deleter_1 = require("./automation/deleter");
// Global error handlers
process.on('uncaughtException', (err) => {
    logger_1.logger.fatal({ err }, 'Uncaught Exception! Shutting down gracefully...');
    process.exit(1);
});
process.on('unhandledRejection', (reason, promise) => {
    logger_1.logger.error({ reason, promise }, 'Unhandled Rejection at Promise');
});
const dev = process.env.NODE_ENV !== 'production';
const app = (0, next_1.default)({ dev });
const handle = app.getRequestHandler();
const PORT = parseInt(process.env.PORT || '4000', 10);
const SESSIONS_DIR = path.join(__dirname, '../sessions');
const bootstrap = async () => {
    logger_1.logger.info('Starting WhatsApp Multi-Session Manager with Next.js...');
    // Ensure directories exist
    if (!fs.existsSync(SESSIONS_DIR)) {
        fs.mkdirSync(SESSIONS_DIR, { recursive: true });
    }
    await app.prepare();
    const server = (0, express_1.default)();
    server.use(express_1.default.json());
    // Use our API router
    server.use(api_1.default);
    // Auto-start existing sessions
    try {
        const existingSessions = fs.readdirSync(SESSIONS_DIR, { withFileTypes: true })
            .filter(dirent => dirent.isDirectory())
            .map(dirent => dirent.name);
        logger_1.logger.info(`Found ${existingSessions.length} existing sessions. Booting them...`);
        for (const sessionId of existingSessions) {
            await (0, manager_1.createSession)(sessionId);
        }
        // Start background workers
        (0, deleter_1.startSettingTokenExpiryWorker)(manager_1.activeSessions);
        (0, deleter_1.startTTLWorker)(manager_1.activeSessions);
    }
    catch (err) {
        logger_1.logger.error({ err }, 'Failed to read sessions directory');
    }
    // Next.js handler
    server.use((req, res) => {
        return handle(req, res);
    });
    server.listen(PORT, (err) => {
        if (err)
            throw err;
        logger_1.logger.info(`> Ready on http://localhost:${PORT}`);
    });
};
bootstrap().catch(err => {
    logger_1.logger.error({ err }, 'Unhandled error during bootstrap');
    process.exit(1);
});
