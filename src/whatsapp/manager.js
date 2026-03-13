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
exports.deleteSession = exports.createSession = exports.qrCodes = void 0;
const baileys_1 = __importStar(require("@whiskeysockets/baileys"));
const logger_1 = require("../utils/logger");
const database_1 = require("../database");
const path = __importStar(require("path"));
const fs = __importStar(require("fs"));
const pino_1 = require("pino");
const sessionsDir = path.join(__dirname, '../../sessions');
const activeSessions = new Map();
exports.qrCodes = new Map(); // Store latest QR per session
const getSessionPath = (sessionId) => path.join(sessionsDir, sessionId);
const createSession = async (sessionId) => {
    if (activeSessions.has(sessionId)) {
        logger_1.logger.info(`Session ${sessionId} already active`);
        return;
    }
    try {
        await (0, database_1.ensureSession)(sessionId);
        const { state, saveCreds } = await (0, baileys_1.useMultiFileAuthState)(getSessionPath(sessionId));
        const { version, isLatest } = await (0, baileys_1.fetchLatestBaileysVersion)();
        logger_1.logger.info(`using WA v${version.join('.')}, isLatest: ${isLatest}`);
        // Baileys requires its own pino logger instance for internal logs
        const baileysLogger = (0, pino_1.pino)({ level: 'trace' }); // Using trace as per High-Verbosity requirement
        const sock = (0, baileys_1.default)({
            version,
            logger: baileysLogger,
            printQRInTerminal: false,
            auth: {
                creds: state.creds,
                keys: (0, baileys_1.makeCacheableSignalKeyStore)(state.keys, baileysLogger),
            },
            browser: baileys_1.Browsers.macOS('Desktop'),
            generateHighQualityLinkPreview: true,
            syncFullHistory: true, // For deep history fetching
        });
        activeSessions.set(sessionId, sock);
        sock.ev.on('creds.update', saveCreds);
        sock.ev.on('connection.update', (update) => {
            const { connection, lastDisconnect, qr } = update;
            if (qr) {
                logger_1.logger.info(`QR Code received for session ${sessionId}`);
                exports.qrCodes.set(sessionId, qr);
            }
            if (connection === 'close') {
                const shouldReconnect = lastDisconnect?.error?.output?.statusCode !== baileys_1.DisconnectReason.loggedOut;
                logger_1.logger.warn(`Connection closed for session ${sessionId}, reconnecting: ${shouldReconnect}`, { error: lastDisconnect?.error });
                exports.qrCodes.delete(sessionId);
                activeSessions.delete(sessionId);
                if (shouldReconnect) {
                    setTimeout(() => (0, exports.createSession)(sessionId), 5000);
                }
                else {
                    logger_1.logger.info(`Session ${sessionId} logged out, not reconnecting.`);
                    fs.rmSync(getSessionPath(sessionId), { recursive: true, force: true });
                }
            }
            else if (connection === 'open') {
                logger_1.logger.info(`Connection opened for session ${sessionId}`);
                exports.qrCodes.delete(sessionId);
            }
        });
        sock.ev.on('messages.upsert', async ({ messages, type }) => {
            logger_1.logger.info({ messages: messages.length, type }, `Received messages for session ${sessionId}`);
            for (const msg of messages) {
                if (!msg.message)
                    continue;
                // Prepare message for DB
                const messageData = {
                    messageId: msg.key.id,
                    sessionId: sessionId,
                    remoteJid: msg.key.remoteJid,
                    fromMe: msg.key.fromMe || false,
                    timestamp: typeof msg.messageTimestamp === 'number'
                        ? msg.messageTimestamp
                        : msg.messageTimestamp?.low || Math.floor(Date.now() / 1000),
                    rawJson: JSON.parse(JSON.stringify(msg)), // Ensure it's plain JSON
                };
                await (0, database_1.saveMessage)(sessionId, messageData);
                // Trigger automation
                import('../automation/deleter').then(({ handleMessageForDeletion }) => {
                    handleMessageForDeletion(sessionId, msg, sock);
                }).catch(err => logger_1.logger.error({ err }, 'Failed to load deleter automation'));
            }
        });
        sock.ev.on('messages.update', async (updates) => {
            import('../automation/deleter').then(({ handleMessageUpdateForDeletion }) => {
                for (const update of updates) {
                    handleMessageUpdateForDeletion(sessionId, update, sock);
                }
            }).catch(err => logger_1.logger.error({ err }, 'Failed to load deleter automation for updates'));
        });
        sock.ev.on('messaging-history.set', async ({ chats, contacts, messages, isLatest }) => {
            logger_1.logger.info(`Received history for session ${sessionId}. Chats: ${chats.length}, Contacts: ${contacts.length}, Messages: ${messages.length}`);
            // Save contacts
            for (const contact of contacts) {
                const contactData = {
                    contactId: contact.id,
                    sessionId: sessionId,
                    name: contact.name || contact.notify || null,
                    phone: (0, baileys_1.isJidUser)(contact.id) ? contact.id.split('@')[0] : null,
                    rawData: JSON.parse(JSON.stringify(contact))
                };
                await (0, database_1.saveContact)(sessionId, contactData);
            }
            // Save messages
            for (const msg of messages) {
                if (!msg.message)
                    continue;
                const messageData = {
                    messageId: msg.key.id,
                    sessionId: sessionId,
                    remoteJid: msg.key.remoteJid,
                    fromMe: msg.key.fromMe || false,
                    timestamp: typeof msg.messageTimestamp === 'number'
                        ? msg.messageTimestamp
                        : msg.messageTimestamp?.low || Math.floor(Date.now() / 1000),
                    rawJson: JSON.parse(JSON.stringify(msg)),
                };
                await (0, database_1.saveMessage)(sessionId, messageData);
            }
        });
        sock.ev.on('contacts.upsert', async (contacts) => {
            for (const contact of contacts) {
                const contactData = {
                    contactId: contact.id,
                    sessionId: sessionId,
                    name: contact.name || contact.notify || null,
                    phone: (0, baileys_1.isJidUser)(contact.id) ? contact.id.split('@')[0] : null,
                    rawData: JSON.parse(JSON.stringify(contact))
                };
                await (0, database_1.saveContact)(sessionId, contactData);
            }
        });
        return sock;
    }
    catch (err) {
        logger_1.logger.error({ err }, `Error starting session ${sessionId}`);
    }
};
exports.createSession = createSession;
const deleteSession = (sessionId) => {
    const session = activeSessions.get(sessionId);
    if (session) {
        session.logout();
    }
    activeSessions.delete(sessionId);
    exports.qrCodes.delete(sessionId);
    fs.rmSync(getSessionPath(sessionId), { recursive: true, force: true });
    logger_1.logger.info(`Deleted session ${sessionId}`);
};
exports.deleteSession = deleteSession;
//# sourceMappingURL=manager.js.map