import { PrismaClient } from '@prisma/client';
import * as fs from 'fs/promises';
import * as path from 'path';
import { logger } from '../utils/logger';

const globalForPrisma = globalThis as unknown as {
  prisma: PrismaClient | undefined;
};

const prisma = globalForPrisma.prisma ?? new PrismaClient();

if (process.env.NODE_ENV !== 'production') globalForPrisma.prisma = prisma;

const DATA_DIR = path.join(__dirname, '../../data');
const FALLBACK_DIR = path.join(DATA_DIR, 'fallback');

const ensureFallbackDir = async () => {
  try {
    await fs.mkdir(FALLBACK_DIR, { recursive: true });
  } catch (err) {
    logger.error({ err }, 'Failed to create fallback directory');
  }
};

export const saveMessage = async (sessionId: string, messageData: any) => {
  try {
    await prisma.message.create({
      data: messageData
    });
    logger.debug(`Saved message ${messageData.messageId} to MySQL`);
  } catch (err) {
    logger.warn({ err }, 'MySQL save failed, falling back to JSON logging');
    await saveToJSON('messages', sessionId, messageData);
  }
};

export const saveContact = async (sessionId: string, contactData: any) => {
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
    logger.debug(`Saved/Updated contact ${contactData.contactId} to MySQL`);
  } catch (err) {
    logger.warn({ err }, 'MySQL save failed, falling back to JSON logging');
    await saveToJSON('contacts', sessionId, contactData);
  }
};

export const ensureSession = async (sessionId: string) => {
  try {
    logger.info(`Ensuring session ${sessionId} exists in database...`);
    
    // Add a timeout to prevent hanging on DB connection
    const upsertPromise = prisma.session.upsert({
      where: { id: sessionId },
      update: {},
      create: { id: sessionId }
    });

    const timeoutPromise = new Promise((_, reject) => 
      setTimeout(() => reject(new Error('Database timeout')), 5000)
    );

    await Promise.race([upsertPromise, timeoutPromise]);
    logger.info(`Session ${sessionId} ensured in database.`);
  } catch (err) {
    logger.warn({ err }, `Failed to ensure session ${sessionId} in DB within timeout, relying on memory/local files`);
  }
};

const saveToJSON = async (type: 'messages' | 'contacts', sessionId: string, data: any) => {
  await ensureFallbackDir();
  const filePath = path.join(FALLBACK_DIR, `${type}_${sessionId}.jsonl`);
  try {
    await fs.appendFile(filePath, JSON.stringify(data) + '\\n');
    logger.info(`Appended to JSON fallback: ${filePath}`);
  } catch (err) {
    logger.error({ err }, `Failed to write to JSON fallback: ${filePath}`);
  }
};

export const deleteMessageFromDB = async (sessionId: string, messageId: string) => {
  try {
    // Strictly soft-delete: only update the flag, never use .delete()
    await prisma.message.updateMany({
      where: { sessionId, messageId },
      data: { isDeleted: true }
    });
    logger.debug(`Soft-deleted message ${messageId} in database.`);
  } catch (err) {
    logger.error({ err }, `Failed to soft-delete message ${messageId} in database.`);
  }
};

export const updateMessageStatus = async (sessionId: string, messageId: string, status: number) => {
  try {
    await prisma.message.updateMany({
      where: { sessionId, messageId },
      data: { status }
    });
    logger.debug(`Updated status for message ${messageId} to ${status}`);
  } catch (err) {
    logger.error({ err }, `Failed to update status for message ${messageId} in database.`);
  }
};

export const setAutoDeletion = async (sessionId: string, remoteJid: string, isActive: boolean, triggerTimestamp?: number) => {
  try {
    await prisma.autoDeletion.upsert({
      where: { sessionId_remoteJid: { sessionId, remoteJid } },
      update: { 
        isActive, 
        triggerTimestamp: isActive ? triggerTimestamp : null 
      },
      create: { 
        sessionId, 
        remoteJid, 
        isActive, 
        triggerTimestamp: isActive ? triggerTimestamp : null 
      }
    });
    logger.info(`Persistent auto-deletion set to ${isActive} (trigger: ${triggerTimestamp}) for chat ${remoteJid} on session ${sessionId}`);
  } catch (err) {
    logger.error({ err }, 'Failed to set persistent auto-deletion');
  }
};

export const getActiveAutoDeletions = async (sessionId: string) => {
  try {
    const list = await prisma.autoDeletion.findMany({
      where: { sessionId, isActive: true },
      select: {
        remoteJid: true,
        triggerTimestamp: true
      }
    });
    return list;
  } catch (err) {
    logger.error({ err }, 'Failed to fetch active auto-deletions');
    return [];
  }
};

export default prisma;
