# WhatsApp Multi-Session Manager - Upgrade & Optimization Guide

This document outlines architectural, performance, and maintainability improvements for the application. The current 3/4-layer security model for message deletion (State Router -> TTL Assignment -> Worker Validation) is robust and has been intentionally preserved as-is to ensure maximum safety against accidental mass-deletions.

However, several other areas of the application are running on older paradigms or suboptimal implementations that should be upgraded.

## 1. Architectural Upgrades

### Migrate Away from Custom Express Server
**Current:** The application uses a custom Express server (`src/index.ts` / `src/api.ts`) to serve Next.js and host the Baileys WhatsApp connections. This is an anti-pattern in modern Next.js (App Router).
**Upgrade:** 
- Move all `/api/*` routes into Next.js App Router API Routes (`app/api/.../route.ts`).
- Decouple the WhatsApp Manager into a standalone background Node.js process (Microservice) or use a singleton pattern if keeping it inside Next.js. Keeping Baileys and Next.js in the same process often causes memory bloat and hot-reloading issues in development.

### Implement a Job Queue (BullMQ / Redis)
**Current:** The `startTTLWorker` and WhatsApp event listeners rely on basic `setInterval` and `setTimeout`. Deleting messages uses a `await new Promise(resolve => setTimeout(resolve, 3000))` which limits deletion throughput to a maximum of 20 messages per minute.
**Upgrade:**
- Use **BullMQ** to queue deletion jobs. This allows for controlled concurrency, retries on failure, and prevents the main event loop from being blocked by a massive backlog of immediate deletes.

## 2. Performance Optimizations

### Fix N+1 Database Queries (Batching)
**Current:** In `src/whatsapp/manager.ts`, when history is synced (`messaging-history.set`), the app loops through potentially thousands of messages and contacts, calling `await prisma.message.create()` and `await saveMedia()` individually.
**Upgrade:**
- Implement `prisma.message.createMany()` and `prisma.contact.createMany()` to batch insert records.
- Pre-calculate state routing for the batch in memory, then execute a single database transaction. This will reduce history sync times from minutes to seconds.

### Asynchronous File System Operations
**Current:** Media is saved using `fs.writeFileSync(filePath, buffer)` inside `saveMedia`. Because Node.js is single-threaded, writing a 50MB video file synchronously will completely freeze the application, delaying message processing for all other active WhatsApp sessions.
**Upgrade:**
- Switch to `await fs.promises.writeFile(filePath, buffer)`.
- Stream the download from Baileys directly to the disk instead of loading the entire buffer into memory first, which will drastically reduce RAM usage.

### Orphaned Media Cleanup
**Current:** While messages are deleted from the database and WhatsApp, the downloaded files in `data/media` are never deleted, which will eventually exhaust server storage.
**Upgrade:**
- Add a cleanup step in the TTL Worker that unlinks the associated media file from the disk when a message is permanently deleted.

## 3. Codebase & Maintainability 

### Eliminate Hardcoded Values
**Current:** `const baseUrl = 'https://cleaner.mmc.onl';` is hardcoded directly into `src/automation/deleter.ts`.
**Upgrade:**
- Move this to `.env` as `NEXT_PUBLIC_APP_URL` or `BASE_URL`.

### Improve TypeScript Strictness
**Current:** The Baileys message objects and routing functions frequently fall back to `any` (e.g., `const msg: any`, `const messageData: any`).
**Upgrade:**
- Utilize Baileys exported types like `proto.IWebMessageInfo` and `proto.IMessage`.
- Create strict interfaces for the data being passed to Prisma to catch schema mismatches during compilation.

### Prisma Client Instantiation
**Current:** Re-importing Prisma without a global singleton check.
**Upgrade:**
- In development environments, Next.js frequently re-compiles backend files. Without a `globalThis.prisma` singleton, the app will exhaust the database connection pool. Ensure the Prisma client is instantiated using the recommended Next.js singleton pattern.

### Global Error Handling
**Current:** Workers have basic `catch (err)` blocks but uncaught exceptions in the Baileys library or Prisma can crash the entire Express process.
**Upgrade:**
- Implement `process.on('uncaughtException')` and `unhandledRejection` handlers to gracefully restart or log fatal errors.