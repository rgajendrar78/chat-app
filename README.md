# Chat Backend (PostgreSQL + Firebase Firestore)

A strict TypeScript Node.js chat backend storing users, chats, and membership in **PostgreSQL** and messages, read receipts, and last-seen tracking in **Firebase Firestore**.

## Tech Stack
- **Runtime**: Node.js + TypeScript (`strict: true`, `noUncheckedIndexedAccess: true`)
- **HTTP Framework**: Express 4 + Zod validation
- **Relational DB**: PostgreSQL (`pg`)
- **Message & Receipt Store**: Firebase Firestore (`firebase-admin`)
- **Testing**: Vitest + Supertest

---

## Data Model

### PostgreSQL (`sql/schema.sql`)
- `users (id, username, display_name, created_at)`
- `chats (id, type, name, direct_key, created_at, updated_at)` — `direct_key` is a sorted `minId:maxId` unique key ensuring idempotent 1:1 chat creation.
- `chat_members (chat_id, user_id, role, joined_at)`

### Firebase Firestore
- `chats/{chatId}/messages/{messageId}` — stores `{ id, chatId, senderId, text, createdAt, updatedAt, isEdited, isDeleted, readBy }`
- `chats/{chatId}/lastSeen/{userId}` — stores `{ userId, chatId, messageId, updatedAt }`

---

## Running Live (PostgreSQL + Firebase Firestore)

1. **Install dependencies**:
   ```bash
   npm install
   ```

2. **Create the PostgreSQL database**:
   In pgAdmin or SQL shell (`psql`), create the database:
   ```sql
   CREATE DATABASE chat_app;
   ```
   *(Tables in `sql/schema.sql` are created automatically on server startup.)*

3. **Get your Firebase Service Account JSON**:
   - Open Firebase Console → **Project Settings** → **Service accounts** → **Generate new private key**.
   - Save the downloaded file as `firebase-service-account.json` in the project root (it is already in `.gitignore`).
   - Ensure **Cloud Firestore** is enabled in your Firebase project.

4. **Configure `.env`**:
   Copy `.env.example` to `.env` and fill in your real credentials:
   ```env
   PORT=3000
   NODE_ENV=production
   USE_IN_MEMORY_STORES=false

   # Replace <your_password> with your actual PostgreSQL password.
   # URL-encode special characters in passwords (e.g. @ -> %40, # -> %23).
   DATABASE_URL=postgresql://postgres:<your_password>@localhost:5432/chat_app

   FIREBASE_SERVICE_ACCOUNT_PATH=./firebase-service-account.json
   FIREBASE_PROJECT_ID=your-firebase-project-id
   ```
   > **Note (Common Startup Error `28P01`)**: If you see `password authentication failed for user "postgres" (code: 28P01)`, it means `.env` is missing or `DATABASE_URL` still has a placeholder password that doesn't match your local PostgreSQL server. Update `DATABASE_URL` in `.env` with your real PostgreSQL password (or use `USE_IN_MEMORY_STORES=true` below).

   *(Alternatively, set `FIREBASE_SERVICE_ACCOUNT_JSON` with the raw JSON string, or `FIRESTORE_EMULATOR_HOST=localhost:8080` for the local Firestore emulator.)*

5. **Build and start**:
   ```bash
   npm run build
   npm start
   ```
   Or for development with auto-reload:
   ```bash
   npm run dev
   ```

---

## Running Without Live Credentials (In-Memory Dev Mode)

To test all HTTP endpoints locally without PostgreSQL or Firebase credentials, set `USE_IN_MEMORY_STORES=true`:

**PowerShell:**
```powershell
$env:USE_IN_MEMORY_STORES="true"
npm run dev
```

**Bash:**
```bash
USE_IN_MEMORY_STORES=true npm run dev
```

---

## Scripts
- `npm run dev` — Start development server with `tsx watch`
- `npm run build` — Compile TypeScript to `dist/`
- `npm start` — Run compiled server (`node dist/index.js`)
- `npm run typecheck` — Strict TypeScript check (`tsc --noEmit`)
- `npm test` — Run Vitest + Supertest suite

---

## API Endpoints

### Health & Users
- `GET /health` — Health check (`{ status: "ok" }`)
- `POST /user` — Create user (`{ id?, username, displayName }`)
- `GET /user/:userId` — Get user
- `GET /user/:userId/chats` — List user chats with `memberIds` from PostgreSQL

### Core Chat & Messaging
- `POST /chat/create` — Create or get 1:1 chat (`{ userAId, userBId }`) → `{ chatId, chat, created }`
- `POST /chat/:chatId/message/send` — Send message (`{ senderId, text }`)
- `GET /chat/:chatId/messages?limit=50` — List messages ordered by `createdAt` ascending
- `POST /chat/:chatId/message/:messageId/read` — Mark message read (`{ userId }`)
- `POST /chat/:chatId/lastseen` — Update last seen message (`{ userId, messageId }`)
- `GET /chat/:chatId/lastseen/:userId` — Get last seen message for user

### Bonus: Group Chats & Message Edit/Delete
- `POST /chat/group` — Create group chat (`{ name, creatorId, memberIds }`)
- `POST /chat/:chatId/members` — Add member (`{ requesterId, userId }`, admin only)
- `DELETE /chat/:chatId/members/:userId` — Remove member (`{ requesterId }`, admin or self)
- `PATCH /chat/:chatId/message/:messageId` — Edit message (`{ senderId, text }`, sender only)
- `DELETE /chat/:chatId/message/:messageId` — Soft-delete message (`{ senderId }`, sender only)

---

## Quick Live Test (`curl`)

```bash
# 1. Create two users
curl -X POST http://localhost:3000/user -H "Content-Type: application/json" \
  -d '{"id":"alice","username":"alice","displayName":"Alice"}'

curl -X POST http://localhost:3000/user -H "Content-Type: application/json" \
  -d '{"id":"bob","username":"bob","displayName":"Bob"}'

# 2. Create or get 1:1 chat
curl -X POST http://localhost:3000/chat/create -H "Content-Type: application/json" \
  -d '{"userAId":"alice","userBId":"bob"}'

# 3. Send message (replace <CHAT_ID>)
curl -X POST http://localhost:3000/chat/<CHAT_ID>/message/send -H "Content-Type: application/json" \
  -d '{"senderId":"alice","text":"Hello Bob!"}'

# 4. Get messages
curl "http://localhost:3000/chat/<CHAT_ID>/messages?limit=50"

# 5. Mark message read (replace <MESSAGE_ID>)
curl -X POST http://localhost:3000/chat/<CHAT_ID>/message/<MESSAGE_ID>/read -H "Content-Type: application/json" \
  -d '{"userId":"bob"}'

# 6. Update last seen
curl -X POST http://localhost:3000/chat/<CHAT_ID>/lastseen -H "Content-Type: application/json" \
  -d '{"userId":"bob","messageId":"<MESSAGE_ID>"}'

# 7. List user chats
curl http://localhost:3000/user/alice/chats
```
