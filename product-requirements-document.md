# PRD: Multi-AI Close-Friends Group Chat (v1.0 MVP Web)

**Versi:** 1.0.0 (Chat-First, Voice-Ready)\
**Status:** Ready for Engineering\
**Topologi Deployment:** Web Frontend (Vercel) + Decoupled API & WebSocket Backend (Hono di Render) + PostgreSQL (Supabase) + Redis (Upstash)

---

## 1. Ringkasan Produk & Visi

Aplikasi ini menghadirkan ruang obrolan grup yang terasa seperti berkumpul bersama 5 teman dekat di WhatsApp atau Telegram. Setiap karakter AI memiliki kepribadian, minat topik, selera kuliner, serta gaya mengetik yang berbeda secara konsisten.

Berbeda dengan chatbot konvensional yang kaku dan selalu memaksa menjawab, 5 AI di dalam grup ini dapat:

1. **Saling berinteraksi (banter):** Membalas, menimpali, menyanggah, atau menertawakan ucapan AI lain maupun user.
2. **Memilih diam atau sekadar bereaksi:** AI tidak wajib selalu punya pendapat. Jika topik tidak cocok dengan sifatnya, AI bisa memilih diam total (`SILENT`) atau cukup mengirim reaksi emoji (`REACT`).
3. **Memberi rekomendasi lokal layaknya teman asli:** Menyebutkan tempat makan nyata di sekitar lokasi user secara kasual (contoh: *"gw suka sate tuh di Sate Mang Ujang deket centex, mau tau alamat detailnya?"*), lalu mengirimkan kartu link Google Maps asli saat user mengiyakan, tanpa halusinasi alamat.

Rilis v1.0 berfokus penuh pada **pengalaman chat web yang terasa native (mirip WhatsApp/Telegram)** dengan efisiensi biaya API maksimal, sementara fondasi arsitekturnya disiapkan untuk **aplikasi Mobile** dan **Voice Group Call** di Fase 2 tanpa menulis ulang core engine.

---

## 2. Tujuan & Ruang Lingkup Rilis Awal (v1.0)

### In-Scope (Wajib Ada di v1.0)

* **Backend Terpisah (Hono):** REST API dan Native WebSocket dalam satu layanan mandiri agar langsung siap dikonsumsi Web sekarang dan Mobile (SwiftUI/Flutter/React Native) di masa depan.
* **Pluggable Authentication (`AUTH_MODE`):** Mendukung perpindahan mulus antara `dev_bypass` (development lokal tanpa login), `guest` (demo publik tanpa daftar), dan `jwt` (produksi: Email/Password + Google OAuth 2.0 PKCE + migrasi `claim-guest`).
* **5 Persona AI Tetap dengan Gaya Chat Kontras:** Raka (Kritis), Sari (Empatis), Bima (Foodie), Nadia (Humoris), dan Doni (Pragmatis) dengan pola multi-bubble, kapitalisasi, singkatan, emoji, dan kecepatan mengetik berbeda.
* **Orchestrator Hemat Biaya:** Menggunakan pola *Single-Call Scene Generator*, bobot ketertarikan topik (*topic affinity*), energi percakapan (*decay*), dan kompresi memori (*rolling summary*).
* **Rekomendasi Lokal 2 Tahap + Google Maps Card:** Menggunakan Intent Gate, Google Places API (New) dengan FieldMask minimal, Geohash cache di Redis, dan Session Place Cache.
* **Antarmuka Chat Native-Feel (Web & Mobile Web):** Pengalaman halus layaknya WhatsApp/Telegram (grouped bubbles, bubble tail, multi-AI typing indicator, quote reply, reaksi emoji, kartu lokasi Maps, auto-scroll pintar, dan dukungan pembatalan antrean saat user menyela).

### Out-of-Scope (Ditunda ke Fase 2)

* Voice Group Call (WebRTC/LiveKit, VAD, STT, dan Lazy TTS multi-voice).
* Pembuatan/kustomisasi persona AI oleh user (v1.0 memakai 5 persona default yang sudah dikurasi).
* Kirim gambar, voice note, atau dokumen di dalam chat.
* Multi-user human dalam satu grup yang sama (v1.0 adalah 1 user + 5 AI).
* Apple Sign-In dan 2FA.

---

## 3. Profil 5 Teman AI & Dinamika Grup

### 3.1 Matriks Kepribadian & Gaya Ketik

