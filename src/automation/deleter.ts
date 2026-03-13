import { WAMessage, makeWASocket, proto, jidNormalizedUser } from '@whiskeysockets/baileys';
import { logger } from '../utils/logger';
import prisma from '../database';
import * as fs from 'fs';
import * as path from 'path';

// State Machine logic
export const handleMessageArrival = async (sessionId: string, msg: WAMessage, sock: ReturnType<typeof makeWASocket>, isHistorySync: boolean = false) => {
    const remoteJid = msg.key.remoteJid;
    if (!remoteJid || (!msg.message && !msg.key.id)) return { state: 'KEEP', deleteAt: null };

    const textContent = 
        msg.message?.conversation || 
        msg.message?.extendedTextMessage?.text || 
        '';

    // Safeguard for empty history messages
    if (!textContent && !msg.message?.protocolMessage && !msg.message?.imageMessage && !msg.message?.videoMessage && !msg.message?.audioMessage && !msg.message?.documentMessage && !msg.message?.stickerMessage) {
        return { state: 'KEEP', deleteAt: null };
    }

    const triggerRegex = /\uD83D\uDDD1\uFE0F?\s*\uD83D\uDD25\uFE0F?\s*\uD83D\uDDD1\uFE0F?/;
    const disableRegex = /\uD83D\uDDD1\uFE0F?\s*\uD83D\uDCA7\uFE0F?\s*\uD83D\uDDD1\uFE0F?/;
    const responseRegex = /\uD83D\uDE97\uD83D\uDDD1/; // 🚗🗑️
    const immediateRegex = /^\s*\uD83D\uDDD1\uFE0F?\s*$/; // Single 🗑️
    const settingsRegex = /^\s*\u2699\uFE0F?\s*$/; // Single ⚙️

    const isTrigger = triggerRegex.test(textContent);
    const isDisable = disableRegex.test(textContent);
    const isResponse = responseRegex.test(textContent);
    const isImmediate = immediateRegex.test(textContent);
    const isSettings = settingsRegex.test(textContent);
    
    const isTombstone = msg.message?.protocolMessage?.type === proto.Message.ProtocolMessage.Type.REVOKE;

    const msgTimestamp = typeof msg.messageTimestamp === 'number' 
        ? msg.messageTimestamp 
        : (msg.messageTimestamp as any)?.low || Math.floor(Date.now() / 1000);

    // 1. Check if auto-deletion is currently active in the DB for this chat
    const autoDel = await prisma.autoDeletion.findUnique({
        where: { sessionId_remoteJid: { sessionId, remoteJid } }
    });
    const isActive = autoDel?.isActive || false;
    const triggerTime = autoDel?.triggerTimestamp || 0;

    if (isTrigger) {
        if (!isActive || triggerTime === 0 || msgTimestamp < triggerTime) {
            await prisma.autoDeletion.upsert({
                where: { sessionId_remoteJid: { sessionId, remoteJid } },
                update: { isActive: true, triggerTimestamp: msgTimestamp },
                create: { sessionId, remoteJid, isActive: true, triggerTimestamp: msgTimestamp }
            });
            logger.info(`State Router: Auto-delete ACTIVATED at ${msgTimestamp} for ${remoteJid}`);
            if (!isHistorySync) {
                await sock.sendMessage(remoteJid, { text: '🚗🗑️' });
            }
        }
        return { state: 'START_TRIGGER', deleteAt: null };
    }

    if (isDisable) {
        await prisma.autoDeletion.upsert({
            where: { sessionId_remoteJid: { sessionId, remoteJid } },
            update: { isActive: false, triggerTimestamp: null },
            create: { sessionId, remoteJid, isActive: false, triggerTimestamp: null }
        });
        logger.info(`State Router: Auto-delete DISABLED for ${remoteJid}`);
        
        if (!isHistorySync) {
            // Cleanup existing start triggers
            await prisma.message.updateMany({
                where: { sessionId, remoteJid, deletionState: 'START_TRIGGER' },
                data: { deletionState: 'DELETE', deleteAt: msgTimestamp }
            });
        }
        return { state: 'STOP_TRIGGER', deleteAt: msgTimestamp }; 
    }

    if (isSettings) {
        if (!isHistorySync) {
            const token = Math.random().toString(36).substring(2, 15) + Math.random().toString(36).substring(2, 15);
            const myJid = jidNormalizedUser(sock.authState.creds.me!.id);
            const baseUrl = process.env.BASE_URL || 'http://localhost:4000';
            const setupUrl = `${baseUrl}/setup?token=${token}`;

            const msg1 = await sock.sendMessage(myJid, { 
                text: `🛠️ *Conversation Cleaner Settings*\n\nYour secure access link for session *${sessionId}* is ready. Use the link below to change your deletion preferences.`
            });

            const sentLinkMsg = await sock.sendMessage(myJid, { 
                text: setupUrl,
                linkPreview: { title: 'Conversation Cleaner Setup', description: 'Manage your auto-deletion settings', url: setupUrl }
            } as any);

            const msg3 = await sock.sendMessage(myJid, { text: `_This link is one-time use and expires in 15 minutes._` });

            await prisma.settingToken.create({
                data: {
                    token, sessionId, messageKey: [msg1?.key, sentLinkMsg?.key, msg3?.key].filter(Boolean) as any,
                    expiresAt: new Date(Date.now() + 15 * 60 * 1000)
                }
            });
            logger.info(`State Router: Generated Settings Link`);
        }
        return { state: 'SETTINGS_TRIGGER', deleteAt: msgTimestamp }; // Delete cogwheel immediately
    }

    if (isImmediate && isActive) {
        logger.info(`State Router: Immediate Clear Triggered`);
        if (!isHistorySync) {
             // Make all pending deletes happen NOW
             await prisma.message.updateMany({
                 where: { sessionId, remoteJid, deletionState: 'DELETE' },
                 data: { deleteAt: msgTimestamp }
             });
        }
        return { state: 'IMMEDIATE_TRIGGER', deleteAt: msgTimestamp };
    }

    if (isResponse) {
        return { state: 'KEEP', deleteAt: null }; 
    }

    // Normal message or tombstone
    if (isActive && triggerTime > 0 && msgTimestamp > triggerTime) {
        const session = await prisma.session.findUnique({
            where: { id: sessionId },
            select: { deleteAfterSentMs: true }
        });
        const fallbackMs = session?.deleteAfterSentMs || 1800000; // 30 mins
        
        let deleteAt = msgTimestamp + Math.floor(fallbackMs / 1000);
        
        if (isTombstone) {
            deleteAt = msgTimestamp;
        }

        return { state: 'DELETE', deleteAt };
    }

    return { state: 'KEEP', deleteAt: null };
};

