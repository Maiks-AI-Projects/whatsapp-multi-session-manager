"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const client_1 = require("@prisma/client");
const prisma = new client_1.PrismaClient();
async function main() {
    console.log('--- AutoDeletion Status ---');
    const deletions = await prisma.autoDeletion.findMany();
    deletions.forEach(d => {
        console.log(`Session: ${d.sessionId} | JID: ${d.remoteJid} | Active: ${d.isActive} | TriggerTS: ${d.triggerTimestamp}`);
    });
    console.log('\n--- Recent Trigger/Disable Messages ---');
    const messages = await prisma.message.findMany({
        where: {
            OR: [
                { text: { contains: '🗑️' } },
                { text: { contains: '🔥' } },
                { text: { contains: '💧' } }
            ],
            isDeleted: false
        },
        orderBy: { timestamp: 'desc' },
        take: 10
    });
    messages.forEach(msg => {
        console.log(`[${new Date(msg.timestamp * 1000).toISOString()}] Session: ${msg.sessionId} | JID: ${msg.remoteJid} | Text: ${msg.text} | TS: ${msg.timestamp}`);
    });
}
main()
    .catch(e => console.error(e))
    .finally(async () => {
    await prisma.$disconnect();
});
