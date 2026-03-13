import { PrismaClient } from '@prisma/client';
declare const prisma: PrismaClient<import("@prisma/client").Prisma.PrismaClientOptions, never, import("@prisma/client/runtime/library").DefaultArgs>;
export declare const saveMessage: (sessionId: string, messageData: any) => Promise<void>;
export declare const saveContact: (sessionId: string, contactData: any) => Promise<void>;
export declare const ensureSession: (sessionId: string) => Promise<void>;
export default prisma;
//# sourceMappingURL=index.d.ts.map