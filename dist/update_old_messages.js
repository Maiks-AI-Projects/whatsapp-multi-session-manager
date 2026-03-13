"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const database_1 = __importDefault(require("./database"));
const transformMessage = (msg) => {
    const message = msg.message;
    const text = message?.conversation || message?.extendedTextMessage?.text || null;
    const caption = message?.imageMessage?.caption || message?.videoMessage?.caption || message?.documentMessage?.caption || null;
    // Media info
    const mediaMsg = message?.imageMessage || message?.videoMessage || message?.audioMessage || message?.documentMessage || message?.stickerMessage;
    const mimetype = mediaMsg?.mimetype || null;
    const fileLength = mediaMsg?.fileLength ? BigInt(mediaMsg.fileLength) : null;
    const mediaUrl = mediaMsg?.url || null;
    return {
        participant: msg.key.participant || null,
        pushName: msg.pushName || null,
        text: text,
        caption: caption,
        category: msg.category || null,
        status: msg.status?.toString() || null,
        broadcast: !!msg.broadcast,
        messageC2STimestamp: typeof msg.messageC2STimestamp === 'number'
            ? msg.messageC2STimestamp
            : msg.messageC2STimestamp?.low || null,
        mimetype: mimetype,
        fileLength: fileLength,
        mediaUrl: mediaUrl,
        messageSecret: msg.messageSecret || null,
        originalSelfAuthorUserJidString: msg.originalSelfAuthorUserJidString || null,
        isMentionedInStatus: !!msg.isMentionedInStatus,
    };
};
async function main() {
    const messages = await database_1.default.message.findMany();
    console.log(`Updating ${messages.length} messages...`);
    for (const msg of messages) {
        const rawJson = msg.rawJson;
        const updates = transformMessage(rawJson);
        await database_1.default.message.update({
            where: { id: msg.id },
            data: updates
        });
    }
    console.log('Update complete.');
}
main()
    .catch((e) => {
    console.error(e);
    process.exit(1);
})
    .finally(async () => {
    await database_1.default.$disconnect();
});
