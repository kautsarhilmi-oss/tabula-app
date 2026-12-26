# Panduan Rilis Tabula ke Google Play Store (Trusted Web Activity / TWA)

Tabula sudah dilengkapi seluruh prasyarat teknis PWA untuk dibungkus menjadi aplikasi Android resmi (`.aab` / `.apk`) menggunakan **Google Bubblewrap** tanpa menulis ulang kode UI:

- Web App Manifest lengkap: `https://tabula.web.id/manifest.webmanifest`
- Ikon `192x192` dan `512x512` (mode `any` dan `maskable`)
- Halaman Kebijakan Privasi publik: `https://tabula.web.id/privacy.html`
- Template Digital Asset Links: `https://tabula.web.id/.well-known/assetlinks.json`

---

## Langkah 1 — Install Bubblewrap CLI (di Laptop/PC)

Pastikan Node.js 18+ sudah terpasang, lalu jalankan:

```bash
npm install -g @bubblewrap/cli
```

---

## Langkah 2 — Inisialisasi Proyek Android TWA

Buat folder terpisah (di luar repo web ini, misalnya `tabula-android`), lalu jalankan:

```bash
mkdir tabula-android && cd tabula-android
bubblewrap init --manifest https://tabula.web.id/manifest.webmanifest
```

Saat diminta input oleh wizard:
- **Domain**: `tabula.web.id`
- **Application ID / Package Name**: `id.web.id.tabula.twa` atau `id.web.tabula.twa` (samakan dengan `public/.well-known/assetlinks.json`)
- **App Name**: `Tabula`
- **Theme Color**: `#0f766e`
- **Background Color**: `#f8fafc`
- **Keystore**: pilih buat keystore baru (`android.keystore`) dan simpan password dengan aman.

---

## Langkah 3 — Build File `.aab` (Android App Bundle)

```bash
bubblewrap build
```

Output yang dihasilkan:
- `app-release-bundle.aab` → **file ini yang diunggah ke Google Play Console**
- `app-release-signed.apk` → untuk uji coba langsung di HP Android sebelum rilis

---

## Langkah 4 — Verifikasi Digital Asset Links (Menghilangkan Address Bar Chrome)

Agar aplikasi Android terbuka **100% fullscreen native** tanpa bar URL Chrome:

1. Unggah `app-release-bundle.aab` ke **Google Play Console** (Internal Testing / Closed Testing).
2. Buka menu **Setup → App Signing** di Google Play Console.
3. Salin **SHA-256 certificate fingerprint** (bagian *App signing key certificate*).
4. Tempel fingerprint tersebut ke file `public/.well-known/assetlinks.json` di repo ini, lalu commit & push ke `main` agar otomatis live di `https://tabula.web.id/.well-known/assetlinks.json`.
5. Verifikasi melalui Google Statement List Tester atau buka ulang aplikasi Android.

---

## Langkah 5 — Pengisian Form Google Play Console

| Bagian Play Console | Nilai yang Direkomendasikan |
|---|---|
| **Privacy Policy URL** | `https://tabula.web.id/privacy.html` |
| **App Category** | Business / Productivity |
| **Data Safety — Collects/Shares Data?** | No raw dataset collection; optional AI prompt processing; no ads, no third-party data selling |
| **Target Audience** | 18+ / Profesional, UMKM, & Akademisi |
| **Content Rating** | Everyone (IARC) |

---

## Keuntungan Arsitektur TWA untuk Tabula

Setiap kali Anda melakukan update fitur atau perbaikan bug di repo web ini dan push ke Vercel (`tabula.web.id`), **aplikasi Android di Google Play Store langsung mendapatkan pembaruan otomatis** tanpa harus build ulang `.aab` setiap saat.
