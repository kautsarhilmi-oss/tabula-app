# Panduan Deployment Self-Hosted Enterprise (On-Premise Docker)

Paket ini memungkinkan tim IT perusahaan menjalankan **Tabula Enterprise BI** 100% di dalam jaringan internal kantor (*on-premise* / VPC privat) dengan satu perintah Docker.

## Keunggulan Edisi Self-Hosted Enterprise
- **0% Data Keluar Jaringan Internal**: Seluruh pemrosesan DuckDB-WASM berjalan di memori browser pengguna, sedangkan container server berjalan di infrastruktur kantor Anda sendiri.
- **Konektor Live Database (Read-Only PostgreSQL)**: Mendukung kueri `SELECT` / `WITH` langsung ke database internal melalui variabel lingkungan `DATABASE_URL` (dibatasi otomatis ke mode baca-saja, maks 5.000 baris per tarikan, timeout 15 detik).
- **Konektor REST JSON API & Auto-Refresh**: Tarik data dari API internal/publik secara terjadwal (`1m`, `5m`, `15m`, `1h`).
- **White-Label Branding & Shareable Read-Only Dashboard**: Atur nama perusahaan, warna tema, dan cetak PDF eksekutif berlogo perusahaan.

## Cara Menjalankan (1 Perintah)

1. Siapkan file `.env` di direktori root:
   ```env
   TABULA_PORT=8080
   TABULA_COMPANY_NAME="PT Nusantara Analitik"
   # Opsional (untuk mode AI Cloud; bila kosong, mode lokal tetap berjalan 100% offline):
   GEMINI_API_KEY=your_gemini_key
   # Opsional (untuk mengaktifkan konektor PostgreSQL Read-Only):
   DATABASE_URL=postgres://readonly_user:password@db.internal:5432/analytics
   ```
2. Jalankan container:
   ```bash
   docker compose up -d --build
   ```
3. Verifikasi kesehatan layanan:
   ```bash
   curl http://localhost:8080/api/health
   ```
4. Buka di browser: `http://localhost:8080` (atau arahkan reverse proxy Nginx/Traefik perusahaan Anda ke port `8080`).