| ID | Nama | Peran Sosial | Topik Aktif Tinggi (0.8 - 1.0) | Sesekali Nyeletuk (0.1 - 0.3) | Gaya Mengetik (Stylometry) |
| --- | --- | --- | --- | --- | --- |
| `ai_raka` | **Raka** | Kritis, logis, blak-blakan | Topik berat, karier, finansial, debat logika | Kuliner, gosip, candaan ringan | Rapi, lugas, "gw/lu", 1 bubble singkat, nyaris tanpa emoji, jeda baca lebih lama (3-4 detik) |
| `ai_sari` | **Sari** | Empatis, hangat, penengah | Curhat, stres, hubungan, refleksi diri | Debat teknis, candaan receh | Kapital normal, "aku/kamu", 1-2 bubble lembut, emoji hangat secukupnya |
| `ai_bima` | **Bima** | Foodie, santai, anak tongkrongan | Kuliner lokal, nongkrong, rekomendasi tempat | Topik berat / filosofis | Huruf kecil semua, tanpa titik, singkatan wajar (`tuh`, `lg`, `bgt`), sering 2 bubble cepat |
| `ai_nadia` | **Nadia** | Humoris, ceplas-ceplos | Topik santai, keluhan harian, menimpali AI lain | Masalah serius (tahu waktu diam) | Ekspresif, kapital di kata penekanan, 2-3 bubble pendek beruntun, sering pakai `wkwk`, cepat membalas |
| `ai_doni` | **Doni** | Pragmatis, kalem, irit bicara | Solusi praktis, teknologi, keputusan cepat | Obrolan panjang lebar | Sangat singkat, huruf kecil, paling sering `SILENT` atau hanya `REACT` emoji |

### 3.2 Aturan Interaksi Grup

* **3 Level Respons:** Setiap giliran AI menghasilkan salah satu dari `SPEAK` (mengirim 1-3 bubble teks), `REACT` (menempelkan 1 emoji reaksi pada pesan user atau AI lain), atau `SILENT` (tidak muncul sama sekali).
* **Batas Banter (Anti Infinite Loop):** Maksimal 3 giliran `SPEAK` total dalam satu gelombang respons setelah pesan user. Setelah selesai, sistem berhenti total dan menyerahkan giliran kembali ke user.
* **User Interruption (Barge-In):** Jika user mengirim pesan baru sementara antrean bubble AI ke-2 atau ke-3 masih berstatus mengetik/menunggu, backend langsung membatalkan sisa antrean (`turn.cancelled`) dan memproses konteks terbaru.
* **Quote Reply Boosting:** Jika user me-reply langsung bubble milik AI tertentu (misalnya me-reply Raka di topik santai), AI tersebut mendapat prioritas bobot tinggi untuk membalas.

---

## 4. Alur Pengguna Utama (User Journeys)

### 4.1 Masuk Aplikasi (Adaptive Auth Flow)

1. Frontend Vercel memanggil `GET /v1/bootstrap`.
2. Jika `auth_mode === "dev_bypass"`: User langsung masuk ke ruang grup chat dengan akun development.
3. Jika `auth_mode === "guest"` dan belum ada sesi: Frontend memanggil `POST /v1/auth/guest` di latar belakang, lalu langsung masuk ke ruang grup chat. Terdapat banner halus opsional untuk menyimpan riwayat chat dengan mendaftar akun.
4. Jika `auth_mode === "jwt"` dan belum login: Frontend menampilkan halaman Login minimalis (Email/Password atau Google OAuth). Setelah sukses, user masuk ke grup chat.
5. Jika eks-Guest memilih daftar/login via `POST /v1/auth/claim-guest`, seluruh riwayat obrolan dan memori 5 AI tetap utuh karena `user_id` tidak berubah.

### 4.2 Obrolan Harian & Curhat

1. User mengetik pesan (misalnya keluhan capek kerja atau pertanyaan serius soal pindah kerja).
2. Pesan langsung muncul secara optimistik di UI chat user.
3. Backend mengklasifikasikan topik, menghitung skor kandidat AI, dan memanggil LLM 1 kali (*Single-Call Scene*).
4. Frontend menerima event `ai.typing` dan `message.bubble` secara berurutan dengan jeda alami per karakter, lengkap dengan quote reply antar-AI dan reaksi emoji.

### 4.3 Rekomendasi Makanan Lokal & Link Google Maps (2 Tahap)

1. **Sinkronisasi Pasif:** Jika user memberi izin lokasi browser, frontend mengirim koordinat ke `POST /v1/location/sync` (hanya diperbarui jika berpindah lebih dari 500 meter).
2. **Tahap 1 (Rekomendasi Kasual):** User bertanya *"makan apa ya yang enak dekat sini?"*. Backend mendeteksi *local intent*, mengambil 3-5 tempat nyata dari Redis Geohash Cache atau Google Places API, lalu menyimpannya ke *Session Place Cache* (`p1..p5`). Bima memilih 1 tempat sesuai selera (misal sate) dan menjawab santai: *"gw suka sate tuh di Sate Mang Ujang deket centex, mau tau alamat detailnya?"* tanpa membuang URL mentah di pesan pertama.
3. **Tahap 2 (Pengiriman Link Maps):** User membalas *"boleh dong kirim linknya"*. Tanpa memanggil Google Places API lagi, LLM merujuk `p1` dengan `attach_place_card: true`. Backend melampirkan objek kartu lokasi resmi dari cache sesi, dan UI menampilkannya sebagai kartu Google Maps interaktif di dalam bubble Bima.

