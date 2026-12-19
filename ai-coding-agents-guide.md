# AGENTS.md - Panduan Eksekusi untuk AI Coding Agents

Dokumen ini adalah aturan operasional wajib bagi setiap AI coding agent (Cursor, Kiro, Antigravity, OpenCode, dll.) saat membangun, memodifikasi, atau mereview repositori **Multi-AI Close-Friends Group Chat**.

---

## 1. Gambaran Proyek & Topologi Monorepo

Aplikasi ini adalah grup chat 1 user + 5 AI teman dekat (MVP Web Chat-Only, arsitektur siap Mobile dan Voice Group Call Fase 2).

```text
.
├── apps/
│   ├── api/                 # Backend terpisah: Hono + Node.js 22 + TypeScript + Prisma + @hono/node-ws (Deploy: Render Docker)
│   └── web/                 # Frontend Web MVP: Next.js 15 (App Router) + React 19 + Tailwind CSS v4 (Deploy: Vercel)
├── packages/
│   └── shared-contracts/    # Schema Zod bersama: REST DTO, WebSocket Events, Persona Schema, PlaceCard, Error Codes
├── PRD.md                   # Product Requirements Document
├── SPECS.md                 # Technical Specification (DB, API, WS, Prompting, UI)
└── AGENTS.md                # Aturan ini
```

**Package Manager:** `pnpm` (workspaces). Jangan campur `npm` atau `yarn`.

---

## 2. Stack Teknis Terkunci (Jangan Ganti Tanpa Instruksi Eksplisit)

* **Backend (`apps/api`):** Hono, `@hono/node-server`, `@hono/node-ws`, `@hono/zod-openapi`, Prisma ORM (PostgreSQL), `ioredis` (atau `@upstash/redis` / Redis TCP), `argon2`, `jose` (JWT EdDSA/HS256), `@google/genai` (Gemini 2.5 Flash-Lite).
* **Frontend (`apps/web`):** Next.js 15, React 19, TypeScript strict mode, Tailwind CSS v4, Zustand (state chat & BubbleQueue), Lucide React (ikon ringan), Motion / CSS transitions ringan untuk animasi bubble.
* **Shared (`packages/shared-contracts`):** Zod v3/v4 sebagai single source of truth untuk validasi runtime dan tipe TypeScript.
* **Protokol Realtime:** Native WebSocket (RFC 6455) melalui `@hono/node-ws`. **Jangan ganti ke Socket.IO** agar klien Mobile (SwiftUI/Flutter) di Fase 2 bisa langsung terhubung tanpa library pihak ketiga berat.

---

## 3. Aturan Arsitektur Wajib (Non-Negotiable)

### 3.1 Isolasi Autentikasi (Single Auth Boundary)

* Semua pengecekan `AUTH_MODE` (`dev_bypass`, `guest`, `jwt`) **hanya boleh hidup di `apps/api/src/middleware/auth.ts`**.
* **Dilarang keras** menulis `if (env.AUTH_MODE === 'dev_bypass')` di dalam service chat, orchestrator, atau repository database.
* Setiap route terproteksi dan koneksi WebSocket wajib menerima `AuthContext` dengan `userId: string` (UUID valid, non-nullable).
* **Fail-Fast Boot Guard:** Saat startup (`apps/api/src/index.ts`), aplikasi wajib langsung `process.exit(1)` jika `APP_ENV === 'production'` dan `AUTH_MODE === 'dev_bypass'`.
* Jangan pernah menerima JWT langsung di query string URL WebSocket. Gunakan tiket sekali pakai `POST /v1/auth/ws-ticket` (TTL 30 detik di Redis, hapus atomik saat handshake).

### 3.2 Efisiensi Biaya & Pengaman LLM

* **Single-Call Scene Generator:** Untuk setiap pesan user, backend hanya boleh melakukan **1 kali panggilan LLM utama** untuk menghasilkan seluruh gelombang respons (`turns[]` berisi 0 sampai maksimal 3 giliran `SPEAK` + opsional `REACT`). Jangan pernah melakukan loop memanggil LLM 5 kali terpisah untuk masing-masing AI.
* **Batas Banter Keras:** Validasi output LLM dengan Zod; potong paksa jika array `turns` memiliki lebih dari 3 aksi `SPEAK`.
* **Kompresi Memori:** Jangan pernah mengirim seluruh riwayat tabel `messages` ke LLM. Selalu ambil maksimal 15 pesan terakhir secara utuh + 1 `rolling_summary` dari tabel `memory_summaries`.
* **Anti Halusinasi Google Maps:**
  * Jangan panggil Google Places API jika pesan user tidak lolos *Location Intent Gate*.
  * Wajib sertakan header `X-Goog-FieldMask` minimal (`places.id,places.displayName,places.shortFormattedAddress,places.primaryType,places.googleMapsUri`).
  * Wajib cek Redis Geohash Cache (presisi 6 karakter, TTL 7 hari) sebelum memanggil Google Places API.
  * `GOOGLE_PLACES_API_KEY` bersifat opsional: jika kosong, jangan panggil Google Places API dan gunakan fallback tautan pencarian Google Maps resmi (`https://www.google.com/maps/search/?api=1&query=...`).
  * LLM **dilarang** mengetik atau mengarang URL Google Maps. LLM hanya boleh mengeluarkan `referenced_place_id` / `place_id_to_attach` (misal `"p1"`). Backend yang melakukan lookup ke Redis Session Place Cache untuk menyusun objek `place_card`.

