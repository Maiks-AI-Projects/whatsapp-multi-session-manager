import makeWASocket, { 
    useMultiFileAuthState, 
    DisconnectReason, 
    Browsers,
    fetchLatestBaileysVersion,
    makeCacheableSignalKeyStore,
    downloadMediaMessage
} from '@whiskeysockets/baileys';
import { logger } from '../utils/logger';
import { saveMessage, saveContact, ensureSession, updateMessageStatus } from '../database';
import prisma from '../database';
import * as path from 'path';
import * as fs from 'fs';
import { pino } from 'pino';
import { handleMessageArrival, handleMessageRead } from '../automation/deleter';

const sessionsDir = path.join(__dirname, '../../sessions');
const mediaRootDir = path.join(__dirname, '../../data/media');

export const activeSessions = new Map<string, ReturnType<typeof makeWASocket>>();
export const qrCodes = new Map<string, string>(); // Store latest QR per session

const getSessionPath = (sessionId: string) => path.join(sessionsDir, sessionId);

const saveMedia = async (sessionId: string, msg: any) => {
    const message = msg.message;
    const mediaMsg = message?.imageMessage || message?.videoMessage || message?.audioMessage || message?.documentMessage || message?.stickerMessage;
    
    if (!mediaMsg) return null;

    try {
        const buffer = await downloadMediaMessage(msg, 'buffer', {}, { 
            logger: pino({ level: 'silent' }) as any
        } as any);

        const remoteJid = msg.key.remoteJid!.replace(/[^a-zA-Z0-9]/g, '_');
        const dir = path.join(mediaRootDir, sessionId, remoteJid);
        
        if (!fs.existsSync(dir)) {
            await fs.promises.mkdir(dir, { recursive: true });
        }

        const extension = mediaMsg.mimetype?.split('/')[1]?.split(';')[0] || 'bin';
        const fileName = `${msg.key.id}.${extension}`;
        const filePath = path.join(dir, fileName);
        
        await fs.promises.writeFile(filePath, buffer);
        logger.info(`Media saved: ${filePath}`);
        return filePath;
    } catch (err) {
        logger.error({ err }, 'Failed to download/save media');
        return null;
    }
};

