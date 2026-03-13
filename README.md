# WhatsApp Conversation Cleaner

## ⚠️ CRITICAL MANDATES
- **NEVER BLANKET KILL ALL NODE PROCESSES.** You are allowed to kill specific processes belonging to this project if necessary, but never use commands that target all node instances globally.
- **NEVER SHUT DOWN THE PLEX MEDIA SERVER** unless explicitly instructed by the user.

A highly robust Node.js (TypeScript) and Next.js application designed to manage multiple WhatsApp accounts, archive deep message history, and strictly automate message deletion based on emoji triggers, utilizing a deterministic State Machine and TTL architecture.

## 🚀 Core Technologies
- **Runtime:** Node.js (Latest LTS)
- **Language:** TypeScript (Fully typesafe)
- **WhatsApp Library:** `@whiskeysockets/baileys` (Multi-device support)
- **Frontend/UI:** Next.js (React) with Tailwind CSS v4
- **Database:** MySQL (Primary storage) with Prisma ORM
- **Automation:** Custom State Machine Router & TTL (Time-To-Live) Background Worker
- **Containerization:** Docker & Docker Compose (Standalone Cloudflare Tunnels)

## 🎯 Project Features & Architecture
1.  **Multi-Account Dashboard:** A Next.js web interface to seamlessly link multiple devices via QR codes and manage their individual settings.
2.  **State Machine & TTL Deletion:**
    - Incoming messages are passed through an "Intelligent Router" and assigned a `deletionState` (e.g., `KEEP`, `DELETE`, `START_TRIGGER`) and a precise `deleteAt` epoch timestamp.
    - A blind background worker scans the DB every 10 seconds for messages where `deleteAt < NOW` and safely deletes them locally using `deleteForMe`.
3.  **Strict Soft-Deletion:** Messages are NEVER hard-deleted from the MySQL database. They are only removed from the user's phone, while the DB record is updated with `isDeleted: true` and `deletionState: DELETED` to preserve the archive for external viewer apps.
4.  **Emoji-Triggered Automation:**
    *   `🗑️🔥🗑️` (Start): Activates auto-deletion. Future messages are tagged `DELETE`.
    *   `🗑️💧🗑️` (Stop): Deactivates auto-deletion and wipes existing trigger states.
    *   `🗑️` (Immediate): Instantly changes all pending TTLs to `NOW` for immediate cleanup.
    *   `⚙️` (Settings): Generates a secure, 15-minute one-time link sent privately to the user's self-chat ("You") to manage deletion timings and modes.
5.  **Customizable Timings:** Users can set custom "Read" (e.g., 5 mins) and "Fallback" (e.g., 30 mins) timers per session via the settings link.
6.  **Media Archival:** All images, videos, and documents are automatically downloaded and saved to `data/media/{sessionId}/{remoteJid}/`.

## 📁 Project Structure
```text
/
├── app/                  # Next.js Frontend UI (Dashboard & Setup forms)
├── src/
│   ├── index.ts          # Entry point (Starts Express/Next.js & Workers)
│   ├── api.ts            # REST API endpoints for session & settings control
│   ├── whatsapp/         # Baileys session management (`manager.ts`)
│   ├── database/         # Database interaction layer
│   ├── automation/       # State Router & TTL Worker logic (`deleter.ts`)
│   └── utils/            # Logging (`logger.ts`) and Localization (`i18n.ts`)
├── prisma/               # Database schema (`schema.prisma`)
├── sessions/             # Local storage for Baileys auth states
├── data/                 # Directory for Media and JSON fallback logs
├── docker-compose.yml    # App container definition
└── package.json
```