# SPECS.md - Technical Specification (v1.0 MVP Web)

Dokumen spesifikasi teknis lengkap untuk implementasi backend **Hono (Render)**, frontend **Next.js (Vercel)**, database **PostgreSQL (Supabase)**, dan cache **Redis (Upstash)**.

---

## 1. Struktur Folder Monorepo

```text
ai-group-chat/
├── package.json
├── pnpm-workspace.yaml
├── packages/
│   └── shared-contracts/
│       └── src/
│           ├── index.ts
│           ├── auth.schema.ts        # DTO Auth, Bootstrap, Error codes
│           ├── persona.schema.ts     # Struktur 5 Persona & Topic Affinity
│           ├── chat.schema.ts        # Message, PlaceCard, Reaction, SceneOutput
│           └── ws.schema.ts          # Event Client->Server & Server->Client
├── apps/
│   ├── api/
│   │   ├── Dockerfile                # Multi-stage Node 22 slim untuk Render
│   │   ├── prisma/
│   │   │   ├── schema.prisma
│   │   │   └── seed.ts               # Seed dev user & 5 default AI personas
│   │   └── src/
│   │       ├── index.ts              # Entry point + Fail-Fast Guard
│   │       ├── app.ts                # OpenAPIHono app + CORS + Error Handler
│   │       ├── config/
│   │       │   ├── env.ts            # Validasi env Zod
│   │       │   └── personas.ts       # Konfigurasi 5 persona default
│   │       ├── lib/
│   │       │   ├── prisma.ts
│   │       │   ├── redis.ts
│   │       │   ├── jwt.ts            # jose sign/verify
│   │       │   └── password.ts       # argon2id hash/verify
│   │       ├── middleware/
│   │       │   ├── auth.ts           # Pluggable Auth Middleware (3 mode)
│   │       │   └── rate-limit.ts     # Sliding window Redis rate limiter
│   │       ├── modules/
│   │       │   ├── auth/             # Routes & service auth + OAuth PKCE + WS ticket
│   │       │   ├── rooms/            # Bootstrap, room CRUD, message pagination
│   │       │   ├── places/           # Intent gate, Geohash cache, Google Places New
│   │       │   ├── orchestrator/     # Topic scorer, Prompt builder, Gemini caller, Turn runner
│   │       │   └── ws/               # @hono/node-ws gateway, connection map, heartbeat
│   └── web/
│       └── src/
│           ├── app/
│           │   ├── layout.tsx
│           │   ├── page.tsx          # Entry -> bootstrap check -> Auth or Chat
│           │   └── auth/callback/page.tsx # OAuth code exchange
│           ├── stores/
│           │   ├── auth.store.ts     # Access token in-memory + bootstrap state
│           │   └── chat.store.ts     # Messages, BubbleQueue, typing AI, reply target
│           ├── lib/
│           │   ├── api-client.ts     # Fetch wrapper + auto refresh token interceptor
│           │   └── ws-client.ts      # Native WS manager + reconnect + ticket fetch
│           └── components/chat/
│               ├── ChatShell.tsx     # 100dvh native container
│               ├── ChatHeader.tsx    # Group info + live multi-AI typing subtitle
│               ├── MessageList.tsx   # Grouped bubbles + smart auto-scroll + unread pill
│               ├── MessageBubble.tsx # Tail logic, quote preview, reactions, Maps card
│               ├── PlaceCard.tsx     # Rich Google Maps attachment card
│               ├── ChatComposer.tsx  # Auto-grow input + quote bar + location toggle
│               └── GroupInfoDrawer.tsx # 5 AI profiles, location status, account upgrade
```

---

## 2. Environment Variables

### `apps/api/.env.example`

