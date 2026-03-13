"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const database_1 = __importDefault(require("./database"));
async function main() {
    console.log('--- AutoDeletion Status ---');
    const deletions = await database_1.default.autoDeletion.findMany();
    deletions.forEach(d => {
        console.log(`Session: ${d.sessionId} | JID: ${d.remoteJid} | Active: ${d.isActive} | TriggerTS: ${d.triggerTimestamp}`);
    });
    console.log('\n--- Recent Trigger/Disable Messages ---');
    const messages = await database_1.default.message.findMany({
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
    await database_1.default.$disconnect();
});
