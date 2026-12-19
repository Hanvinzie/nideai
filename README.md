# Nideai

Nideai adalah aplikasi *multi-AI group chat* berbasis web dengan nuansa grup percakapan *real-time* bersama persona AI yang hidup dan responsif.

## Struktur Monorepo

```text
.
├── apps/
│   └── api/                    # Backend Hono + OpenAPI + Prisma + Redis
└── packages/
    └── shared-contracts/       # Skema Zod & kontrak tipe bersama
```

## Prasyarat

- Node.js `>= 22.0.0`
- pnpm `>= 9.0.0`
- PostgreSQL & Redis

## Menjalankan Secara Lokal

1. Salin environment example dan sesuaikan nilainya:

```bash
cp apps/api/.env.example apps/api/.env
```

2. Install dependensi dan generate Prisma client:

```bash
pnpm install
pnpm --filter @app/shared-contracts build
pnpm --filter api prisma generate
```

3. Jalankan migrasi & seed dev user:

```bash
pnpm --filter api prisma migrate dev
pnpm --filter api db:seed
```

4. Jalankan server API:

```bash
pnpm --filter api dev
```

## Perintah Verifikasi

```bash
pnpm --filter api prisma validate
pnpm --filter api typecheck
pnpm typecheck
```