```bash
APP_ENV=development                  # development | staging | production
PORT=8080
AUTH_MODE=dev_bypass                 # dev_bypass | guest | jwt
ALLOW_GUEST_UPGRADE=true
DEV_DEFAULT_USER_ID=00000000-0000-4000-8000-000000000001

# Database & Cache
DATABASE_URL="postgresql://user:pass@host:6543/postgres?pgbouncer=true"
DIRECT_URL="postgresql://user:pass@host:5432/postgres"
REDIS_URL="rediss://default:pass@upstash-host:6379"

# Security & CORS
JWT_SECRET="min-32-char-random-secret"
JWT_ACCESS_TTL_SEC=900               # 15 menit
REFRESH_TTL_GUEST_DAYS=14
REFRESH_TTL_REGISTERED_DAYS=30
CORS_ALLOWED_ORIGINS="http://localhost:3000,https://app.namadomain.com"
COOKIE_DOMAIN=""                     # Isi ".namadomain.com" jika pakai custom domain sama

# Google OAuth 2.0 (PKCE)
GOOGLE_CLIENT_ID=""
GOOGLE_CLIENT_SECRET=""
GOOGLE_REDIRECT_URI="https://api.namadomain.com/v1/auth/oauth/google/callback"
FRONTEND_AUTH_CALLBACK_URL="https://app.namadomain.com/auth/callback"

# AI & Places
GEMINI_API_KEY=""
GEMINI_MODEL="gemini-2.5-flash-lite"
GOOGLE_PLACES_API_KEY=""           # Opsional: jika kosong, fallback ke tautan pencarian Google Maps resmi
```

### `apps/web/.env.example`

```bash
NEXT_PUBLIC_API_BASE_URL="http://localhost:8080"
NEXT_PUBLIC_WS_BASE_URL="ws://localhost:8080"
```

---

## 3. Skema Database (`apps/api/prisma/schema.prisma`)

```prisma
generator client {
  provider = "prisma-client-js"
}

datasource db {
  provider  = "postgresql"
  url       = env("DATABASE_URL")
  directUrl = env("DIRECT_URL")
}

enum AccountType {
  dev
  guest
  registered
}

enum OAuthProvider {
  google
  apple
}

enum MessageSenderType {
  user
  ai
  system
}

enum MessageModality {
  chat
  voice_call
}

model User {
  id            String        @id @default(uuid()) @db.Uuid
  email         String?       @unique @db.VarChar(255)
  emailVerified Boolean       @default(false) @map("email_verified")
  passwordHash  String?       @map("password_hash")
  displayName   String        @map("display_name") @db.VarChar(80)
  avatarUrl     String?       @map("avatar_url")
  accountType   AccountType   @default(registered) @map("account_type")
  isActive      Boolean       @default(true) @map("is_active")
  createdAt     DateTime      @default(now()) @map("created_at")
  updatedAt     DateTime      @updatedAt @map("updated_at")

  oauthAccounts   OAuthAccount[]
  refreshSessions RefreshSession[]
  rooms           Room[]

  @@map("users")
}

model OAuthAccount {
  id             String        @id @default(uuid()) @db.Uuid
  userId         String        @map("user_id") @db.Uuid
  provider       OAuthProvider
  providerUserId String        @map("provider_user_id") @db.VarChar(255)
  createdAt      DateTime      @default(now()) @map("created_at")

  user User @relation(fields: [userId], references: [id], onDelete: Cascade)

  @@unique([provider, providerUserId])
  @@index([userId])
  @@map("oauth_accounts")
}

model RefreshSession {
  id        String    @id @default(uuid()) @db.Uuid
  userId    String    @map("user_id") @db.Uuid
  familyId  String    @map("family_id") @db.Uuid
  tokenHash String    @unique @map("token_hash") @db.Char(64)
  userAgent String?   @map("user_agent")
  ipAddress String?   @map("ip_address") @db.VarChar(64)
  expiresAt DateTime  @map("expires_at")
  revokedAt DateTime? @map("revoked_at")
  createdAt DateTime  @default(now()) @map("created_at")

  user User @relation(fields: [userId], references: [id], onDelete: Cascade)

  @@index([userId])
  @@index([familyId])
  @@map("refresh_sessions")
}

model Room {
  id            String   @id @default(uuid()) @db.Uuid
  userId        String   @map("user_id") @db.Uuid
  title         String   @default("Grup Tongkrongan") @db.VarChar(100)
  lastMessageAt DateTime @default(now()) @map("last_message_at")
  createdAt     DateTime @default(now()) @map("created_at")
  updatedAt     DateTime @updatedAt @map("updated_at")

  user            User            @relation(fields: [userId], references: [id], onDelete: Cascade)
  messages        Message[]
  memorySummaries MemorySummary[]

  @@index([userId])
  @@map("rooms")
}

model Message {
  id               String            @id @default(uuid()) @db.Uuid
  roomId           String            @map("room_id") @db.Uuid
  senderType       MessageSenderType @map("sender_type")
  senderId         String            @map("sender_id") @db.VarChar(64) // user UUID atau "ai_raka", dll.
  replyToMessageId String?           @map("reply_to_message_id") @db.Uuid
  modality         MessageModality   @default(chat)
  displayBubbles   Json              @map("display_bubbles") // string[] untuk render UI
  canonicalText    String            @map("canonical_text")  // teks utuh untuk memori & summary
  reactions        Json              @default("[]")          // Array<{ persona_id: string, emoji: string }>
  metadata         Json?             // { place_card?: PlaceCard, client_msg_id?: string, call_session_id?: string }
  createdAt        DateTime          @default(now()) @map("created_at")

  room    Room     @relation(fields: [roomId], references: [id], onDelete: Cascade)
  replyTo Message? @relation("MessageReplies", fields: [replyToMessageId], references: [id], onDelete: SetNull)
  replies Message[] @relation("MessageReplies")

  @@index([roomId, createdAt(sort: Desc)])
  @@map("messages")
}

model MemorySummary {
  id                String   @id @default(uuid()) @db.Uuid
  roomId            String   @map("room_id") @db.Uuid
  summaryText       String   @map("summary_text")
  userFactsJson     Json     @default("{}") @map("user_facts_json")
  coveredUntilMsgId String?  @map("covered_until_msg_id") @db.Uuid
  updatedAt         DateTime @updatedAt @map("updated_at")

  room Room @relation(fields: [roomId], references: [id], onDelete: Cascade)

  @@unique([roomId])
  @@map("memory_summaries")
}
```