### 3.3 Kesiapan Fase 2 (Voice Group Call & Mobile)

* **Pisahkan Core Persona dan Channel Adapter:** Profil dasar 5 AI (sifat, `topic_affinity`, `food_taste`) terpisah dari `chat_style` (singkatan, multi-bubble, emoji). Prompt harus menyusun aturan gaya ketik dari modul `chatAdapter`, sehingga modul `voiceAdapter` bisa ditambahkan nanti tanpa mengubah core engine.
* **Database Agnostik Mode:** Setiap pesan tersimpan dengan `modality` (`chat` | `voice_call`), `display_bubbles` (JSONB), dan `canonical_text` (TEXT bersih untuk memori LLM).
* **Stateless API Ready:** State sesi sementara (Session Place Cache, active turn cancellation token, WS ticket, rate limit) disimpan di Redis, bukan di variabel global yang gagal saat horizontal scaling.

### 3.4 Standar UI Native-Feel (WhatsApp / Telegram Parity)

* **Wajib Mobile-First Viewport:** Gunakan `h-[100dvh] overflow-hidden overscroll-none` pada container halaman chat agar tidak terjadi double-scroll atau layout rusak saat keyboard HP terbuka.
* **Hormati Antrean Alami:** Frontend **tidak boleh** merender seluruh array `bubbles` secara instan sekaligus. Semua pesan AI masuk melalui `BubbleQueue` yang memutar indikator `"sedang mengetik..."` diikuti delay natural, dan langsung berhenti jika menerima `turn.cancelled` atau saat user mengirim pesan baru (barge-in).
* **Optimistic UI:** Pesan yang dikirim user harus muncul di layar dalam waktu kurang dari 16ms dengan status `sending`, lalu berubah ke `sent` saat ack server masuk.
* **Scroll Lock Cerdas:** Jika user sedang scroll ke atas (jarak dari bawah lebih dari 120px), jangan paksa scroll turun saat pesan baru datang. Tampilkan pill tombol mengambang dengan jumlah pesan belum terbaca.
* **Performa 60fps:** Animasi bubble masuk dan reaksi emoji hanya boleh menganimasikan properti GPU-accelerated (`transform` dan `opacity`). Hindari animasi `height`, `width`, atau `top/left`.
* **Tipografi & Visual Bersih:** Hindari palet pastel pucat yang kontrasnya buruk. Gunakan kontras tajam yang nyaman dibaca lama (mode gelap dan terang terstruktur rapi ala Telegram/WhatsApp modern).

---

## 4. Konvensi Kode & Kontrak

1. **TypeScript Strict:** Aktifkan `"strict": true`, `"noUncheckedIndexedAccess": true`. Dilarang memakai `any` kecuali di boundary parsing yang langsung divalidasi Zod.
2. **Kontrak Terpusat:** Setiap perubahan payload REST atau WebSocket wajib diubah lebih dulu di `packages/shared-contracts`, lalu dijalankan `pnpm typecheck` di seluruh workspace.
3. **Format Error Seragam:** Semua error API harus melalui global error handler Hono dan mengembalikan bentuk `{ error: { code, message, request_id } }`.
4. **OpenAPI Otomatis:** Setiap route REST di Hono harus terdaftar melalui `@hono/zod-openapi` agar spesifikasi `/openapi.json` selalu sinkron untuk kebutuhan Mobile di masa depan.
5. **Tidak Ada Secret di Kode:** Semua API key, JWT secret, dan database URL wajib divalidasi saat startup lewat `apps/api/src/config/env.ts` menggunakan Zod.

---

## 5. Perintah Kerja & Verifikasi Agen

Sebelum menyatakan satu tugas selesai, agen wajib menjalankan verifikasi berikut:

```bash
# 1. Validasi tipe seluruh monorepo
pnpm -r typecheck

# 2. Linting & formatting
pnpm -r lint

# 3. Validasi Prisma schema (jika menyentuh DB)
pnpm --filter api prisma validate

# 4. Jalankan unit test kritis (Auth Guard, Affinity Router, Scene Schema Validator)
pnpm --filter api test
```

### Checklist Keamanan Sebelum Selesai

* Apakah `AUTH_MODE=dev_bypass` tetap diblokir di production?
* Apakah pesan error login sudah anti-enumerasi (pesan identik untuk email salah maupun password salah)?
* Apakah CORS hanya mengizinkan origin dari whitelist env (bukan `*` saat credentials aktif)?
* Apakah URL Google Maps 100% berasal dari cache server, bukan hasil teks mentah LLM?