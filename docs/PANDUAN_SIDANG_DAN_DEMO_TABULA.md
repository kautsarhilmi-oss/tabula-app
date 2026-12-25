# PANDUAN DEMO LIVE 5 MENIT & AMUNISI TANYA-JAWAB SIDANG TESIS
**Platform: Tabula (https://tabula.web.id)**
**Judul Tesis:** *Arsitektur Hibrida Large Language Model dan In-Browser Database untuk Analisis Data Tabular Terproteksi Privasi dengan Verifikasi Numerik Otomatis*

---

## BAGIAN 1: SKENARIO DEMO LIVE 5 MENIT SAAT SIDANG (URUT & ANTI-GAGAL)

Tujuan demo adalah membuat dosen penguji langsung melihat bahwa sistem ini **nyata, publik, cepat, menjaga privasi 100% di browser, dan bebas halusinasi angka** tanpa membuat mereka bingung dengan terlalu banyak tombol.

### Opsi Cepat (1-Klik Anti-Panik): Tombol "Mode Demo Sidang"
- Di halaman awal (atau di panel Audit/Trace kanan atas), tersedia tombol **"Mode Demo Sidang (3 Skenario)"**.
- Sekali klik, sistem otomatis memuat dataset uji tesis (bila belum ada) dan menjalankan 3 skenario inti berurutan secara otomatis (Audit Kebersihan Data & PII Shield $\rightarrow$ Uji Hipotesis Welch + Benjamini–Hochberg FDR $\rightarrow$ Agregasi Segmen & Grafik Terverifikasi).
- Jika browser sempat ter-refresh saat sidang, klik **"Pulihkan Sesi Terakhir"** untuk mengembalikan tabel (`.csv`, `.tsv`, `.xlsx`, `.parquet`, `.json`, `.ndjson` $\le 50\text{ MB}$) langsung dari penyimpanan lokal `IndexedDB` tanpa unggah ulang.

### Menit 1 — Pembukaan & Ingesti Lokal 0-Upload
1. Buka **https://tabula.web.id** di layar proyektor.
2. Sampaikan ke penguji:
   > *"Bapak/Ibu Penguji, sistem penelitian saya bernama **Tabula** dan sudah digelar secara publik di `tabula.web.id`. Berbeda dengan ChatGPT Data Analyst yang mengharuskan kita mengunggah seluruh file rahasia ke server luar, di Tabula seluruh pemrosesan database berjalan 100% di dalam RAM browser pengguna menggunakan WebAssembly (`DuckDB-WASM`)."*
3. Klik **"Coba dengan Data Contoh"** (atau unggah `DATASET_UJI_LENGKAP_TESIS.xlsx` / `.csv` / `.parquet` yang sengaja berisi kolom `email`, `customer_id`, **50 baris duplikat**, **80 sel kosong**, dan **outlier ekstrem**). Bila mengunggah lebih dari satu tabel, tunjukkan sekilas **Guided JOIN Builder** (`INNER` / `LEFT` / `FULL JOIN` lintas pasangan tabel).
4. Tunjukkan tabel langsung terbuka dalam hitungan milidetik di browser.

### Menit 2 — Bukti Novelty 1 (Zero-Row Privacy & Deteksi Kualitas Data Jujur)
1. Klik kartu saran pertama: **`[Cek Kebersihan Data]`** (atau ketik: *"Apakah data ini sudah siap pakai?"*).
2. Tunjukkan bahwa AI langsung menjawab jujur dan ringkas: menemukan tepat **50 baris ganda**, **sel kosong (`NULL`)**, serta **nilai ekstrem $1,5\times\text{IQR}$** tanpa mengirimkan satu baris pun data nasabah (`email` dan `customer_id` otomatis disensor di browser dengan $\text{PRR} > 99\%$).
3. Klik tombol **"Rapikan Data Otomatis"** (1-Click Auto-Clean) $\rightarrow$ tunjukkan duplikat hilang & sel kosong terisi *median/modus*, lengkap dengan tombol **"Kembalikan Semula (Undo)"**.

### Menit 3 — Bukti Novelty 3 (Korelasi & Uji Hipotesis Statistik Ketat)
1. Minta analisis faktor penentu / uji hipotesis:
   > *"Jalankan uji hipotesis statistik pada churn_status untuk melihat variabel mana yang benar-benar signifikan dan mana yang hanya kebetulan/noise."*
2. Tunjukkan tabel hasil **Welch's t-test + Cohen's d + Benjamini–Hochberg FDR**:
   - Variabel bisnis nyata (`support_tickets_count`, `satisfaction_score`, `response_delay_minutes`) berstatus **Tolak $H_0$ (Signifikan)**.
   - Variabel jebakan `random_noise_index` ($q = 0,5053 \ge 0,05$) secara akurat berstatus **Gagal Tolak $H_0$ (Tidak Signifikan)**.

### Menit 4 — Bukti Novelty 2 (3-Tier Numerical Verification & Grafik/Ekspor)
1. Tunjukkan indikator verifikasi angka dan grafik perbandingan kategori yang langsung terbentuk.
2. Jelaskan singkat:
   > *"Setiap angka yang ditulis LLM di layar ini—baik angka langsung dari SQL (Tier-1), angka hasil selisih antar-kelompok (Tier-2), maupun klaim kata 'signifikan / tidak signifikan' (Tier-3)—diaudit otomatis dalam `< 1 milidetik` terhadap hasil asli DuckDB. Kalau meleset di bawah 90%, sistem otomatis melakukan Closed-Loop Auto-Repair sebelum ditampilkan."*
3. Tunjukkan kelengkapan ekspor profesional: **Unduh Excel (`.xlsx`)**, **Unduh Parquet (`.parquet`)**, serta **Cetak PDF + Grafik** / **Word (`.doc`)** yang otomatis menyertakan galeri grafik SVG tajam.

### Menit 5 — Bukti Eksperimen Ilmiah Reprodusibel (Mode Audit / CLI Benchmark)
1. Tunjukkan bahwa eksperimen pada Bab 4 (Tabel Studi Ablasi S1–S5, evaluasi faithfulness otomatis `npm run evaluate:faithfulness` pada `benchmark-results/faithfulness-evaluation.json` dengan rata-rata **99,6% faithfulness** pada sintesis lokal deterministik L1–L5 / **236 dari 237 klaim** terverifikasi, **0 kontradiksi semantik**, dalam rata-rata **107 ms** & **0 baris mentah keluar**, serta skalabilitas hingga **500.000 baris** dalam **42,9 ms**) dapat direproduksi kapan saja lewat satu perintah CLI.

---

## BAGIAN 2: 7 PERTANYAAN TERSULIT DOSEN PENGUJI & JAWABAN TELAKNYA

### Pertanyaan 1: *"Kalau LLM tidak dikirimi baris data mentah sama sekali (0 baris), bagaimana LLM bisa tahu cara menganalisis datanya dengan benar?"*
**Jawaban:**
> *"Melalui kontribusi pertama penelitian ini, Bapak/Ibu, yaitu **Single-Pass Vectorized Statistical Sketching**. Sebelum LLM menyusun rencana kueri, DuckDB-WASM memindai seluruh baris di RAM lokal dalam satu kueri vektor untuk mengekstrak parameter bentuk distribusi: `mean`, `median`, `standar deviasi`, kuartil `Q1/Q3`, `IQR`, momen kemencengan ke-3 (`skewness`), serta `Shannon Entropy` untuk kategori, sambil menyensor kolom PII. Jadi LLM menerima 'peta statistik' berukuran hanya ~1,4 KB, kemudian LLM mengirim kueri SQL ke browser untuk menghitung angka eksaknya."*

### Pertanyaan 2: *"Apa bedanya perlindungan privasi Tabula dengan Differential Privacy (DP)?"*
**Jawaban:**
> *"Differential Privacy melindungi privasi dengan cara menambahkan derau acak (*random noise* Laplace/Gaussian) ke hasil kueri, sehingga akurasi angka laporan keuangan atau medis menjadi tidak eksak. Sebaliknya, pada arsitektur hibrida Tabula, komputasi berlangsung di perangkat pemilik data sendiri (*client-side WebAssembly*) dan hanya metadata skema agregat non-PII yang dikirim ke LLM. Hasilnya, kita mendapatkan **0 eksposur baris mentah** sekaligus **akurasi matematis 100% eksak tanpa distorsi noise**."*

### Pertanyaan 3: *"Kenapa verifikasi angkanya harus 3-Tier? Kenapa tidak dicek pakai pencocokan angka biasa (exact string match) saja?"*
**Jawaban:**
> *"Pencocokan teks biasa gagal pada dua kasus nyata, Bapak/Ibu:*
> *1. Saat menjelaskan tabel, LLM sering menghitung selisih antar-segmen yang benar secara matematis—misalnya pelanggan Loyal 780 dan Churn 470, lalu LLM menulis 'selisih 310 pelanggan' atau '1.200 baris unik' (dari 1.250 dikurangi 50 duplikat). Angka `310` dan `1.200` tidak muncul sebagai sel tunggal di SQL, sehingga pencocokan naif akan salah menuduhnya halusinasi. **Tier-2 (First-Order Algebraic Closure)** memvalidasi operasi $|g_i - g_j|$, $g_i + g_j$, dan $100\% - g$ secara deterministik dalam `< 1 ms`.*
> *2. Kadang angkanya ditulis benar (`p = 0,505`), tetapi kalimat kesimpulan LLM salah mengatakan 'berpengaruh signifikan'. Itu sebabnya diperlukan **Tier-3 (Semantic Polarity & Significance Contradiction Guard)**."*

### Pertanyaan 4: *"Bagaimana kalau pengguna mengunggah kolom rahasia yang namanya bukan `email` atau `nik`, misalnya `kode_pasien_rs`?"*
**Jawaban:**
> *"Sistem redaksi PII kami bekerja dengan **dua lapis deteksi**, Bapak/Ibu. Lapis pertama adalah pencocokan leksikal nama atribut (`nik`, `ktp`, `email`, `telepon`, `rekening`, dll.). Lapis kedua adalah **deteksi Quasi-Identifier berbasis rasio kardinalitas**: setiap kolom teks non-numerik dan non-tanggal dengan ukuran sampel $N \ge 20$ yang memiliki rasio keunikan $\delta_j / N > 0,85$ otomatis diklasifikasikan sebagai pengidentifikasi individu dan disensor penuh di dalam browser. Hal ini terbukti pada Bab 4 di mana kolom `customer_id` (rasio unik 0,96) otomatis disensor meskipun namanya tidak memuat kata `nik` atau `email`."*

### Pertanyaan 5: *"Seberapa besar batas data yang sanggup diolah di dalam browser? Apakah browser tidak hang?"*
**Jawaban:**
> *"Ada dua pengaman arsitektural yang kami terapkan: pertama, DuckDB-WASM berjalan di dalam **Web Worker** terpisah, sehingga antarmuka utama (UI thread) tidak membeku saat memindai data. Kedua, pada eksperimen skalabilitas Bab 4 di perangkat konsumen RAM 8 GB, pemindaian vektor kuartil & korelasi pada **250.000 baris** selesai dalam **23,6 ms** dan pada **500.000 baris (66,45 MB)** selesai dalam **42,9 ms** dengan memori RSS sekitar 863 MB. Batas praktis arsitektur Wasm 32-bit di tab browser saat ini berada di kisaran 1–2 juta baris, dan telah kami catat secara transparan pada subbab Keterbatasan Penelitian & Saran (ekspansi ke OPFS/Wasm64)."*

### Pertanyaan 6: *"Mengapa pada Uji Hipotesis menggunakan Welch's t-test dan Benjamini–Hochberg FDR, bukan Student's t-test biasa?"*
**Jawaban:**
> *"(1) Pada data bisnis nyata, ukuran sampel dan varians antar-kelompok hampir selalu timpang (misalnya pada dataset uji kami: 780 pelanggan Loyal vs 470 pelanggan Churn dengan standar deviasi waktu respon yang jauh berbeda). **Welch's t-test** tidak mengasumsikan kesamaan varians (*homoscedasticity*) sehingga jauh lebih valid dibanding Student's t-test.*
> *(2) Karena sistem menguji seluruh fitur numerik secara simultan terhadap variabel target, pengujian berulang (*multiple hypothesis testing*) menaikkan risiko positif palsu (Error Tipe-I). Koreksi **Benjamini–Hochberg False Discovery Rate (q-value)** disertai ukuran efek **Cohen's d** memastikan fitur acak seperti `random_noise_index` tidak salah diklaim signifikan."*

### Pertanyaan 7: *"Mana komponen kebaruan yang pengaruhnya paling besar berdasarkan eksperimen Anda?"*
**Jawaban:**
> *"Berdasarkan Studi Ablasi 5-Konfigurasi (Tabel 4.6 Bab 4), ketiganya memegang peran pada dimensi metrik yang berbeda:*
> *- Untuk **keberhasilan eksekusi kueri (ESR)**, kontributor terbesar adalah **Self-Healing SQL** yang menaikkan ESR dari 76,0% menjadi **100,0%**.*
> *- Untuk **akurasi faktual laporan (NFS)**, kontributor terbesar adalah **3-Tier Closed-Loop Verifier** yang menaikkan NFS dari 81,4% menjadi **98,8%** dan menekan kontradiksi semantik menjadi 0.*
> *- Untuk **efisiensi kecepatan & ketepatan metodologi statistik**, **Vectorized Statistical Sketching** memangkas jumlah langkah kueri eksplorasi hampir separuhnya dan mencegah bias rata-rata pada data miring."*