---

## 4. Redis Key Schema & TTL

| Key Pattern | Tipe Data | TTL | Fungsi |
| --- | --- | --- | --- |
| `oauth:state:{state}` | JSON `{ codeVerifier, guestUserId? }` | 300 detik | Proteksi CSRF & PKCE Google OAuth |
| `oauth:exchange:{code}` | JSON `{ userId, familyId }` | 60 detik | One-time exchange code kembali ke Vercel |
| `ws:ticket:{ticket}` | String `userId` | 30 detik | Tiket sekali pakai handshake WS (`GETDEL`) |
| `rl:{bucket}:{identifier}` | Counter | 60-3600 detik | Rate limit endpoint Auth & Chat |
| `user:loc:{userId}` | JSON `{ lat, lng, geohash6, areaHint, updatedAt }` | 6 jam | Koordinat pasif user terakhir |
| `places:geo:{geohash6}:{category}` | JSON `PlaceItem[]` | 7 hari | Cache hasil Google Places API per area \~1km |
| `session:places:{roomId}` | JSON `Record<"p1".."p5", PlaceItem>` | 2 jam | Session Place Cache untuk Tahap 2 Maps Card |
| `room:turn:{roomId}` | String `turnWaveId` | 120 detik | ID gelombang giliran aktif; berubah saat user barge-in untuk membatalkan sisa bubble |

---

## 5. Kontrak API REST (v1)

Semua response dibungkus `{ "data": ... }` untuk sukses, atau `{ "error": { "code", "message", "request_id" } }` untuk gagal.

### 5.1 Auth & Bootstrap Endpoints