export const createSession = async (sessionId: string) => {
    if (activeSessions.has(sessionId)) {
        logger.info(`Session ${sessionId} already active`);
        return;
    }

    try {
        await ensureSession(sessionId);
        
        const { state, saveCreds } = await useMultiFileAuthState(getSessionPath(sessionId));
        const { version, isLatest } = await fetchLatestBaileysVersion();
        
        logger.info(`using WA v${version.join('.')}, isLatest: ${isLatest}`);

        // Baileys requires its own pino logger instance for internal logs
        const baileysLogger = pino({ level: 'info' }) as any; 

        const sock = makeWASocket({
            version,
            logger: baileysLogger,
            printQRInTerminal: false,
            auth: {
                creds: state.creds,
                keys: makeCacheableSignalKeyStore(state.keys, baileysLogger),
            },
            browser: Browsers.ubuntu('Chrome'),
            generateHighQualityLinkPreview: true,
            syncFullHistory: true, // For deep history fetching
        });

        activeSessions.set(sessionId, sock);

        sock.ev.on('creds.update', saveCreds);

        sock.ev.on('connection.update', (update) => {
            const { connection, lastDisconnect, qr } = update;
            
            if (qr) {
                logger.info(`QR Code received for session ${sessionId}`);
                qrCodes.set(sessionId, qr);
            }

            if (connection === 'close') {
                const shouldReconnect = (lastDisconnect?.error as any)?.output?.statusCode !== DisconnectReason.loggedOut;
                logger.warn({ error: lastDisconnect?.error }, `Connection closed for session ${sessionId}, reconnecting: ${shouldReconnect}`);
                
                qrCodes.delete(sessionId);
                activeSessions.delete(sessionId);
                
                if (shouldReconnect) {
                    setTimeout(() => createSession(sessionId), 5000);
                } else {
                    logger.info(`Session ${sessionId} logged out, not reconnecting. Keeping files for viewer app.`);
                }
            } else if (connection === 'open') {
                logger.info(`Connection opened for session ${sessionId}`);
                qrCodes.delete(sessionId);
            }
        });

        sock.ev.on('messages.upsert', async ({ messages, type }) => {
            logger.info({ messages: messages.length, type }, `Received messages for session ${sessionId}`);
            // type === 'append' is used when syncing messages from primary device, so we treat it as live (isHistorySync = false) for trigger purposes.
            // Massive history syncs are handled by 'messaging-history.set' event instead.
            const isHistorySync = false;

            for (const msg of messages) {                if (!msg.message) continue;

                // Handle Media
                await saveMedia(sessionId, msg);

                // State Router
                const routing = await handleMessageArrival(sessionId, msg, sock, isHistorySync);

                const messageData: any = transformMessage(sessionId, msg);
                messageData.deletionState = routing.state;
                messageData.deleteAt = routing.deleteAt;

                await saveMessage(sessionId, messageData);
            }
        });

        sock.ev.on('messages.update', async (updates) => {
            for (const update of updates) {
                if (update.update.status) {
                    await updateMessageStatus(sessionId, update.key.id!, update.update.status as number);
                }
                await handleMessageRead(sessionId, update);
            }
        });

        sock.ev.on('messaging-history.set', async ({ chats, contacts, messages, isLatest }) => {
            logger.info(`Received history for session ${sessionId}. Chats: ${chats.length}, Contacts: ${contacts.length}, Messages: ${messages.length}`);
            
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
                    await prisma.contact.createMany({
                        data: contactsData,
                        skipDuplicates: true
                    });
                    logger.info(`Batch inserted ${contactsData.length} contacts for session ${sessionId}`);
                } catch (err) {
                    logger.warn({ err }, `Failed to batch insert contacts, falling back to individual inserts`);
                    for (const contactData of contactsData) {
                        await saveContact(sessionId, contactData);
                    }
                }
            }

            // Prepare and save messages in batch
            const validMessages = messages.filter(msg => msg.message);
            if (validMessages.length > 0) {
                const messagesData: any[] = [];
                
                // Process media and routing in parallel chunks to avoid blocking
                const chunkSize = 50;
                for (let i = 0; i < validMessages.length; i += chunkSize) {
                    const chunk = validMessages.slice(i, i + chunkSize);
                    await Promise.all(chunk.map(async (msg) => {
                        await saveMedia(sessionId, msg);
                        const routing = await handleMessageArrival(sessionId, msg, sock, true);
                        const messageData: any = transformMessage(sessionId, msg);
                        messageData.deletionState = routing.state;
                        messageData.deleteAt = routing.deleteAt;
                        messagesData.push(messageData);
                    }));
                }

                try {
                    await prisma.message.createMany({
                        data: messagesData,
                        skipDuplicates: true
                    });
                    logger.info(`Batch inserted ${messagesData.length} messages for session ${sessionId}`);
                } catch (err) {
                    logger.warn({ err }, `Failed to batch insert messages, falling back to individual inserts`);
                    for (const messageData of messagesData) {
                        await saveMessage(sessionId, messageData);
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
                await saveContact(sessionId, contactData);
            }
        });

        return sock;
    } catch (err) {
        logger.error({ err }, `Error starting session ${sessionId}`);
    }
};

const transformMessage = (sessionId: string, msg: any) => {
    const message = msg.message;
    const text = message?.conversation || message?.extendedTextMessage?.text || null;
    const caption = message?.imageMessage?.caption || message?.videoMessage?.caption || message?.documentMessage?.caption || null;
    
    // Media info
    const mediaMsg = message?.imageMessage || message?.videoMessage || message?.audioMessage || message?.documentMessage || message?.stickerMessage;
    const mimetype = mediaMsg?.mimetype || null;
    const fileLength = mediaMsg?.fileLength ? BigInt(mediaMsg.fileLength) : null;
    const mediaUrl = mediaMsg?.url || null;

    return {
        messageId: msg.key.id!,
        sessionId: sessionId,
        remoteJid: msg.key.remoteJid!,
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
            : (msg.messageTimestamp as any)?.low || Math.floor(Date.now() / 1000),
        messageC2STimestamp: typeof msg.messageC2STimestamp === 'number'
            ? msg.messageC2STimestamp
            : (msg.messageC2STimestamp as any)?.low || null,
        mimetype: mimetype,
        fileLength: fileLength,
        mediaUrl: mediaUrl,
        messageSecret: msg.messageSecret ? Buffer.from(msg.messageSecret).toString('base64') : null,
        originalSelfAuthorUserJidString: msg.originalSelfAuthorUserJidString || null,
        isMentionedInStatus: !!msg.isMentionedInStatus,
        rawJson: JSON.parse(JSON.stringify(msg)),
    };
};

export const deleteSession = (sessionId: string) => {

    const session = activeSessions.get(sessionId);

    if (session) {

        session.end(new Error('Manual session termination'));

    }

    activeSessions.delete(sessionId);

    qrCodes.delete(sessionId);

    logger.info(`Deactivated session ${sessionId} (kept files)`);

};
