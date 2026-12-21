# Tabula — Privacy-Preserving In-Browser AI Tabular Data Analytics

[![Live Production](https://img.shields.io/badge/Live_App-tabula.web.id-0ea5e9?style=for-the-badge)](https://tabula.web.id)
[![Engine](https://img.shields.io/badge/OLAP_Engine-DuckDB--WASM-f59e0b?style=for-the-badge)](https://duckdb.org/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.6_Strict-3178c6?style=for-the-badge)](https://www.typescriptlang.org/)

**Tabula** (**[https://tabula.web.id](https://tabula.web.id)**) adalah platform analisis data tabular cerdas berbasis web yang memadukan mesin basis data kolumnar di dalam peramban (**DuckDB-WASM**) dengan penalaran **Multi-Provider Large Language Models (LLM)**.

Seluruh berkas data pengguna (`.csv`, `.tsv`, `.xlsx`, `.xls`, `.parquet`, `.json`, `.jsonl`) diproses **100% secara lokal di dalam memori RAM peramban** tanpa pernah mengunggah baris data mentah ke server eksternal (*Zero Raw-Row Exposure*).

---

## Fitur Utama

- **100% Privasi Lokal & Redaksi PII Otomatis (*Zero-Row Statistical Sketching*):**
  Mengekstrak profil statistik vektor dalam satu lintasan kueri (`mean`, `median`, `stdDev`, `IQR`, `skewness`, dan *Normalized Shannon Entropy*) sambil menyensor kolom identitas pribadi (`NIK`, `email`, `telepon`, serta *quasi-identifier* berkardinalitas tinggi) langsung di browser.
- **Verifikasi Faktualitas Angka 3-Tingkat (*3-Tier Closed-Loop Numerical Verification*):**
  Mengaudit setiap klaim angka pada narasi AI terhadap hasil hitung deterministik DuckDB-WASM (pencocokan skala-adaptif, penutupan aljabar selisih/komplemen persentase, serta pengecekan kontradiksi signifikansi statistik & arah korelasi) lengkap dengan koreksi mandiri otomatis (*auto-repair*).
- **Pembersihan Data Atomik 1-Klik + *Undo*:**
  Menghapus baris duplikat dan mengisi sel kosong (`NULL`) menggunakan estimator tahan-pencilan (*median* untuk numerik, *modus* untuk kategori) disertai fitur *Rollback/Undo* instan di memori.
- **Analitik Mendalam & Peramalan Lokal:**
  Audit kualitas data & pagar pencilan Tukey ($1.5\times\text{IQR}$), matriks korelasi Pearson ($r$), uji hipotesis inferensial (*Welch's two-sample t-test*, *Cohen's d*, koreksi *Benjamini–Hochberg FDR*), *Pivot Table* interaktif, *Multi-File JOIN* otomatis, serta peramalan tren regresi linear lokal (`REGR_SLOPE` / `REGR_R2`).
- **Visualisasi & Ekspor Multi-Format:**
  Grafik SVG interaktif, pratinjau tabel terpaginasi, konsol eksekusi SQL langsung, serta ekspor ke **Buku Kerja Excel (`.xlsx` + Grafik)**, **CSV Bersih**, dan **Laporan PDF / Markdown**.

---

## Arsitektur Singkat

```mermaid
flowchart LR
    A["Berkas Pengguna<br/>(CSV / Excel / Parquet / JSON)"] --> B["In-Browser DuckDB-WASM<br/>(100% Komputasi di RAM Browser)"]
    B -->|"Hanya Sketsa Statistik Agregat<br/>(0 Baris Mentah / PII Disensor)"| C["Stateless Edge Proxy / Multi-LLM<br/>(Gemini / DeepSeek / Groq)"]
    C -->|"Kueri SQL & Perkakas Analitik"| B
    C -->|"Draf Narasi Analisis"| D["3-Tier Numerical Verifier<br/>(Direct + Algebraic + Semantic)"]
    B -->|"Skalar Ground-Truth"| D
    D -->|"Terverifikasi"| E["Tabel, Grafik Interaktif,<br/>Ekspor Excel / CSV / PDF"]
```

---

## Menjalankan Secara Lokal

### Prasyarat
- **Node.js** `>= 20.x` dan **npm**

### Instalasi & Menjalankan Server Pengembangan
```bash
npm install
npm run dev
```
Aplikasi akan berjalan di `http://localhost:5173`.

### Pengujian Unit & Verifikasi Build
```bash
# Menjalankan seluruh unit test (Vitest)
npm test

# Pemeriksaan tipe TypeScript & build produksi
npm run typecheck
npm run build
```

### Konfigurasi Kredensial AI (Opsional)
Tabula dapat langsung digunakan dalam mode lokal maupun melalui konfigurasi variabel lingkungan di Vercel / `.env.local`:
```env
GEMINI_API_KEY=your_gemini_api_key
# Opsional: GROQ_API_KEY / DEEPSEEK_API_KEY / OPENROUTER_API_KEY
```

---

## Struktur Direktori Utama

- `src/core/duckdb/` — Inisialisasi DuckDB-WASM, ingesti multi-format (CSV/Excel/Parquet/JSON), pembersihan atomik + *undo*, eksekusi SQL, dan peramalan linear lokal.
- `src/core/profiling/` — *Single-Pass Vectorized Statistical Sketching*, redaksi PII otomatis, audit kualitas $1.5\times\text{IQR}$, korelasi Pearson, dan uji hipotesis *Welch's t-test* + BH-FDR.
- `src/core/parsing/` — *3-Tier Closed-Loop Numerical Faithfulness Verifier*, ekstraktor blok tabel, dan grafik.
- `src/core/agent/` — Orkestrasi agen ReAct, *Compiler-Guided Self-Healing SQL*, sintesis lokal deterministik, dan telemetri audit FNV-1a.
- `src/features/` — Antarmuka pengguna React (panel percakapan, pratinjau tabel, grafik visual, konsol SQL, dan ekspor laporan).
- `api/chat.js` — *Stateless Vercel Edge Proxy* dengan pembatasan laju (*rate limiting*) dan proteksi *origin*.
- `docs/` & `datasets/` — Dokumentasi teknis, naskah penelitian, serta dataset pengujian standar.