| Method | Path | Auth | Ringkasan |
| --- | --- | --- | --- |
| `GET` | `/v1/health` | Publik | Cek ping PostgreSQL & Redis; kembalikan `200 OK` |
| `GET` | `/v1/bootstrap` | Opsional | Kembalikan `auth_mode`, `features`, `user`, `default_room_id`, `personas[]` |
| `POST` | `/v1/auth/guest` | Publik | Buat user `guest` + auto-create 1 default room + issue tokens |
| `POST` | `/v1/auth/register` | Publik | Daftar `{ email, password, display_name }` + auto-create default room |
| `POST` | `/v1/auth/login` | Publik | Login `{ email, password }` (anti-enumerasi `401`) |
| `GET` | `/v1/auth/oauth/google` | Publik | Redirect ke Google OAuth + PKCE |
| `GET` | `/v1/auth/oauth/google/callback` | Publik | Callback Google -> redirect Vercel `?code=EXCHANGE_CODE` |
| `POST` | `/v1/auth/oauth/exchange` | Publik | Tukar `{ code }` menjadi `{ user, access_token, expires_in }` + Set-Cookie Refresh |
| `POST` | `/v1/auth/refresh` | Cookie / Body | Rotasi refresh token; deteksi reuse -> cabut `family_id` |
| `POST` | `/v1/auth/logout` | Bearer | Cabut sesi aktif (`?all_devices=true` opsional) |
| `POST` | `/v1/auth/claim-guest` | Bearer (Guest) | Ubah `guest` -> `registered` dalam DB transaction |
| `POST` | `/v1/auth/ws-ticket` | Bearer | Terbitkan `{ ticket, expires_in: 30 }` |

### 5.2 Chat & Location Endpoints

| Method | Path | Auth | Ringkasan |
| --- | --- | --- | --- |
| `GET` | `/v1/rooms/:roomId/messages` | Bearer | Cursor pagination `?cursor={msgId}&limit=30`, urut terbaru ke lama |
| `POST` | `/v1/location/sync` | Bearer | Simpan `{ lat, lng }` ke Redis `user:loc:{userId}` jika berpindah lebih dari 500m |
| `DELETE` | `/v1/location/sync` | Bearer | Hapus lokasi user dari Redis jika user mematikan izin lokasi |

---

## 6. Spesifikasi Native WebSocket (`/v1/ws`)

### 6.1 Handshake & Heartbeat

* Klien memanggil `POST /v1/auth/ws-ticket` (atau pada `AUTH_MODE=dev_bypass` tiket tetap diterbitkan untuk `DEV_DEFAULT_USER_ID`).
* Klien membuka koneksi: `wss://api.domain.com/v1/ws?ticket={ticket}&room_id={roomId}`.
* Server memvalidasi tiket lewat Redis `GETDEL`, memverifikasi kepemilikan `roomId`, lalu mendaftarkan socket.
* Heartbeat: Klien mengirim `{"type":"ping"}` tiap 25 detik; server membalas `{"type":"pong"}`. Koneksi tanpa aktivitas lebih dari 60 detik ditutup bersih.

### 6.2 Event Client ke Server

```json
// 1. User mengirim pesan chat
{
  "type": "message.send",
  "payload": {
    "client_msg_id": "tmp_1734612301",
    "text": "laper nih, makan apa ya yg enak deket sini",
    "reply_to_message_id": null
  }
}

// 2. Interupsi eksplisit (opsional; message.send juga otomatis memicu interupsi)
{
  "type": "turn.interrupt",
  "payload": {
    "wave_id": "wave_01JFX..."
  }
}
```

### 6.3 Event Server ke Client

```json
// 1. Konfirmasi pesan user tersimpan (untuk mengganti status optimistic UI)
{
  "type": "message.ack",
  "payload": {
    "client_msg_id": "tmp_1734612301",
    "message_id": "uuid-real-msg",
    "created_at": "2026-12-19T12:30:01.120Z"
  }
}

// 2. Indikator mengetik per AI (dipakai header & typing pill)
{
  "type": "ai.typing",
  "payload": {
    "wave_id": "wave_01JFX...",
    "speaker_id": "ai_bima",
    "is_typing": true
  }
}

// 3. Pengiriman satu bubble AI (atau pesan penuh jika 1 bubble)
{
  "type": "message.bubble",
  "payload": {
    "wave_id": "wave_01JFX...",
    "message_id": "uuid-ai-msg",
    "bubble_index": 0,
    "is_last_bubble": false,
    "speaker_id": "ai_bima",
    "reply_to_message_id": "uuid-real-msg",
    "text": "waduh sama lg laper nih",
    "place_card": null,
    "created_at": "2026-12-19T12:30:03.400Z"
  }
}

// 4. Contoh bubble terakhir dengan kartu Google Maps asli
{
  "type": "message.bubble",
  "payload": {
    "wave_id": "wave_01JFX...",
    "message_id": "uuid-ai-msg-2",
    "bubble_index": 0,
    "is_last_bubble": true,
    "speaker_id": "ai_bima",
    "reply_to_message_id": "uuid-user-confirm",
    "text": "nih langsung gas aja mumpung belom rame",
    "place_card": {
      "place_id": "p1",
      "name": "Sate Mang Ujang",
      "short_address": "Jl. Centex, Ciracas, Jakarta Timur",
      "category": "Satay Restaurant",
      "maps_url": "https://maps.google.com/?cid=123456789"
    },
    "created_at": "2026-12-19T12:31:02.100Z"
  }
}

// 5. Reaksi emoji AI tanpa teks (action: REACT)
{
  "type": "message.reaction",
  "payload": {
    "wave_id": "wave_01JFX...",
    "target_message_id": "uuid-real-msg",
    "speaker_id": "ai_doni",
    "emoji": "🫂"
  }
}

// 6. Pembatalan sisa antrean saat user menyela (barge-in)
{
  "type": "turn.cancelled",
  "payload": {
    "wave_id": "wave_01JFX...",
    "reason": "user_interrupted"
  }
}
```

