# Panduan Arsitektur Tesis & Cara Menjalankan di PC Baru

## Judul Tesis
**Arsitektur Hibrida Large Language Model dan In-Browser Database untuk Analisis Data Tabular Terproteksi Privasi dengan Verifikasi Numerik Otomatis**

---

## 1. Cara Menjalankan Aplikasi di PC / Laptop Baru

1. Pastikan **Node.js** (versi 18 atau 20+) sudah terinstal di PC baru (bisa diunduh di https://nodejs.org).
2. Ekstrak file `BACKUP_KODE_AUTO_ANALYSIS.zip` ke folder mana saja (misalnya di `Desktop\auto-analysis`).
3. Buka **Terminal / PowerShell / Command Prompt** di dalam folder `auto-analysis` tersebut.
4. Jalankan perintah berikut satu kali untuk mengunduh library (`node_modules`):
   ```powershell
   npm install
   ```
5. Setelah selesai, jalankan server aplikasi:
   ```powershell
   npm run dev
   ```
6. Buka link `http://localhost:5173` (atau `http://localhost:5174`) yang muncul di terminal menggunakan browser Chrome/Edge.

> **Catatan:** File `.env` yang berisi API Key Google Gemini Anda sudah ikut tersimpan di dalam backup ini, sehingga aplikasi langsung siap digunakan tanpa perlu setting ulang.

---

## 2. Ringkasan 5 Pilar Novelty Tesis & Jurnal Q1 yang Sudah Terpasang di Kode

1. **Novelty 1 — Zero-Row Statistical Sketching & Automated PII Shield (`src/core/profiling/profileTable.ts` & `src/core/agent/systemPrompt.ts`):**
   - Menghitung momen ke-3 (`skewness`), `IQR = Q75 - Q25`, bentuk distribusi (`symmetric`, `moderately_skewed`, `highly_skewed`), dan *Normalized Shannon Entropy* ($H \in [0, 1]$) dalam 1 kueri vektor di DuckDB-WASM.
   - Mendeteksi kolom PII / Quasi-Identifier (`isPiiProtected`) secara otomatis dan menyamarkan nilainya di memori lokal browser.
   - **100% Zero Raw-Row Exposure**: Tidak ada satu pun baris data mentah yang dikirim ke Cloud LLM.

2. **Novelty 2 — 3-Tier Deterministic Numerical Faithfulness Verification & Closed-Loop Auto-Repair (`src/core/parsing/verifyFaithfulness.ts` & `src/core/agent/runAgentTurn.ts`):**
   - **Tier-1 (Scale-Adaptive Direct Match):** Mencocokkan klaim angka LLM langsung terhadap output kueri DuckDB-WASM.
   - **Tier-2 (First-Order Algebraic Closure):** Memverifikasi angka hasil operasi selisih ($\Delta$), penjumlahan ($\Sigma$), dan komplemen persentase ($100\% - g$).
   - **Tier-3 (Semantic Polarity & Statistical Significance Guard):** Mendeteksi kontradiksi arah korelasi Pearson $r$ dan signifikansi $p_{\text{adj}} < 0.05$.
   - **Closed-Loop Auto-Repair:** Memperbaiki respons secara otomatis apabila skor verifikasi numerik di bawah ambang batas.

3. **Novelty 3 — Benjamini–Hochberg FDR Correction, Simpson's Paradox Detector, & FNV-1a Provenance Hash (`src/core/profiling/testHypothesis.ts`, `analyzeCorrelations.ts`, & `src/core/agent/trace.ts`):**
   - Uji-t dua sampel Welch (*unequal variances*), ukuran efek Cohen's $d$, koreksi *False Discovery Rate* Benjamini–Hochberg ($q$-value), dan pergeseran median ($\Delta\text{Median}$).
   - Deteksi otomatis pembalikan arah korelasi subgrup (*Simpson's Paradox*).
   - Sidik jari kriptografis ringan 32-bit **FNV-1a Provenance Hash** untuk audit reprodusibilitas.

4. **Universal 4-Role AI Data Workbench (`src/core/agent/localSynthesis.ts` & `src/features/chat/MessageRenderer.tsx`):**
   - 4 Kartu Peran Profesi: **Data Analyst** (Statistik & Uji $H_0$), **Data Scientist** (Rekomendasi Model ML, Matriks Seleksi Algoritma, Simulasi Skor SQL & Kode Python), **Data Engineer** (Audit Hygiene Score, Outlier $1.5\times\text{IQR}$, Pipeline ETL SQL & Pandas), dan **Admin & Eksekutif** (Tabel Rekapitulasi, 10 Baris Prioritas, & Insight Strategis BOD).

5. **Fitur Ekspor Akademik & Praktis (`src/features/chat/MessageBubble.tsx`, `MermaidBlock.tsx`, & `ChatInput.tsx`):**
   - **Visual Forensic Privacy & Hybrid Offloading Inspector** (klik badge `🔒 100% Private`).
   - **Interactive 3-Tier Numerical Verification Audit Inspector** (klik badge `✓ Verified`).
   - **1-Click Export Bab 4 Tesis (`.md`) & Copy Tabel LaTeX Booktabs (`.tex`)**.
   - **Auto-Attach Multi-Sheet Excel (`.xlsx`) & CSV** setiap kali meminta grafik/bar/pie chart.
   - **Asynchronous Prompt Queue** (bisa mengetik dan mengantrikan prompt berikutnya saat AI sedang bekerja).
