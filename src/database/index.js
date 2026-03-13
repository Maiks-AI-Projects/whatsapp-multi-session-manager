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
exports.ensureSession = exports.saveContact = exports.saveMessage = void 0;
const client_1 = require("@prisma/client");
const fs = __importStar(require("fs/promises"));
const path = __importStar(require("path"));
const logger_1 = require("../utils/logger");
const prisma = new client_1.PrismaClient();
const DATA_DIR = path.join(__dirname, '../../data');
const FALLBACK_DIR = path.join(DATA_DIR, 'fallback');
const ensureFallbackDir = async () => {
    try {
        await fs.mkdir(FALLBACK_DIR, { recursive: true });
    }
    catch (err) {
        logger_1.logger.error({ err }, 'Failed to create fallback directory');
    }
};
const saveMessage = async (sessionId, messageData) => {
    try {
        await prisma.message.create({
            data: messageData
        });
        logger_1.logger.debug(`Saved message ${messageData.messageId} to MySQL`);
    }
    catch (err) {
        logger_1.logger.warn({ err }, 'MySQL save failed, falling back to JSON logging');
        await saveToJSON('messages', sessionId, messageData);
    }
};
exports.saveMessage = saveMessage;
const saveContact = async (sessionId, contactData) => {
    try {
        await prisma.contact.upsert({
            where: {
                contactId_sessionId: {
                    contactId: contactData.contactId,
                    sessionId: contactData.sessionId
                }
            },
            update: {
                name: contactData.name,
                phone: contactData.phone,
                rawData: contactData.rawData
            },
            create: contactData
        });
        logger_1.logger.debug(`Saved/Updated contact ${contactData.contactId} to MySQL`);
    }
    catch (err) {
        logger_1.logger.warn({ err }, 'MySQL save failed, falling back to JSON logging');
        await saveToJSON('contacts', sessionId, contactData);
    }
};
exports.saveContact = saveContact;
const ensureSession = async (sessionId) => {
    try {
        await prisma.session.upsert({
            where: { id: sessionId },
            update: {},
            create: { id: sessionId }
        });
    }
    catch (err) {
        logger_1.logger.warn({ err }, 'Failed to ensure session in DB, relying on memory/local files');
    }
};
exports.ensureSession = ensureSession;
const saveToJSON = async (type, sessionId, data) => {
    await ensureFallbackDir();
    const filePath = path.join(FALLBACK_DIR, `${type}_${sessionId}.jsonl`);
    try {
        await fs.appendFile(filePath, JSON.stringify(data) + '\\n');
        logger_1.logger.info(`Appended to JSON fallback: ${filePath}`);
    }
    catch (err) {
        logger_1.logger.error({ err }, `Failed to write to JSON fallback: ${filePath}`);
    }
};
exports.default = prisma;
//# sourceMappingURL=index.js.map