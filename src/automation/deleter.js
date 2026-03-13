"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.handleMessageUpdateForDeletion = exports.handleMessageForDeletion = void 0;
const baileys_1 = require("@whiskeysockets/baileys");
const logger_1 = require("../utils/logger");
// Configuration
const TRIGGER_EMOJI = process.env.TRIGGER_EMOJI || '🔥';
const DELETE_AFTER_READ_MS = 5 * 60 * 1000; // 5 minutes
const DELETE_AFTER_SENT_MS = 60 * 60 * 1000; // 1 hour
// State: ChatJid -> true (if deletion is active)
const activeDeletions = new Map();
// Timer tracking: MessageKey -> NodeJS.Timeout
const deletionTimers = new Map();
const handleMessageForDeletion = async (sessionId, msg, sock) => {
    const remoteJid = msg.key.remoteJid;
    if (!remoteJid || !msg.message)
        return;
    // Extract text content safely
    const textContent = msg.message?.conversation ||
        msg.message?.extendedTextMessage?.text ||
        '';
    // Check for trigger emoji
    if (textContent.includes(TRIGGER_EMOJI)) {
        activeDeletions.set(remoteJid, true);
        logger_1.logger.info(`Started auto-deletion mode for chat ${remoteJid} on session ${sessionId}`);
    }
    // If deletion is active for this chat, schedule deletion
    if (activeDeletions.get(remoteJid)) {
        const msgKey = JSON.stringify(msg.key);
        // Schedule fallback deletion (1 hour after sent)
        // messageTimestamp is in seconds, converting to ms
        const sentTime = (typeof msg.messageTimestamp === 'number' ? msg.messageTimestamp : msg.messageTimestamp?.low) * 1000;
        const now = Date.now();
        const timeUntilHourDelete = Math.max(0, (sentTime + DELETE_AFTER_SENT_MS) - now);
        const fallbackTimer = setTimeout(() => {
            executeDeletion(sessionId, msg, sock);
        }, timeUntilHourDelete);
        deletionTimers.set(msgKey, fallbackTimer);
        logger_1.logger.debug(`Scheduled 1-hour fallback deletion for ${msg.key.id}`);
    }
};
exports.handleMessageForDeletion = handleMessageForDeletion;
const handleMessageUpdateForDeletion = async (sessionId, update, sock) => {
    const { key, update: msgUpdate } = update;
    const msgKeyStr = JSON.stringify(key);
    if (activeDeletions.get(key.remoteJid) && deletionTimers.has(msgKeyStr)) {
        // Status 3 typically means READ in Baileys
        if (msgUpdate.status === 3 || msgUpdate.status === 'READ') {
            logger_1.logger.info(`Message ${key.id} marked as read. Rescheduling deletion to 5 minutes.`);
            // Clear the 1-hour timer
            clearTimeout(deletionTimers.get(msgKeyStr));
            // Set the 5-minute timer
            const newTimer = setTimeout(() => {
                executeDeletion(sessionId, { key }, sock);
            }, DELETE_AFTER_READ_MS);
            deletionTimers.set(msgKeyStr, newTimer);
        }
    }
};
exports.handleMessageUpdateForDeletion = handleMessageUpdateForDeletion;
const executeDeletion = async (sessionId, msg, sock) => {
    const msgKeyStr = JSON.stringify(msg.key);
    try {
        await sock.sendMessage(msg.key.remoteJid, { delete: msg.key });
        logger_1.logger.info(`Successfully deleted message ${msg.key.id} in chat ${msg.key.remoteJid}`);
    }
    catch (err) {
        logger_1.logger.error({ err }, `Failed to delete message ${msg.key.id}`);
    }
    finally {
        // Clean up tracking
        deletionTimers.delete(msgKeyStr);
    }
};
//# sourceMappingURL=deleter.js.map