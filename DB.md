# Database Configuration & Schema Spec

## 🔌 Connection Details
- **Primary Database:** MySQL
- **Host:** `192.168.188.61` (External Networked Database)
- **Port:** `3306`
- **Database Name:** `whatsapp_manager`
- **User:** `whatsapp`
- **Password:** `Whatsapp_Manager_2026!`

## 📊 Core Schema Models (`prisma/schema.prisma`)

### 1. `Message`
The core of the State Machine architecture.
- **State Tracking:** Uses `deletionState` (String) to track the message's role (`KEEP`, `START_TRIGGER`, `STOP_TRIGGER`, `SETTINGS_TRIGGER`, `IMMEDIATE_TRIGGER`, `DELETE`, `DELETED`).
- **TTL Timing:** Uses `deleteAt` (Int?) as an epoch timestamp defining exactly when the background worker should remove the message from the phone.
- **Soft Deletion:** The `isDeleted` (Boolean) flag ensures messages are kept in the database for viewer apps even after being wiped from the user's phone.
- **Preservation:** `rawJson` (Json) stores the full, unmapped response from WhatsApp.

### 2. `Session`
Stores individual user preferences per connected device.
- **Settings:** Tracks `deletionMode` (EVERYONE or ME), `deleteReceived` (Boolean), and custom timings (`deleteAfterReadMs`, `deleteAfterSentMs`).

### 3. `AutoDeletion`
Maintains the active/inactive state of the conversation cleaner per chat.
- **Trigger Integrity:** Tracks `triggerTimestamp` to ensure the router knows exactly when auto-deletion began, preventing the accidental deletion of historical messages during startup syncs.

### 4. `SettingToken`
Manages the secure, ephemeral `⚙️` settings workflow.
- **Security:** Stores a one-time `token`, tracks its `used` status, and enforces an `expiresAt` deadline (15 minutes).
- **Cleanup:** Stores the `messageKey` of the URL sent to the user's self-chat, allowing the background worker to silently delete the link once it expires or is used.

### 5. `Contact` & `MasterContact`
- Maps JIDs to names and phone numbers, preserving the raw data payload.