---

## 5. Persyaratan Pengalaman UI/UX (Native Chat Feel)

Antarmuka web harus terasa responsif, padat, dan mulus layaknya aplikasi **WhatsApp / Telegram native**, baik di desktop maupun browser HP (iOS Safari / Android Chrome):

1. **Layout Viewport Native:** Menggunakan tinggi layar penuh dinamis (`100dvh`), anti bounce-scroll pada body (`overscroll-behavior: none`), dan menghormati `safe-area-inset-bottom` agar kolom ketik selalu menempel rapi di atas keyboard virtual HP.
2. **Header Grup Dinamis:**
   * Menampilkan avatar bertumpuk (stacked avatars) atau ikon grup, nama grup, dan subjudul dinamis.
   * Saat diam, subjudul menampilkan daftar anggota (`Raka, Sari, Bima, Nadia, Doni`).
   * Saat AI aktif, subjudul berubah halus menjadi `"Bima sedang mengetik..."` atau `"Sari dan Nadia sedang mengetik..."`.
   * Mengetuk header membuka drawer/sheet info grup berisi profil singkat ke-5 teman, status lokasi aktif, dan pengaturan akun.
3. **Bubble Grouping & Visual Hierarchy:**
   * Pesan user rata kanan dengan warna aksen solid; pesan AI rata kiri dengan permukaan kontras bersih.
   * Tiap AI punya warna nama aksen unik (konsisten seperti grup Telegram/WA).
   * Pesan beruntun dari pengirim yang sama dalam rentang kurang dari 2 menit dikelompokkan rapat: avatar dan nama hanya muncul sekali, ekor bubble (*tail*) menyesuaikan posisi grup, dan animasi masuk bubble halus (150-200ms).
4. **Interaksi Pesan Khas Messaging App:**
   * **Quote Reply:** Tombol reply cepat (desktop hover) atau geser/tahan bubble (mobile) memunculkan preview kutipan tepat di atas kolom input.
   * **Reaction Pills:** Reaksi emoji dari AI (misal Doni mengirim `🫂`) tampil sebagai pil kecil di bawah sudut bubble target dengan tooltip nama pemberi reaksi.
   * **Rich Google Maps Card:** Kartu lokasi bersih di dalam bubble yang memuat nama tempat, alamat singkat, badge kategori, dan tombol CTA **"Buka di Google Maps"**.
5. **Scroll Cerdas & Status Koneksi:**
   * Auto-scroll mulus saat user berada di bagian bawah chat.
   * Jika user sedang membaca pesan lama di atas dan AI mengirim pesan baru, layar **tidak memaksa melompat turun**; tampilkan tombol mengambang *"Pesan baru ↓"* di sudut kanan bawah.
   * Indikator halus saat koneksi WebSocket menyambung ulang atau saat server Render mengalami *cold start* awal.

---

## 6. Kriteria Penerimaan Rilis Awal (Acceptance Criteria)

* \[ \] Backend Hono berjalan stabil di Render (Docker) dan lolos healthcheck `GET /v1/health` (DB + Redis OK).
* \[ \] Frontend Vercel terhubung mulus lintas domain (REST + WebSocket) tanpa error CORS di Chrome, Safari, dan Mobile Web.
* \[ \] 3 mode autentikasi (`dev_bypass`, `guest`, `jwt`) berfungsi sesuai spesifikasi, dan `dev_bypass` gagal boot jika `APP_ENV=production`.
* \[ \] 5 AI terbukti memiliki perbedaan gaya ketik yang jelas, mampu saling membalas (banter), mampu memilih diam (`SILENT`), dan mampu bereaksi emoji (`REACT`).
* \[ \] Interupsi user saat AI sedang mengetik segera membatalkan sisa antrean bubble (`turn.cancelled`) kurang dari 300ms.
* \[ \] Skenario rekomendasi kuliner 2 tahap berhasil menampilkan tempat nyata sekitar koordinat user dan menempelkan kartu Google Maps valid tanpa halusinasi URL.
* \[ \] Pengalaman scroll, typing indicator, bubble grouping, quote reply, dan input mobile web berjalan mulus 60fps tanpa layout shift.