export const handleMessageRead = async (sessionId: string, update: any) => {
    const { key, update: msgUpdate } = update;
    
    if (msgUpdate.status) {
        const isRead = [3, 4, 'READ', 'PLAYED'].includes(msgUpdate.status);
        if (isRead) {
            const dbMsg = await prisma.message.findFirst({
                where: { sessionId, messageId: key.id }
            });

            if (dbMsg && dbMsg.deletionState === 'DELETE' && !dbMsg.isDeleted) {
                const session = await prisma.session.findUnique({
                    where: { id: sessionId },
                    select: { deleteAfterReadMs: true }
                });
                const readMs = session?.deleteAfterReadMs || 300000; // 5 mins
                
                const nowEpoch = Math.floor(Date.now() / 1000);
                const newDeleteAt = nowEpoch + Math.floor(readMs / 1000);

                if (dbMsg.deleteAt === null || newDeleteAt < dbMsg.deleteAt) {
                    await prisma.message.update({
                        where: { id: dbMsg.id },
                        data: { deleteAt: newDeleteAt }
                    });
                    logger.info(`State Router: Updated TTL for read message ${key.id} to +${Math.floor(readMs/60000)}m`);
                }
            }
        }
    }
};

export const startTTLWorker = (activeSessions: Map<string, ReturnType<typeof makeWASocket>>) => {
    setInterval(async () => {
        try {
            const nowEpoch = Math.floor(Date.now() / 1000);
            
            const pendingDeletes = await prisma.message.findMany({
                where: {
                    isDeleted: false,
                    deleteAt: { lte: nowEpoch },
                    deletionState: { notIn: ['KEEP', 'DELETED', 'START_TRIGGER'] }
                },
                take: 10, // Process in small batches
                orderBy: { deleteAt: 'asc' }
            });

            if (pendingDeletes.length === 0) return;

            logger.info(`TTL Worker: Found ${pendingDeletes.length} messages to delete.`);

            for (const msgRecord of pendingDeletes) {
                const sock = activeSessions.get(msgRecord.sessionId);
                if (!sock) continue;

                const msg = msgRecord.rawJson as any;
                const key = msg.key as proto.IMessageKey;
                const messageTimestamp = msgRecord.timestamp;
                const state = msgRecord.deletionState;

                try {
                    const session = await prisma.session.findUnique({
                        where: { id: msgRecord.sessionId },
                        select: { deletionMode: true, deleteReceived: true }
                    });
                    const deletionMode = session?.deletionMode || 'EVERYONE';
                    const deleteReceived = session?.deleteReceived ?? true;

                    const isTombstone = msg.message?.protocolMessage?.type === proto.Message.ProtocolMessage.Type.REVOKE;

                    if (state === 'SETTINGS_TRIGGER') {
                        try {
                            if (key.fromMe || key.remoteJid?.includes(sock.authState.creds.me!.id.split(':')[0])) {
                                await sock.sendMessage(key.remoteJid!, { delete: key });
                                logger.info(`TTL Worker: Revoked settings trigger for everyone`);
                            } else {
                                await sock.chatModify({
                                    deleteForMe: { deleteMedia: false, key, timestamp: messageTimestamp }
                                }, key.remoteJid!);
                                logger.info(`TTL Worker: Deleted settings trigger locally`);
                            }
                        } catch (err) {
                            logger.warn({ err }, 'TTL Worker: Failed to revoke settings trigger, falling back to local delete');
                            await sock.chatModify({
                                deleteForMe: { deleteMedia: false, key, timestamp: messageTimestamp }
                            }, key.remoteJid!);
                            logger.info(`TTL Worker: Deleted settings trigger locally (fallback)`);
                        }
                    }
                    else if (key.fromMe) {
                        if (!isTombstone && deletionMode === 'EVERYONE' && state !== 'STOP_TRIGGER' && state !== 'IMMEDIATE_TRIGGER') {
                            await sock.sendMessage(key.remoteJid!, { delete: key });
                            logger.info(`TTL Worker: Revoked sent message ${key.id}`);
                        } else {
                            await sock.chatModify({
                                deleteForMe: { deleteMedia: false, key, timestamp: messageTimestamp }
                            }, key.remoteJid!);
                            logger.info(`TTL Worker: Deleted sent message ${key.id} locally`);
                        }
                    } else {
                        if (deleteReceived || isTombstone || state === 'STOP_TRIGGER' || state === 'IMMEDIATE_TRIGGER') {
                            await sock.chatModify({
                                deleteForMe: { deleteMedia: false, key, timestamp: messageTimestamp }
                            }, key.remoteJid!);
                            logger.info(`TTL Worker: Deleted received message ${key.id} locally`);
                        } else {
                            logger.info(`TTL Worker: Skipping received message ${key.id} (deleteReceived false)`);
                        }
                    }

                    await prisma.message.update({
                        where: { id: msgRecord.id },
                        data: { isDeleted: true, deletionState: 'DELETED' }
                    });

                    // Orphaned Media Cleanup
                    if (msgRecord.mimetype) {
                        try {
                            const extension = msgRecord.mimetype.split('/')[1]?.split(';')[0] || 'bin';
                            const cleanJid = msgRecord.remoteJid.replace(/[^a-zA-Z0-9]/g, '_');
                            const filePath = path.join(__dirname, '../../data/media', msgRecord.sessionId, cleanJid, `${msgRecord.messageId}.${extension}`);
                            await fs.promises.unlink(filePath);
                            logger.info(`TTL Worker: Cleaned up orphaned media ${filePath}`);
                        } catch (mediaErr) {
                            // File might not exist or already be deleted
                        }
                    }

                } catch (err) {
                    logger.error({ err }, `TTL Worker: Failed to delete message ${key.id}`);
                }
                
                await new Promise(resolve => setTimeout(resolve, 3000));
            }
        } catch (err) {
            logger.error({ err }, 'TTL Worker Error');
        }
    }, 10000); 
};

export const startSettingTokenExpiryWorker = (activeSessions: Map<string, any>) => {
    setInterval(async () => {
        try {
            const expiredTokens = await prisma.settingToken.findMany({
                where: {
                    used: false,
                    expiresAt: { lt: new Date() }
                }
            });

            for (const et of expiredTokens) {
                const sock = activeSessions.get(et.sessionId);
                if (sock && et.messageKey) {
                    const keys = Array.isArray(et.messageKey) ? et.messageKey : [et.messageKey];
                    for (const key of keys) {
                        if (!key) continue;
                        try {
                            await sock.chatModify({
                                deleteForMe: { deleteMedia: false, key: key as any, timestamp: Math.floor(Date.now() / 1000) }
                            }, (key as any).remoteJid!);
                            logger.info(`ExpiryWorker: Deleted expired URL message locally for ${et.sessionId}`);
                        } catch (err) {
                            logger.error({ err }, 'ExpiryWorker: Failed to delete expired URL message');
                        }
                    }
                }
                
                await prisma.settingToken.update({
                    where: { id: et.id },
                    data: { used: true }
                });
            }
        } catch (err) {
            logger.error({ err }, 'Error in SettingToken expiry worker');
        }
    }, 60000);
};
