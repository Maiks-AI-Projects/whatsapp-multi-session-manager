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
Object.defineProperty(exports, "__esModule", { value: true });
const server_1 = require("./server");
const logger_1 = require("./utils/logger");
const fs = __importStar(require("fs"));
const path = __importStar(require("path"));
const manager_1 = require("./whatsapp/manager");
const PORT = parseInt(process.env.PORT || '3000', 10);
const SESSIONS_DIR = path.join(__dirname, '../sessions');
const bootstrap = async () => {
    logger_1.logger.info('Starting WhatsApp Multi-Session Manager...');
    // Ensure directories exist
    if (!fs.existsSync(SESSIONS_DIR)) {
        fs.mkdirSync(SESSIONS_DIR, { recursive: true });
    }
    // Auto-start existing sessions
    try {
        const existingSessions = fs.readdirSync(SESSIONS_DIR, { withFileTypes: true })
            .filter(dirent => dirent.isDirectory())
            .map(dirent => dirent.name);
        logger_1.logger.info(`Found ${existingSessions.length} existing sessions. Booting them...`);
        for (const sessionId of existingSessions) {
            await (0, manager_1.createSession)(sessionId);
        }
    }
    catch (err) {
        logger_1.logger.error({ err }, 'Failed to read sessions directory');
    }
    (0, server_1.startServer)(PORT);
};
bootstrap().catch(err => {
    logger_1.logger.error({ err }, 'Unhandled error during bootstrap');
    process.exit(1);
});
//# sourceMappingURL=index.js.map