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
exports.deleteSession = exports.createSession = exports.qrCodes = exports.activeSessions = void 0;
const baileys_1 = __importStar(require("@whiskeysockets/baileys"));
const logger_1 = require("../utils/logger");
const database_1 = require("../database");
const database_2 = __importDefault(require("../database"));
const path = __importStar(require("path"));
const fs = __importStar(require("fs"));
const pino_1 = require("pino");
const deleter_1 = require("../automation/deleter");
const sessionsDir = path.join(__dirname, '../../sessions');
const mediaRootDir = path.join(__dirname, '../../data/media');
exports.activeSessions = new Map();
exports.qrCodes = new Map(); // Store latest QR per session
const getSessionPath = (sessionId) => path.join(sessionsDir, sessionId);
const saveMedia = async (sessionId, msg) => {
    const message = msg.message;
    const mediaMsg = message?.imageMessage || message?.videoMessage || message?.audioMessage || message?.documentMessage || message?.stickerMessage;
    if (!mediaMsg)
        return null;
    try {
        const buffer = await (0, baileys_1.downloadMediaMessage)(msg, 'buffer', {}, {
            logger: (0, pino_1.pino)({ level: 'silent' })
        });
        const remoteJid = msg.key.remoteJid.replace(/[^a-zA-Z0-9]/g, '_');
        const dir = path.join(mediaRootDir, sessionId, remoteJid);
        if (!fs.existsSync(dir)) {
            await fs.promises.mkdir(dir, { recursive: true });
        }
        const extension = mediaMsg.mimetype?.split('/')[1]?.split(';')[0] || 'bin';
        const fileName = `${msg.key.id}.${extension}`;
        const filePath = path.join(dir, fileName);
        await fs.promises.writeFile(filePath, buffer);
        logger_1.logger.info(`Media saved: ${filePath}`);
        return filePath;
    }
    catch (err) {
        logger_1.logger.error({ err }, 'Failed to download/save media');
        return null;
    }
};
const createSession = async (sessionId) => {
    if (exports.activeSessions.has(sessionId)) {
        logger_1.logger.info(`Session ${sessionId} already active`);
        return;
    }
    try {
        await (0, database_1.ensureSession)(sessionId);
        const { state, saveCreds } = await (0, baileys_1.useMultiFileAuthState)(getSessionPath(sessionId));
        const { version, isLatest } = await (0, baileys_1.fetchLatestBaileysVersion)();
        logger_1.logger.info(`using WA v${version.join('.')}, isLatest: ${isLatest}`);
        // Baileys requires its own pino logger instance for internal logs
        const baileysLogger = (0, pino_1.pino)({ level: 'info' });
        const sock = (0, baileys_1.default)({
            version,
            logger: baileysLogger,
            printQRInTerminal: false,
            auth: {
                creds: state.creds,
                keys: (0, baileys_1.makeCacheableSignalKeyStore)(state.keys, baileysLogger),
            },
            browser: baileys_1.Browsers.ubuntu('Chrome'),
            generateHighQualityLinkPreview: true,
            syncFullHistory: true, // For deep history fetching
        });
        exports.activeSessions.set(sessionId, sock);
        sock.ev.on('creds.update', saveCreds);
        sock.ev.on('connection.update', (update) => {
            const { connection, lastDisconnect, qr } = update;
            if (qr) {
                logger_1.logger.info(`QR Code received for session ${sessionId}`);
                exports.qrCodes.set(sessionId, qr);
            }
            if (connection === 'close') {
                const shouldReconnect = lastDisconnect?.error?.output?.statusCode !== baileys_1.DisconnectReason.loggedOut;
                logger_1.logger.warn({ error: lastDisconnect?.error }, `Connection closed for session ${sessionId}, reconnecting: ${shouldReconnect}`);
                exports.qrCodes.delete(sessionId);
                exports.activeSessions.delete(sessionId);
                if (shouldReconnect) {
                    setTimeout(() => (0, exports.createSession)(sessionId), 5000);
                }
                else {
                    logger_1.logger.info(`Session ${sessionId} logged out, not reconnecting. Keeping files for viewer app.`);
                }
            }
            else if (connection === 'open') {
                logger_1.logger.info(`Connection opened for session ${sessionId}`);
                exports.qrCodes.delete(sessionId);
            }
        });
        sock.ev.on('messages.upsert', async ({ messages, type }) => {
            logger_1.logger.info({ messages: messages.length, type }, `Received messages for session ${sessionId}`);
            // type === 'append' is used when syncing messages from primary device, so we treat it as live (isHistorySync = false) for trigger purposes.
            // Massive history syncs are handled by 'messaging-history.set' event instead.
            const isHistorySync = false;
            for (const msg of messages) {
                if (!msg.message)
                    continue;
                // Handle Media
                await saveMedia(sessionId, msg);
                // State Router
                const routing = await (0, deleter_1.handleMessageArrival)(sessionId, msg, sock, isHistorySync);
                const messageData = transformMessage(sessionId, msg);
                messageData.deletionState = routing.state;
                messageData.deleteAt = routing.deleteAt;
                await (0, database_1.saveMessage)(sessionId, messageData);
            }
        });
        sock.ev.on('messages.update', async (updates) => {
            for (const update of updates) {
                if (update.update.status) {
                    await (0, database_1.updateMessageStatus)(sessionId, update.key.id, update.update.status);
                }
                await (0, deleter_1.handleMessageRead)(sessionId, update);
            }
        });
        sock.ev.on('messaging-history.set', async ({ chats, contacts, messages, isLatest }) => {
            logger_1.logger.info(`Received history for session ${sessionId}. Chats: ${chats.length}, Contacts: ${contacts.length}, Messages: ${messages.length}`);
            // Save contacts in batch
            if (contacts.length > 0) {
                const contactsData = contacts.map(contact => ({
                    contactId: contact.id,
                    sessionId: sessionId,
                    name: contact.name || contact.notify || null,
                    phone: contact.id.endsWith('@s.whatsapp.net') ? contact.id.split('@')[0] : null,
                    rawData: JSON.parse(JSON.stringify(contact))
                }));
                try {
                    await database_2.default.contact.createMany({
                        data: contactsData,
                        skipDuplicates: true
                    });
                    logger_1.logger.info(`Batch inserted ${contactsData.length} contacts for session ${sessionId}`);
                }
                catch (err) {
                    logger_1.logger.warn({ err }, `Failed to batch insert contacts, falling back to individual inserts`);
                    for (const contactData of contactsData) {
                        await (0, database_1.saveContact)(sessionId, contactData);
                    }
                }
            }
            // Prepare and save messages in batch
            const validMessages = messages.filter(msg => msg.message);
            if (validMessages.length > 0) {
                const messagesData = [];
                // Process media and routing in parallel chunks to avoid blocking
                const chunkSize = 50;
                for (let i = 0; i < validMessages.length; i += chunkSize) {
                    const chunk = validMessages.slice(i, i + chunkSize);
                    await Promise.all(chunk.map(async (msg) => {
                        await saveMedia(sessionId, msg);
                        const routing = await (0, deleter_1.handleMessageArrival)(sessionId, msg, sock, true);
                        const messageData = transformMessage(sessionId, msg);
                        messageData.deletionState = routing.state;
                        messageData.deleteAt = routing.deleteAt;
                        messagesData.push(messageData);
                    }));
                }
                try {
                    await database_2.default.message.createMany({
                        data: messagesData,
                        skipDuplicates: true
                    });
                    logger_1.logger.info(`Batch inserted ${messagesData.length} messages for session ${sessionId}`);
                }
                catch (err) {
                    logger_1.logger.warn({ err }, `Failed to batch insert messages, falling back to individual inserts`);
                    for (const messageData of messagesData) {
                        await (0, database_1.saveMessage)(sessionId, messageData);
                    }
                }
            }
        });
        sock.ev.on('contacts.upsert', async (contacts) => {
            for (const contact of contacts) {
                const contactData = {
                    contactId: contact.id,
                    sessionId: sessionId,
                    name: contact.name || contact.notify || null,
                    phone: contact.id.endsWith('@s.whatsapp.net') ? contact.id.split('@')[0] : null,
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
const transformMessage = (sessionId, msg) => {
    const message = msg.message;
    const text = message?.conversation || message?.extendedTextMessage?.text || null;
    const caption = message?.imageMessage?.caption || message?.videoMessage?.caption || message?.documentMessage?.caption || null;
    // Media info
    const mediaMsg = message?.imageMessage || message?.videoMessage || message?.audioMessage || message?.documentMessage || message?.stickerMessage;
    const mimetype = mediaMsg?.mimetype || null;
    const fileLength = mediaMsg?.fileLength ? BigInt(mediaMsg.fileLength) : null;
    const mediaUrl = mediaMsg?.url || null;
    return {
        messageId: msg.key.id,
        sessionId: sessionId,
        remoteJid: msg.key.remoteJid,
        fromMe: msg.key.fromMe || false,
        participant: msg.key.participant || null,
        pushName: msg.pushName || null,
        text: text,
        caption: caption,
        category: msg.category || null,
        status: typeof msg.status === 'number' ? msg.status : null,
        broadcast: !!msg.broadcast,
        timestamp: typeof msg.messageTimestamp === 'number'
            ? msg.messageTimestamp
            : msg.messageTimestamp?.low || Math.floor(Date.now() / 1000),
        messageC2STimestamp: typeof msg.messageC2STimestamp === 'number'
            ? msg.messageC2STimestamp
            : msg.messageC2STimestamp?.low || null,
        mimetype: mimetype,
        fileLength: fileLength,
        mediaUrl: mediaUrl,
        messageSecret: msg.messageSecret ? Buffer.from(msg.messageSecret).toString('base64') : null,
        originalSelfAuthorUserJidString: msg.originalSelfAuthorUserJidString || null,
        isMentionedInStatus: !!msg.isMentionedInStatus,
        rawJson: JSON.parse(JSON.stringify(msg)),
    };
};
const deleteSession = (sessionId) => {
    const session = exports.activeSessions.get(sessionId);
    if (session) {
        session.end(new Error('Manual session termination'));
    }
    exports.activeSessions.delete(sessionId);
    exports.qrCodes.delete(sessionId);
    logger_1.logger.info(`Deactivated session ${sessionId} (kept files)`);
};
exports.deleteSession = deleteSession;