---

## 7. Spesifikasi AI Orchestrator, Prompting & Lokasi

### 7.1 Pipeline Pemrosesan Pesan User

1. **Cancel Active Wave:** Generate `waveId` baru dan simpan di Redis `room:turn:{roomId}`. Jika ada wave sebelumnya yang masih berjalan, kirim `turn.cancelled`.
2. **Simpan Pesan User & Ack:** Simpan pesan user ke PostgreSQL lalu kirim `message.ack`.
3. **Deteksi Konteks & Kandidat AI (Deterministik, Biaya Rp 0):**
   * Klasifikasikan topik ringan via regex/keyword list: `topik_berat`, `karier_finansial`, `curhat`, `kuliner_lokal`, `receh_santai`.
   * Hitung skor tiap AI: `score = topic_affinity[topic] + random(-0.12, +0.12)`.
   * Bonus skor `+0.50` jika nama AI disebut langsung (`@bima` / `"raka"`) atau pesan user me-reply bubble milik AI tersebut.
   * Urutkan 5 AI berdasarkan skor; kirim urutan kandidat dan skor kecenderungan bicara ke prompt agar AI Kritis benar-benar dominan di topik berat dan hanya sesekali nyeletuk di topik santai.
4. **Location Intent Gate (Hanya Jika Topik = `kuliner_lokal` / Minta Tempat):**
   * Jika user belum menyalakan lokasi: beri tahu LLM bahwa lokasi user tidak tersedia sehingga AI bisa bertanya daerah mana secara natural.
   * Jika lokasi ada di `user:loc:{userId}`:
     * Cek Redis `places:geo:{geohash6}:{category}`.
     * Jika *cache miss*, panggil **Google Places API (New) Text/Nearby Search** (`radius: 2500m`, `maxResultCount: 5`, `X-Goog-FieldMask: places.id,places.displayName,places.shortFormattedAddress,places.primaryType,places.googleMapsUri`).
     * Simpan ke `places:geo` (7 hari) dan petakan ke `session:places:{roomId}` dengan kunci `p1..p5` (TTL 2 jam).
   * Jika pesan user adalah konfirmasi permintaan link (*"mau"*, *"kirim linknya"*, *"mana alamatnya"*) dan `session:places:{roomId}` masih ada, **jangan panggil Google Places API**; cukup suntikkan daftar `p1..p5` yang sudah ada ke prompt.
5. **Single-Call Scene Generator (Gemini 2.5 Flash-Lite, Structured JSON Output):**
   * Input: System Prompt (Core Rules + Chat Channel Adapter + Profil 5 Persona) + Rolling Summary + 15 pesan terakhir + Session Places (jika ada) + Hint Skor Kandidat.
   * Output divalidasi ketat dengan Zod:

