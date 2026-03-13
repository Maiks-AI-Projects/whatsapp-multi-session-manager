# WhatsApp Conversation Cleaner - Internal Context

## ⚠️ CRITICAL MANDATES
- **NEVER BLANKET KILL ALL NODE PROCESSES.** You are allowed to kill specific processes belonging to this project if necessary, but commands like `pkill node` or `killall node` are strictly forbidden.
- **NEVER SHUT DOWN THE PLEX MEDIA SERVER** unless explicitly instructed by the user.

## 🚀 Architectural Overview

The application operates as a localized privacy tool and archival gateway. It features a Next.js UI for session management and a robust backend powered by `@whiskeysockets/baileys` and Prisma. 

### The State Machine & TTL Paradigm
To prevent catastrophic mass-deletions (especially during `syncFullHistory` events), the app separates message *reception* from message *deletion*.
1. **Intelligent Router (`handleMessageArrival`):** Evaluates incoming text against specific regex triggers. It updates the DB's `AutoDeletion` state and assigns a `deletionState` and `deleteAt` (TTL timestamp) to the `Message` record. It NEVER calls `sock.chatModify` directly for deletions.
2. **TTL Worker (`startTTLWorker`):** A blind loop running every 10 seconds. It queries Prisma for `deleteAt < NOW` and `deletionState = DELETE`. It exclusively uses `sock.chatModify({ deleteForMe: ... })` (or `delete` for EVERYONE) to remove the message from the phone, then marks the DB record as `DELETED` and `isDeleted = true`.

### Trigger Dictionary (`src/automation/deleter.ts`)
- **Start:** `🗑️🔥🗑️` -> Activates auto-delete for the chat. Sets `triggerTimestamp`.
- **Stop:** `🗑️💧🗑️` -> Deactivates auto-delete. Nullifies `triggerTimestamp`. Converts previous start triggers to `DELETE`.
- **Immediate:** `🗑️` -> Instantly changes `deleteAt` to `NOW` for all pending messages in that chat.
- **Settings:** `⚙️` -> Ephemeral action. Sends a private `sslip.io` or `myfritz.net` URL to the user's self-chat (`jidNormalizedUser`). The `⚙️` is locally deleted after 10s.

### Network & Infrastructure
- The application container (`whatsapp_app`) is isolated on the `br187` Docker network.
- Port `4000:4000` is mapped to the host to allow public webhooks and settings links to reach the Express/Next.js server.
- Cloudflare tunnels (`maiks.yt` and `mmc.onl`) are running as standalone containers on `br187`, independent of the app's `docker-compose.yml`.