```ts
export const SceneOutputSchema = z.object({
  turns: z.array(z.object({
    speaker_id: z.enum(["ai_raka", "ai_sari", "ai_bima", "ai_nadia", "ai_doni"]),
    reply_to_ref: z.string().nullable(), // "user_latest" atau speaker_id giliran sebelumnya
    action: z.enum(["SPEAK", "REACT"]),
    bubbles: z.array(z.string().min(1).max(280)).max(3).optional(),
    emoji: z.string().max(8).optional(),
    referenced_place_id: z.enum(["p1", "p2", "p3", "p4", "p5"]).nullable().optional(),
    attach_place_card: z.boolean().default(false),
  })).max(5),
  silent_members: z.array(z.string()),
});
```

6. **Eksekusi Turn Runner (Server-Side Pacing + Barge-In Check):**
   * Iterasi setiap item pada `turns`:
     * Cek Redis `room:turn:{roomId} === waveId`. Jika berbeda, hentikan loop segera.
     * Jika `action === "REACT"`: tunggu 600-1200ms, update kolom `reactions` pada target message di DB, kirim `message.reaction`.
     * Jika `action === "SPEAK"`:
       * Tunggu `read_delay_ms` milik persona.
       * Kirim `ai.typing` (`is_typing: true`).
       * Untuk setiap bubble di `bubbles[]`: hitung jeda ketik `clamp(bubble.length / typing_speed_cps * 1000, 700, 2600)` ms. Cek ulang `waveId` di Redis sebelum mengirim.
       * Jika `attach_place_card === true` dan `referenced_place_id` ada di `session:places:{roomId}`, resolusi objek `PlaceCard` asli dari Redis.
       * Simpan ke DB (`display_bubbles` + `canonical_text` + `metadata.place_card`) dan kirim `message.bubble`.
       * Setelah bubble terakhir, kirim `ai.typing` (`is_typing: false`).
7. **Rolling Memory Compression (Async Background):**
   * Setiap kelipatan 15 pesan baru dalam satu room, jalankan job asinkron ringan untuk memperbarui `memory_summaries.summary_text` (maksimal 180 kata) dan `user_facts_json` (fakta pribadi user, preferensi makanan, topik yang sedang dikhawatirkan).

---

## 8. Spesifikasi UI Native-Feel (WhatsApp / Telegram Parity)

### 8.1 Anatomi Layout (`ChatShell.tsx`)

* **Container:** `flex flex-col h-[100dvh] w-full max-w-2xl mx-auto overflow-hidden overscroll-none bg-zinc-950 text-zinc-100` (dengan dukungan penuh Light Mode dan border halus di desktop sehingga terasa seperti app container native).
* **Sticky Header (`56px`):** `backdrop-blur-md`, tombol info grup, avatar grup, judul `"Grup Tongkrongan"`, dan subjudul dinamis (`"Raka, Sari, Bima, Nadia, Doni"` atau animasi titik mengetik `"Bima sedang mengetik..."`).
* **Scrollable Message Canvas:** `flex-1 overflow-y-auto px-3 py-3 space-y-1 scroll-smooth`.

### 8.2 Aturan Visual Bubble & Grouping

* **Grouping Threshold:** Dua pesan berturut-turut dengan `senderId` yang sama dan selisih waktu kurang dari 2 menit masuk satu grup visual:
  * Jarak antar bubble dalam grup sama: `2px` (`mt-0.5`).
  * Jarak antar pengirim berbeda: `12px` (`mt-3`).
  * **Bubble pertama dalam grup AI:** Menampilkan nama AI dengan warna aksen khas (`Raka: #60A5FA`, `Sari: #F472B6`, `Bima: #F59E0B`, `Nadia: #A78BFA`, `Doni: #34D399`).
  * **Bubble terakhir dalam grup AI:** Menampilkan avatar lingkaran `28px` di kiri bawah + sudut ekor bubble yang sedikit lebih tajam (`rounded-bl-sm`).
  * **Bubble user:** Rata kanan, warna aksen tegas, sudut kanan bawah sedikit tajam pada bubble terakhir (`rounded-br-sm`), timestamp kecil + ikon centang status (`sending` jam, `sent` centang).
* **Quote Reply Bar:** Di dalam bubble, jika `replyToMessageId` ada, tampilkan kotak kutipan ringkas dengan garis vertikal kiri sesuai warna persona yang dikutip; klik kutipan melakukan smooth scroll + highlight singkat ke pesan asli.
* **Reaction Pills:** Tampil di bawah sudut kiri/kanan bubble (`-mt-1.5 inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs`).
* **Google Maps Place Card (`PlaceCard.tsx`):**
  * Muncul terintegrasi rapi di dalam bubble di bawah teks.
  * Berisi ikon pin peta, nama tempat (tebal), alamat singkat (muted), badge kategori, dan tombol full-width **"Buka di Google Maps"** (`<a>` dengan `target="_blank" rel="noopener noreferrer"`).

### 8.3 Composer & Interaksi Mobile (`ChatComposer.tsx`)

* Menempel di bawah dengan padding bawah dinamis `pb-[max(0.75rem,env(safe-area-inset-bottom))]`.
* Jika sedang membalas pesan tertentu, muncul slide-up Quote Preview bar dengan tombol batal (`X`).
* Textarea auto-grow (maksimal 5 baris), tombol kirim muncul aktif saat ada teks, `Enter` mengirim di desktop (`Shift+Enter` baris baru), dan di mobile `Enter` membuat baris baru sementara tombol ikon pesawat mengirim pesan.
* Tombol kecil ikon pin lokasi di dekat input (atau header) untuk menyalakan/mematikan berbagi lokasi pasif dengan indikator status jelas.

### 8.4 Smart Scroll & Cold Start UX

* Gunakan `IntersectionObserver` atau cek `scrollHeight - scrollTop - clientHeight <= 120` untuk menentukan `isAtBottom`.
* Jika `isAtBottom === true`, scroll mulus saat bubble baru masuk.
* Jika `isAtBottom === false`, tahan posisi baca user dan tampilkan tombol mengambang bulat dengan badge angka pesan baru.
* **Render Cold Start Resilience:** Saat `/v1/bootstrap` melebihi 2,5 detik di kunjungan pertama, tampilkan status halus *"Menghubungkan ke grup..."* (bukan error screen) dengan timeout 45 detik dan auto-retry eksponensial pada WebSocket (1s, 2s, 4s, max 15s).

---

## 9. Deployment & Konfigurasi Produksi (Render + Vercel)

### 9.1 `apps/api/Dockerfile` (Render Web Service)

```dockerfile
FROM node:22-slim AS base
ENV PNPM_HOME="/pnpm"
ENV PATH="$PNPM_HOME:$PATH"
RUN corepack enable

FROM base AS builder
WORKDIR /app
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json ./
COPY packages/shared-contracts/package.json ./packages/shared-contracts/
COPY apps/api/package.json ./apps/api/
RUN pnpm install --frozen-lockfile

COPY packages/shared-contracts ./packages/shared-contracts
COPY apps/api ./apps/api
RUN pnpm --filter @app/shared-contracts build
RUN pnpm --filter api prisma generate
RUN pnpm --filter api build

FROM base AS runner
WORKDIR /app
ENV NODE_ENV=production
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/packages/shared-contracts/dist ./packages/shared-contracts/dist
COPY --from=builder /app/packages/shared-contracts/package.json ./packages/shared-contracts/
COPY --from=builder /app/apps/api/dist ./apps/api/dist
COPY --from=builder /app/apps/api/prisma ./apps/api/prisma
COPY --from=builder /app/apps/api/package.json ./apps/api/

EXPOSE 8080
CMD ["sh", "-c", "pnpm --filter api prisma migrate deploy && node apps/api/dist/index.js"]
```

### 9.2 Pengaturan Cross-Origin (Vercel + Render)

* **Rekomendasi Utama:** Pasang custom subdomain satu root domain, misalnya `chat.namadomain.com` (Vercel) dan `api.namadomain.com` (Render), lalu set `COOKIE_DOMAIN=.namadomain.com` agar cookie Refresh Token menggunakan `HttpOnly; Secure; SameSite=Lax` yang 100% aman dari pemblokiran Safari/iOS.
* **Fallback Domain Bawaan (`.vercel.app` & `.onrender.com`):** Gunakan `SameSite=None; Secure; HttpOnly` dan pastikan `CORS_ALLOWED_ORIGINS` berisi origin eksplisit Vercel tanpa wildcard.