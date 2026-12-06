# NASKAH PROPOSAL TESIS MAGISTER (S2)
## BIDANG ILMU KOMPUTER / TEKNIK INFORMATIKA

---

**JUDUL TESIS (BAHASA INDONESIA):**
> **Arsitektur Hibrida *Large Language Model* dan *In-Browser Database* untuk Analisis Data Tabular Terproteksi Privasi dengan Verifikasi Numerik Otomatis (Studi Pengembangan Platform *Tabula*)**

**JUDUL PUBLIKASI INTERNASIONAL (*ENGLISH TITLE*):**
> *Tabula: A Hybrid In-Browser Analytical Database and Large Language Model Architecture for Privacy-Preserving Tabular Data Analytics with Three-Tier Closed-Loop Numerical Verification*

**URL Sistem Produksi (*Live Deployment*):** https://tabula.web.id

---

## DAFTAR ISI

* **BAB 1 PENDAHULUAN**
  * 1.1 Latar Belakang Masalah
  * 1.2 Identifikasi dan Perumusan Masalah (*Research Gaps*)
  * 1.3 Pertanyaan Penelitian (*Research Questions*)
  * 1.4 Tujuan Penelitian
  * 1.5 Kontribusi Ilmiah dan Kebaruan Penelitian (*Scientific Novelty*)
  * 1.6 Batasan Masalah (*Scope and Delimitations*)
  * 1.7 Manfaat Penelitian (Teoretis dan Praktis)
  * 1.8 Sistematika Penulisan Tesis
* **BAB 2 TINJAUAN PUSTAKA DAN LANDASAN TEORI**
  * 2.1 Tinjauan Penelitian Terdahulu (*State-of-the-Art Review*)
    * 2.1.1 Sistem *Text-to-SQL* dan Penalaran Tabel Berbasis *Large Language Model*
    * 2.1.2 Agen Analitik Data Otonom (*Autonomous Data Science Agents*)
    * 2.1.3 Pelestarian Privasi Data dan Redaksi Identitas Pribadi (PII) pada Komputasi AI
    * 2.1.4 Fenomena Halusinasi Numerik (*Numerical Hallucination*) dan Verifikasi Faktualitas
    * 2.1.5 Matriks Perbandingan Penelitian Terdahulu dan Posisi Penelitian
  * 2.2 Landasan Teori
    * 2.2.1 Paradigma *Tool-Augmented Large Language Models* (*ReAct*)
    * 2.2.2 Mesin Basis Data Kolumnar *In-Browser* Berbasis *WebAssembly* (*DuckDB-WASM*)
    * 2.2.3 Karakterisasi Statistik Vektor: Momen Kemencengan (*Skewness*), Pagar Kuartil Tukey ($1.5 \times \text{IQR}$), dan Entropi Shannon
    * 2.2.4 Analisis Korelasi Pearson, Peramalan Regresi Linear Lokal (*Windowed OLS*), dan Inferensi Hipotesis Terkontrol-FDR
    * 2.2.5 Pemulihan Kueri Mandiri (*SQL Self-Healing*) dan Verifikasi Deterministik Lingkar-Tertutup (*Closed-Loop Verification*)
  * 2.3 Kerangka Pemikiran Penelitian (*Conceptual Framework*)
  * 2.4 Hipotesis Penelitian
* **BAB 3 METODOLOGI PENELITIAN DAN PERANCANGAN SISTEM**
  * 3.1 Metode dan Alur Tahapan Penelitian (*Research Workflow*)
  * 3.2 Arsitektur Sistem Hibrida *Tabula* (*Hybrid Client-WASM & Stateless Cloud LLM*)
  * 3.3 Perancangan Metodologis Kebaruan Utama (*Core Algorithmic Contributions*)
    * 3.3.1 *Single-Pass Vectorized Statistical Sketching*, *Zero-Row Privacy*, dan *Automated PII Redaction*
    * 3.3.2 *Three-Tier Closed-Loop Numerical & Semantic Faithfulness Verification*
    * 3.3.3 *Compiler-Guided Self-Healing SQL Execution* dan Analitik Vektor Lokal (Deteksi Anomali $1.5\times\text{IQR}$, Korelasi Pearson $r$, Uji Hipotesis, dan *Local Linear Forecasting*)
  * 3.4 Perancangan Rekayasa Fitur Fungsional Platform *Tabula*
    * 3.4.1 Pembersihan Data Atomik Satu-Klik dengan Mekanisme Pemulihan (*1-Click Atomic Auto-Clean & Rollback Undo*)
    * 3.4.2 Penggabungan Multi-Berkas Relasional Otomatis (*Automated Multi-File Relational JOIN*)
    * 3.4.3 Konsol Eksekusi SQL Langsung (*Direct SQL Console*) dan Pratinjau Tabel Terpaginasi
    * 3.4.4 Subsistem Pelaporan dan Ekspor Multi-Format (CSV, Buku Kerja Excel + Grafik, dan Laporan Reprodusibel PDF/Markdown)
    * 3.4.5 Panel Audit Sistem dan Pengendali Mode Ablasi (*System Audit & Ablation Lab*)
  * 3.5 Spesifikasi Dataset Uji dan Protokol *5-Level Analytical Benchmark Suite* (L1–L5)
  * 3.6 Rancangan Skenario Pengujian Studi Ablasi (*Ablation Study*) dan Metrik Evaluasi
  * 3.7 Lingkungan Implementasi dan Penggelaran Sistem (*Deployment Environment*)
  * 3.8 Jadwal Pelaksanaan Penelitian
* **DAFTAR PUSTAKA**

---
---

# BAB 1
# PENDAHULUAN

## 1.1 Latar Belakang Masalah

Transformasi digital lintas industri telah menghasilkan akumulasi data tabular terstruktur—seperti catatan transaksi keuangan, log operasional rantai pasok, rekam medis klinis, hingga survei kepuasan pelanggan—dalam volume yang masif. Kemampuan untuk membersihkan data, mengekstraksi pola korelasi, mendeteksi anomali, meramalkan tren masa depan (*forecasting*), serta menguji hipotesis statistik secara cepat dan akurat menjadi prasyarat utama dalam pengambilan keputusan berbasis bukti (*evidence-based decision making*). Akan tetapi, alur kerja analitik data konvensional menuntut penguasaan teknis berlapis, mulai dari pemrograman *Structured Query Language* (SQL), rekayasa pembersihan data (*Extract, Transform, Load* / ETL), hingga pemodelan statistika inferensial. Hambatan kompetensi teknis ini menciptakan kesenjangan aksesibilitas (*analytical bottleneck*) bagi analis bisnis, administrator operasional, peneliti domain non-komputasi, maupun pengambil keputusan eksekutif.

Perkembangan pesat *Large Language Models* (LLM) telah melahirkan paradigma baru berupa agen analitik data berbasis kecerdasan buatan (*AI-driven data analytics agents*). Dengan memanfaatkan kemampuan pemahaman bahasa alami dan pembangkitan kode (*tool-augmented code generation*), pengguna dapat berinteraksi dengan dataset kompleks hanya melalui instruksi percakapan sehari-hari. Meskipun menjanjikan demokratisasi analitik data, adopsi layanan analitik AI komersial berbasis komputasi awan (*cloud-based AI data analysts*) pada lingkungan institusional dan riset menghadapi **tiga persoalan fundamental** yang belum terpecahkan secara utuh: risiko kebocoran privasi data mentah beserta informasi identitas pribadi (*Personally Identifiable Information* / PII), kerentanan halusinasi numerik pasca-eksekusi (*numerical hallucination*), serta kerapuhan eksekusi kueri analitik pada skema dunia nyata.

Persoalan pertama adalah **dilema antara perlindungan privasi data dan kesadaran distribusi statistik (*privacy versus distributional awareness trade-off*)**. Layanan analitik LLM berbasis *cloud* umumnya mewajibkan pengguna mengunggah seluruh berkas CSV atau Excel mentah ke peladen (*server*) eksternal agar model dapat membaca isi baris data dan menjalankan skrip analisis di wadah komputasi jarak jauh (*remote sandbox*). Praktik ini menyebabkan paparan data mentah sebesar 100%, yang berpotensi melanggar regulasi perlindungan data seperti Undang-Undang Pelindungan Data Pribadi (UU PDP) Nomor 27 Tahun 2022 di Indonesia maupun *General Data Protection Regulation* (GDPR) di tingkat global, terutama ketika tabel memuat atribut sensitif atau *quasi-identifier* (seperti Nomor Induk Kependudukan/NIK, alamat surat elektronik, nomor telepon, nomor rekening, atau nama lengkap). Selain risiko regulasi, pengunggahan berkas berukuran ratusan ribu baris ke peladen eksternal menimbulkan beban latensi jaringan serta terbentur batasan jendela konteks (*context window*). Sebaliknya, pendekatan *Text-to-SQL* tradisional yang berupaya melindungi privasi dengan hanya mengirimkan daftar nama kolom dan tipe data (*bare schema*) ke LLM justru mengakibatkan **kebutaan distribusi (*distributional blindness*)**. Tanpa mengetahui derajat kemencengan distribusi (*skewness*), proporsi sel kosong (`NULL`), jumlah baris ganda, maupun keragaman kategori (*entropy*), LLM kerap menyusun kueri yang bias secara metodologis—misalnya menggunakan rata-rata aritmetika pada distribusi yang sangat miring akibat nilai pencilan (*outliers*).

Persoalan kedua adalah **fenomena halusinasi numerik pasca-eksekusi (*post-execution numerical hallucination*)**. Secara arsitektural, LLM merupakan model pembangkit token probabilistik (*autoregressive probabilistic model*), bukan mesin komputasi deterministik. Literatur *Text-to-SQL* selama ini mayoritas hanya mengukur keberhasilan sintaksis dan eksekusi kueri (*execution accuracy*). Padahal, dalam sistem analitik *end-to-end*, keberhasilan eksekusi SQL harus diikuti oleh tahap sintesis laporan naratif oleh LLM. Pada tahap penerjemahan tabel hasil kueri menjadi teks penjelasan inilah LLM berisiko melakukan distorsi faktual: salah menyalin angka desimal, keliru mengonversi rasio ke persentase, membulatkan angka di luar batas kewajaran, atau menyimpulkan hasil uji statistik yang bertentangan dengan nilai-$p$ (*p-value*) aktual. Lebih jauh lagi, pengecekan pencocokan teks secara naif (*exact string matching*) tidak memadai karena LLM sering kali menyajikan angka turunan yang sah secara matematis—seperti selisih antar-segmen ($\Delta = |g_1 - g_2|$) atau komplemen persentase ($100\% - g$)—yang tidak tertulis secara eksplisit sebagai sel tunggal pada tabel hasil kueri.

Persoalan ketiga adalah **kerapuhan eksekusi kueri analitik (*syntactic fragility*) dan ketergantungan berlebih pada LLM untuk operasi analitik rutin**. Ketika LLM menghasilkan kueri SQL satu-langkah (*single-shot SQL*) pada tabel dengan nama kolom berspasi, tipe tanggal tidak seragam, atau penggabungan multi-berkas (*multi-table JOIN*), kegagalan kompilasi (*binder/parser error*) sering terjadi dan menghentikan alur analisis pengguna. Di samping itu, untuk tugas-tugas deterministik berfrekuensi tinggi—seperti pembersihan duplikat dan nilai kosong, deteksi anomali kuartil, analisis korelasi, hingga peramalan tren deret waktu linear—pemanggilan LLM berulang kali menimbulkan pemborosan token dan latensi yang seharusnya dapat dieksekusi secara instan di sisi klien.

Berangkat dari ketiga permasalahan tersebut, penelitian tesis ini merancang, mengimplementasikan, dan mengevaluasi sebuah arsitektur sistem analitik data hibrida bernama **Tabula** (tersedia secara langsung pada lingkungan produksi **https://tabula.web.id**). **Tabula** mengintegrasikan mesin basis data analitik kolumnar di dalam peramban web (**DuckDB-WASM** berbasis *WebAssembly*) dengan orkestrasi penalaran **Multi-Provider LLM** melalui pendekatan *Zero-Row Privacy*. Seluruh berkas tabular diproses 100% di dalam memori RAM peramban klien tanpa pernah mengunggah baris data mentah ke peladen eksternal, serta diperkuat oleh mekanisme **Automated PII Redaction** yang menyensor atribut identitas sensitif maupun kolom teks berkardinalitas tinggi secara otomatis di tingkat peramban.

Secara ilmiah, sistem **Tabula** mengajukan tiga kontribusi kebaruan (*novelty*) yang saling terintegrasi: (1) **Single-Pass Vectorized Statistical Sketching & Automated PII Redaction**, yang mengekstrak parameter distribusi lengkap (mean, median, simpangan baku, kuartil, rentang interkuartil/IQR, kemencengan/*skewness*, dan entropi Shannon) beserta analitik lokal vektor untuk deteksi anomali pagar Tukey ($1.5\times\text{IQR}$), korelasi Pearson ($r$), dan peramalan regresi linear lokal berbasis fungsi jendela OLAP (`REGR_SLOPE`, `REGR_INTERCEPT`, `REGR_R2`); (2) **Compiler-Guided Self-Healing SQL Execution**, yang memulihkan kegagalan kueri SQL secara otonom melalui injeksi petunjuk skema kompilator; serta (3) **Three-Tier Closed-Loop Numerical Verification**, yang mengaudit setiap klaim angka dan polaritas signifikansi statistik pada narasi LLM terhadap jejak *ground-truth* DuckDB (mencakup pencocokan skala-adaptif, penutupan aljabar orde pertama, dan konsistensi semantik) disertai perbaikan mandiri otomatis (*auto-repair*) sebelum laporan disajikan. Selain ketiga pilar algoritmik tersebut, **Tabula** dilengkapi kapabilitas rekayasa fungsional terpadu berupa **Mode Ablasi (Audit Sistem)** untuk eksperimen ilmiah terukur, **Konsol SQL Langsung**, **Multi-File JOIN Otomatis**, **Pembersihan Data 1-Klik Atomik dengan fitur Undo**, serta **Ekspor Laporan Multi-Format (PDF, Excel dengan Grafik, dan CSV)**.

---

## 1.2 Identifikasi dan Perumusan Masalah (*Research Gaps*)

Berdasarkan analisis terhadap keterbatasan sistem eksisting dan literatur terkini, permasalahan penelitian ini dirumuskan ke dalam tiga kesenjangan riset (*research gaps*) utama:

1. **Kesenjangan Privasi Baris Data dan Perlindungan PII vs. Kesadaran Distribusi Statistik:**
   Platform analitik AI berbasis *cloud* mengekspos baris data mentah dan atribut PII ke peladen eksternal ($\text{Privacy Reduction Ratio} = 0\%$), sedangkan sistem *Text-to-SQL* berbasis *bare schema* kehilangan konteks bentuk distribusi data (*skewness*, pencilan, duplikasi, dan entropi kategori). Diperlukan mekanisme *in-browser vectorized statistical sketching* dengan redaksi PII otomatis yang mampu menyuplai konteks statistik kaya kepada LLM tanpa mengirimkan satu baris pun data mentah keluar dari peramban.
2. **Kesenjangan Verifikasi Faktualitas Numerik Multi-Tingkat Pasca-Eksekusi:**
    Evaluasi agen analitik berbasis LLM selama ini berfokus pada keberhasilan eksekusi kueri SQL, namun belum memiliki mekanisme verifikasi deterministik lingkar-tertutup (*closed-loop*) yang mampu memvalidasi angka langsung, angka hasil derivasi aljabar ($\Delta$ dan komplemen persentase), sekaligus polaritas klaim signifikansi statistik terhadap jejak eksekusi basis data lokal secara waktu-nyata (*real-time*).
3. **Kesenjangan Ketahanan Eksekusi Kueri dan Kemandirian Analitik Vektor di Sisi Klien:**
   Pembangkitan kueri SQL analitik kompleks oleh LLM rentan mengalami kegagalan sintaksis/skema tanpa mekanisme pemulihan terpandu kompilator, serta belum mengoptimalkan kapabilitas mesin OLAP *WebAssembly* untuk menjalankan pembersihan data atomik (*deduplication & imputation* dengan *rollback*), penggabungan multi-tabel otomatis, deteksi anomali $1.5\times\text{IQR}$, korelasi Pearson, dan peramalan linear lokal (`REGR_SLOPE` / `REGR_R2`) secara mandiri di dalam peramban.

---

## 1.3 Pertanyaan Penelitian (*Research Questions*)

Mengacu pada perumusan masalah di atas, penelitian ini menetapkan empat pertanyaan penelitian (*Research Questions* / RQ) sebagai berikut:

* **RQ1:** Bagaimana merancang mekanisme *Single-Pass Vectorized Statistical Sketching* yang dipadukan dengan *Zero-Row Privacy* dan *Automated PII Redaction* pada DuckDB-WASM sehingga menghasilkan rasio reduksi eksposur data (*Privacy Reduction Ratio* / $\text{PRR}$) $> 99,9\%$ tanpa mengorbankan kesadaran distribusi statistik LLM?
* **RQ2:** Bagaimana merumuskan algoritma *Three-Tier Closed-Loop Numerical Verification* untuk mendeteksi dan mengoreksi halusinasi angka maupun kontradiksi signifikansi statistik pada narasi LLM terhadap hasil deterministik DuckDB hingga mencapai *Numerical Faithfulness Score* ($\text{NFS}$) $\ge 90\%$?
* **RQ3:** Bagaimana mengintegrasikan *Self-Healing SQL Execution* serta modul analitik vektor lokal (deteksi anomali $1.5\times\text{IQR}$, korelasi Pearson $r$, uji hipotesis terkontrol Benjamini–Hochberg FDR, peramalan linear `REGR_SLOPE`/`REGR_R2`, pembersihan data 1-klik + *undo*, dan *multi-file JOIN* otomatis) di dalam arsitektur peramban **Tabula** untuk memaksimalkan *Execution Success Rate* ($\text{ESR}$) dan efisiensi latensi?
* **RQ4:** Seberapa signifikan kontribusi masing-masing komponen kebaruan (*Statistical Sketching*, *Self-Healing SQL*, dan *Closed-Loop Numerical Verification*) berdasarkan pengujian studi ablasi (*ablation study*) pada lima tingkat kompleksitas tugas analitik (Level L1 hingga L5)?

---

## 1.4 Tujuan Penelitian

Secara umum, penelitian ini bertujuan menghasilkan arsitektur dan implementasi platform analitik data cerdas **Tabula** yang menjamin privasi data lokal di sisi klien serta akurasi numerik yang terverifikasi secara deterministik. Secara khusus, tujuan penelitian ini meliputi:

1. Merancang dan mengimplementasikan operator *Single-Pass Vectorized Statistical Sketching* dengan *Zero-Row Privacy* dan *Automated PII/Quasi-Identifier Redaction* di dalam mesin *in-memory* DuckDB-WASM.
2. Merumuskan dan membangun algoritma *Three-Tier Closed-Loop Numerical Verification* beserta mekanisme koreksi mandiri (*auto-repair*) untuk menjamin kesesuaian angka narasi LLM terhadap hasil kueri basis data.
3. Mengembangkan mesin eksekusi *Compiler-Guided Self-Healing SQL* serta perkakas analitik vektor lokal yang mencakup deteksi pencilan $1.5\times\text{IQR}$, korelasi Pearson ($r$), uji hipotesis inferensial, peramalan regresi linear (`REGR_SLOPE` / `REGR_R2`), pembersihan data 1-klik dengan *backup/undo*, konsol SQL langsung, *multi-file JOIN* otomatis, dan ekspor multi-format (PDF/Excel/CSV).
4. Mengevaluasi kinerja arsitektur **Tabula** secara kuantitatif melalui fitur **Audit Sistem (Mode Ablasi)** menggunakan protokol *5-Level Benchmark Suite* (L1–L5) ditinjau dari metrik $\text{PRR}$, $\text{ESR}$, $\text{NFS}$, dan latensi eksekusi.

---

## 1.5 Kontribusi Ilmiah dan Kebaruan Penelitian (*Scientific Novelty*)

Penelitian tesis ini memberikan tiga kontribusi ilmiah utama pada bidang rekayasa kecerdasan buatan hibrida (*Neuro-Symbolic / Tool-Augmented AI*) dan sistem basis data analitik sisi klien:

1. **Arsitektur *Zero-Row Privacy* dengan *Single-Pass Vectorized Statistical Sketching* & *Automated PII Redaction*:**
   Memformalkan ekstraksi vektor ciri distribusi ($\mu, \text{Median}, \sigma, Q_{0.25}, Q_{0.75}, \text{IQR}, \gamma_1, H_{\text{norm}}$) dalam satu pemindaian kolumnar di peramban yang dikombinasikan dengan penyensoran otomatis kolom PII dan *quasi-identifier* berkardinalitas tinggi ($\delta_j / N > 0,85$), menghasilkan rasio perlindungan privasi $\text{PRR} > 99,9\%$ dengan nol eksposur baris mentah.
2. **Algoritma *Three-Tier Closed-Loop Numerical & Semantic Verification*:**
   Mengusulkan metode audit faktualitas pasca-eksekusi berkecepatan tinggi ($< 2\text{ ms}$) yang memverifikasi: (a) *Tier-1* pencocokan angka langsung dengan toleransi skala-adaptif dan pembulatan multi-presisi, (b) *Tier-2* penutupan aljabar orde pertama untuk selisih pasangan metrik dan komplemen persentase, serta (c) *Tier-3* penjaga konsistensi polaritas signifikansi statistik, yang terhubung dalam lingkar umpan balik perbaikan otomatis (*closed-loop auto-repair*).
3. **Konsolidasi *Self-Healing SQL* dan Komputasi Analitik-Prediktif Vektor di *WebAssembly*:**
   Menyatukan pemulihan ralat sintaksis SQL berbasis petunjuk kompilator dengan eksekusi analitik lokal tanpa latensi jaringan, meliputi deteksi anomali $1.5\times\text{IQR}$, matriks korelasi Pearson ($r$), inferensi multi-hipotesis (*Welch's t-test*, *Cohen's d*, dan kontrol FDR Benjamini–Hochberg), serta peramalan deret waktu linear lokal berbasis operator regresi jendela SQL (`REGR_SLOPE`, `REGR_INTERCEPT`, `REGR_R2`).

---

## 1.6 Batasan Masalah (*Scope and Delimitations*)

Agar ruang lingkup penelitian terfokus dan eksperimen dapat direproduksi secara terukur, penelitian ini menetapkan batasan-batasan berikut:

1. **Format Masukan Data:** Sistem menerima berkas data tabular terstruktur dalam format *Comma-Separated Values* (`.csv`), *Tab-Separated Values* (`.tsv`), serta buku kerja Microsoft Excel (`.xlsx` dan `.xls`).
2. **Kapasitas Memori Peramban Klien:** Seluruh pemrosesan basis data berlangsung di dalam alokasi memori linier *WebAssembly* pada peramban web modern (dioptimalkan untuk ukuran dataset mulai dari ratusan hingga kisaran $10^5 - 10^6$ baris per sesi aktif, dengan batas perhitungan deduplikasi otomatis instan pada $\le 250.000$ baris demi menjaga responsivitas antarmuka).
3. **Metode Peramalan Lokal (*Forecasting*):** Modul peramalan deret waktu tanpa-LLM (*zero-LLM local forecasting*) diimplementasikan menggunakan model regresi tren linear kuadrat terkecil (*Ordinary Least Squares* / OLS) berbasis agregasi bulanan (`REGR_SLOPE`, `REGR_INTERCEPT`, dan koefisien determinasi `REGR_R2`) untuk menangkap arah kecenderungan jangka pendek.
4. **Cakupan Verifikasi Faktualitas:** Algoritma verifikasi tertutup memfokuskan validasi pada klaim kuantitatif/numerik dan kesimpulan signifikansi statistik yang diturunkan dari hasil eksekusi deterministik mesin DuckDB-WASM.

---

## 1.7 Manfaat Penelitian

### 1.7.1 Manfaat Teoretis (Akademik)
1. Memberikan kerangka kerja rujukan bagi pengembangan sistem *Privacy-Preserving Tool-Augmented LLM* yang memadukan komputasi *in-browser OLAP* dengan verifikasi simbolik deterministik.
2. Menyediakan instrumen eksperimen studi ablasi terstandarisasi melalui metrik *Privacy Reduction Ratio* ($\text{PRR}$), *Execution Success Rate* ($\text{ESR}$), *Numerical Faithfulness Score* ($\text{NFS}$), dan sidik jari keterlacakan deterministik (*provenance hash*).

### 1.7.2 Manfaat Praktis
Melalui penggelaran langsung pada **https://tabula.web.id**, platform **Tabula** memberikan manfaat operasional nyata bagi lintas peran pengguna:
1. **Bagi *Data Engineer* dan *Database Administrator* (DBA):** Mempercepat audit kesehatan data, pembersihan duplikat serta imputasi nilai kosong secara atomik dengan pengaman *Undo*, penggabungan multi-tabel (*JOIN*) otomatis, serta eksekusi kueri langsung melalui Konsol SQL tanpa perlu menyiapkan infrastruktur peladen basis data.
2. **Bagi *Data Analyst* dan *Data Scientist*:** Menyediakan perhitungan korelasi Pearson, deteksi anomali $1.5\times\text{IQR}$, uji hipotesis statistik formal, peramalan tren linear, serta rekomendasi pemodelan *Machine Learning* dengan jaminan angka yang telah diaudit dari halusinasi.
3. **Bagi Eksekutif, Peneliti, dan Pengelola Administrasi pada Sektor Sensitif:** Memungkinkan eksplorasi data rahasia institusi menggunakan kecerdasan buatan mutakhir tanpa melanggar kebijakan kerahasiaan data internal, lengkap dengan fitur ekspor laporan siap saji ke format PDF, Excel (beserta grafik), dan CSV.

---

## 1.8 Sistematika Penulisan Tesis

Naskah tesis ini disusun secara sistematis ke dalam lima bab (dengan Bab 1 hingga Bab 3 mencakup keseluruhan komponen proposal penelitian) sebagai berikut:

* **BAB 1 PENDAHULUAN:** Menguraikan latar belakang masalah, identifikasi kesenjangan penelitian, pertanyaan penelitian, tujuan penelitian, kontribusi ilmiah (*novelty*), batasan masalah, manfaat penelitian, serta sistematika penulisan.
* **BAB 2 TINJAUAN PUSTAKA DAN LANDASAN TEORI:** Mengkaji penelitian terdahulu yang relevan pada ranah *Text-to-SQL*, agen analitik otonom, perlindungan privasi data, serta mitigasi halusinasi numerik, dilanjutkan dengan matriks posisi penelitian, landasan teori matematis-komputasional, kerangka pemikiran, dan hipotesis penelitian.
* **BAB 3 METODOLOGI PENELITIAN DAN PERANCANGAN SISTEM:** Memaparkan alur metodologi penelitian, arsitektur hibrida platform **Tabula**, perumusan matematis dan algoritma ketiga kebaruan utama, perancangan fitur rekayasa perangkat lunak, spesifikasi dataset dan *5-Level Benchmark Suite*, serta rancangan skenario pengujian studi ablasi.
* **BAB 4 HASIL EKSPERIMEN DAN PEMBAHASAN:** *(Disusun pasca-pengujian penuh)* Menyajikan hasil implementasi sistem **Tabula**, analisis kuantitatif eksperimen benchmark L1–L5, evaluasi komparatif studi ablasi lintas konfigurasi, serta pembahasan pembuktian hipotesis.
* **BAB 5 KESIMPULAN DAN SARAN:** *(Disusun pada tahap akhir)* Merangkum temuan utama penelitian yang menjawab seluruh pertanyaan penelitian beserta rekomendasi pengembangan riset selanjutnya.

---
---

# BAB 2
# TINJAUAN PUSTAKA DAN LANDASAN TEORI

## 2.1 Tinjauan Penelitian Terdahulu (*State-of-the-Art Review*)

### 2.1.1 Sistem *Text-to-SQL* dan Penalaran Tabel Berbasis *Large Language Model*
Transformasi pertanyaan bahasa alami menjadi kueri relasional (*Text-to-SQL*) telah menjadi fokus utama dalam menjembatani interaksi manusia dengan basis data. Kemunculan dataset tolok ukur berskala besar seperti Spider (Yu et al., 2018) dan BIRD (Li et al., 2023) mendorong lahirnya teknik rekayasa prompt terdekomposisi berbasis LLM, di antaranya DIN-SQL (Pourreza & Rafiei, 2023), DAIL-SQL (Gao et al., 2024), dan MAC-SQL (Wang et al., 2024). Metode-metode tersebut memecah pembuatan kueri kompleks menjadi subtugas penautan skema (*schema linking*), perumusan kerangka kueri, dan koreksi sintaksis.

Di jalur paralel, pendekatan *Table Question Answering* (TableQA) seperti Chain-of-Table (Wang et al., 2024) memproses tabel secara langsung dengan menyisipkan baris-baris tabel ke dalam prompt model bahasa untuk penalaran langkah-demi-langkah. Kendati efektif pada tabel berukuran kecil (puluhan baris), paradigma penyisipan baris gagal beradaptasi pada tabel skala produksi ($10^4 - 10^6$ baris) akibat keterbatasan jendela token dan biaya komputasi kuadratik mekanisme atensi, serta secara langsung membocorkan isi rekaman data ke penyedia layanan LLM. Sebaliknya, sistem *Text-to-SQL* murni yang hanya mengirimkan struktur nama kolom (*bare schema*) mengalami kebutaan terhadap distribusi empiris data, sehingga rentan menghasilkan kueri agregasi yang tidak tepat ketika menghadapi data menceng atau kotor.

### 2.1.2 Agen Analitik Data Otonom (*Autonomous Data Science Agents*)
Melampaui pembuatan kueri tunggal, penelitian terkini mengembangkan agen ilmu data otonom yang mengorkestrasi perencanaan analitik, eksekusi kode, dan visualisasi data menggunakan kerangka kerja *ReAct* (Yao et al., 2023). Sistem seperti Data-Copilot (Zhang et al., 2024), TaskWeaver (Qiao et al., 2024), dan Data Interpreter (Hong et al., 2024) menyediakan agen cerdas yang mengeksekusi skrip Python (Pandas/Scikit-Learn) di dalam lingkungan kontainer peladen (*cloud container sandbox*).

Walaupun memiliki kapabilitas pemrograman yang luas, arsitektur berbasis kontainer jarak jauh memiliki tiga kelemahan mendasar dibandingkan arsitektur hibrida berbasis peramban yang diusulkan pada **Tabula**: (1) seluruh dataset mentah wajib diunggah ke infrastruktur peladen eksternal sehingga menghilangkan kedaulatan privasi data lokal; (2) inisialisasi kontainer dan serialisasi skrip Python menghasilkan latensi beberapa detik bahkan untuk operasi deskriptif sederhana; dan (3) skrip statistik yang ditulis secara bebas oleh LLM sering kali mengabaikan koreksi pengujian multi-hipotesis (seperti pengendalian *False Discovery Rate*), sehingga meningkatkan risiko penemuan positif palsu.

### 2.1.3 Pelestarian Privasi Data dan Redaksi Identitas Pribadi (PII) pada Komputasi AI
Dalam literatur keamanan data untuk kecerdasan buatan, pendekatan pelestarian privasi umumnya dikelompokkan ke dalam kriptografi *Secure Multi-Party Computation* (SMPC), *Differential Privacy* (Dwork et al., 2006), serta redaksi entitas bernama (*PII Masking/Redaction*). Penerapan *Differential Privacy* bekerja dengan menyuntikkan derau terkalibrasi (Laplace atau Gaussian) ke dalam hasil kueri statistik agar keikutsertaan individu tidak dapat dilacak. Namun, pada aplikasi audit kualitas data bisnis dan keuangan, injeksi derau merusak presisi angka eksak yang dibutuhkan pengguna.

Di sisi lain, kemajuan teknologi kompilasi *WebAssembly* telah memungkinkan mesin basis data OLAP berkinerja tinggi seperti DuckDB (Raasveldt & Mühleisen, 2019) dijalankan sepenuhnya di dalam *sandbox* memori peramban web melalui DuckDB-WASM (Kohn et al., 2022). Penelitian ini memanfaatkan paradigma *Code-to-Data* pada DuckDB-WASM dan memperluasnya dengan **Zero-Row Statistical Sketching** serta **Automated PII/Quasi-Identifier Redaction**. Dengan demikian, baik rekaman baris individu maupun nilai contoh pada kolom sensitif/berkardinalitas tinggi tidak pernah meninggalkan peramban klien, namun LLM tetap memperoleh parameter distribusi populasi secara eksak tanpa distorsi derau.

### 2.1.4 Fenomena Halusinasi Numerik (*Numerical Hallucination*) dan Verifikasi Faktualitas
Studi komprehensif oleh Ji et al. (2023) menegaskan bahwa model bahasa generatif rentan terhadap halusinasi intrinsik (keluaran bertentangan dengan konteks sumber yang diberikan) maupun ekstrinsik (keluaran mengarang fakta yang tidak ada pada sumber). Dalam konteks analitik kuantitatif, halusinasi numerik terjadi ketika LLM salah mengutip angka dari hasil eksekusi perkakas, keliru menghitung selisih antar-baris di dalam kepalanya, atau memalsukan tingkat signifikansi statistik.

Pendekatan perbaikan reflektif seperti Self-Refine (Madaan et al., 2023) dan CRITIC (Gou et al., 2024) menunjukkan bahwa keluaran LLM dapat ditingkatkan kualitasnya apabila terdapat sinyal umpan balik dari verifikator eksternal. Akan tetapi, penggunaan LLM lain sebagai penilai (*LLM-as-a-Judge*) tetap bersifat stokastik dan menambah latensi jaringan dua kali lipat. Penelitian ini menutup celah tersebut dengan merancang algoritma **Three-Tier Closed-Loop Numerical Verification** yang bersifat 100% deterministik di sisi klien, mencakup pencocokan angka langsung berskala-adaptif, penutupan operasi aljabar tingkat pertama, serta deteksi kontradiksi semantik signifikansi statistik.

### 2.1.5 Matriks Perbandingan Penelitian Terdahulu dan Posisi Penelitian
Posisi kebaruan penelitian **Tabula** dibandingkan dengan sistem dan penelitian mutakhir dirangkum secara sistematis pada Tabel 2.1.

**Tabel 2.1 Matriks Perbandingan Penelitian Terdahulu dan Posisi Kebaruan *Tabula***

| Dimensi Evaluasi / Arsitektur | DIN-SQL (Pourreza & Rafiei, 2023) | Chain-of-Table (Wang et al., 2024) | Data-Copilot (Zhang et al., 2024) | Data Interpreter (Hong et al., 2024) | **Tabula (Tesis Ini — 2026)** |
| :--- | :---: | :---: | :---: | :---: | :---: |
| **Lokasi Eksekusi Data** | Basis Data Peladen | Konteks Prompt LLM | Peladen Cloud Python | Sandbox Cloud Python | **100% In-Browser (DuckDB-WASM)** |
| **Zero-Row Privacy & Redaksi PII** | Skema Kosong (Tanpa PII Guard) | Tidak (Baris Terekspos) | Tidak (File Diunggah) | Tidak (File Diunggah) | **Ya ($\text{PRR} > 99,9\%$ + Auto PII Redaction)** |
| **Kesadaran Distribusi Statistik** | Tidak (*Distributional Blindness*) | Parsial (Sampel Kecil) | Dasar (Ringkasan Teks) | Dinamis via Skrip | **Vektor Lengkap ($\mu, \text{Med}, \text{IQR}, \gamma_1, H_{\text{norm}}$)** |
| **Pemulihan Kueri Mandiri (*Self-Healing*)** | Ya (Koreksi SQL) | Tidak | Parsial | Ya (Debugging Python) | **Ya (*Compiler-Guided Schema-Hint SQL*)** |
| **Verifikasi Numerik Otomatis** | Tidak Ada | Tidak Ada | Tidak Ada | Tidak Ada | **Ya (*3-Tier Closed-Loop Verifier & Repair*)** |
| **Analitik & Peramalan Lokal Tanpa-LLM** | Tidak Ada | Tidak Ada | Tidak Ada | Tidak Ada | **Ya ($1.5\times\text{IQR}$, Pearson $r$, OLS `REGR_SLOPE`/`R2`)** |
| **Rekayasa Data Interaktif (Clean/Undo/JOIN)** | Tidak Ada | Tidak Ada | Tidak Ada | Kode Manual | **Ya (1-Klik Clean+Undo, Auto-JOIN, SQL Console)** |

---

## 2.2 Landasan Teori

### 2.2.1 Paradigma *Tool-Augmented Large Language Models* (*ReAct*)
Kerangka kerja *Reasoning and Acting* (*ReAct*) memformulasikan agen berbasis LLM sebagai pengambil keputusan sekuensial yang mengintervensikan langkah penalaran verbal (*thought*) dengan pemanggilan perkakas eksternal (*action*) $a_t \in \mathcal{T}$ untuk memperoleh observasi deterministik $o_t$ dari lingkungan eksekusi (Yao et al., 2023). Secara formal, pada giliran interaksi ke-$t$, kebijakan model $\pi_\theta$ membangkitkan aksi berdasarkan konteks pengondisian sistem $S$ dan riwayat observasi $H_t = \{(a_1, o_1), \dots, (a_{t-1}, o_{t-1})\}$:
$$a_t \sim \pi_\theta(a \mid S, q_{\text{user}}, H_t)$$
Pendelegasian komputasi numerik ke himpunan perkakas OLAP $\mathcal{T}$ mencegah model melakukan kalkulasi aritmetika secara langsung pada ruang representasi latennya yang rentan galat.

### 2.2.2 Mesin Basis Data Kolumnar *In-Browser* Berbasis *WebAssembly* (*DuckDB-WASM*)
DuckDB merupakan sistem manajemen basis data relasional analitik (*in-process OLAP DBMS*) yang menyimpan tabel dalam tata letak kolumnar (*columnar storage*) dan mengeksekusi operator kueri menggunakan model *vectorized push-based execution* (Raasveldt & Mühleisen, 2019). Setiap operator memproses potongan larik kolumnar (*data chunks/vectors*) berukuran tetap (umumnya $2.048$ elemen) yang muat di dalam tembolok L1/L2 prosesor modern. Melalui kompilasi C++ ke instruksi biner *WebAssembly* (DuckDB-WASM) yang berjalan pada *Web Worker* di peramban klien, pemindaian agregasi atas ratusan ribu baris data dapat diselesaikan dalam orde puluhan milidetik tanpa ketergantungan jaringan eksternal dan terisolasi penuh di dalam memori virtual tab peramban.

### 2.2.3 Karakterisasi Statistik Vektor: Momen Kemencengan (*Skewness*), Pagar Kuartil Tukey ($1.5 \times \text{IQR}$), dan Entropi Shannon
Untuk merepresentasikan karakteristik distribusi suatu kolom numerik $X = \{x_1, x_2, \dots, x_N\}$ dan kolom kategorikal $Y$ secara ringkas tanpa membocorkan nilai individu, digunakan parameter statistik berikut:

1. **Kuartil Empiris dan Deteksi Anomali Pagar Tukey ($1.5 \times \text{IQR}$):**
   Dengan kuartil bawah $Q_{0.25}$ dan kuartil atas $Q_{0.75}$, rentang interkuartil didefinisikan sebagai $\text{IQR} = Q_{0.75} - Q_{0.25}$. Batas bawah (*lower fence*) dan batas atas (*upper fence*) deteksi anomali Tukey dirumuskan sebagai:
   $$L = Q_{0.25} - 1,5 \cdot \text{IQR}, \qquad U = Q_{0.75} + 1,5 \cdot \text{IQR}$$
   Setiap observasi $x_i \notin [L, U]$ diklasifikasikan sebagai pencilan ekstrem (*outlier*). Berbeda dengan metode *Z-score* ($\mu \pm 3\sigma$), pagar kuartil Tukey bersifat *robust* karena titik rusaknya (*breakdown point*) mencapai 25%, sehingga tidak terdistorsi oleh nilai pencilan itu sendiri.

2. **Koefisien Kemencengan (*Skewness* $\gamma_1$):**
   Derajat asimetri distribusi terhadap rata-rata $\mu$ dan simpangan baku sampel $s$ diukur menggunakan momen terstandarisasi ketiga (dengan aproksimasi non-parametrik Pearson kedua sebagai cadangan):
   $$\gamma_1 = \frac{1}{N} \sum_{i=1}^{N} \left(\frac{x_i - \mu}{s}\right)^3 \approx \frac{3(\mu - Q_{0.50})}{s}$$
   Sebaran dikategorikan *symmetric* apabila $|\gamma_1| \le 0,5$, *moderately skewed* apabila $0,5 < |\gamma_1| \le 1,0$, dan *highly skewed* apabila $|\gamma_1| > 1,0$.

3. **Entropi Informasi Shannon Ternormalisasi ($H_{\text{norm}}$):**
   Untuk atribut kategorikal $Y$ dengan $K$ kategori unik dan probabilitas kemunculan empiris $p_k = c_k / \sum_{j=1}^K c_j$, derajat keseimbangan informasi dihitung melalui entropi Shannon yang dinormalisasi terhadap entropi maksimum $\log_2(K)$:
   $$H_{\text{norm}}(Y) = -\frac{1}{\log_2 K} \sum_{k=1}^{K} p_k \log_2(p_k), \quad H_{\text{norm}}(Y) \in [0, 1]$$
   Nilai $H_{\text{norm}}$ mendekati $1$ menandakan distribusi kelas yang merata, sedangkan nilai mendekati $0$ menandakan ketimpangan kelas (*class imbalance*) yang tajam.

### 2.2.4 Analisis Korelasi Pearson, Peramalan Regresi Linear Lokal (*Windowed OLS*), dan Inferensi Hipotesis Terkontrol-FDR
1. **Koefisien Korelasi Momen-Produk Pearson ($r$):**
   Kekuatan dan arah asosiasi linear antara dua variabel numerik $X$ dan $Z$ berukuran sampel berpasangan $n$ didefinisikan sebagai:
   $$r_{XZ} = \frac{\sum_{i=1}^n (x_i - \bar{x})(z_i - \bar{z})}{\sqrt{\sum_{i=1}^n (x_i - \bar{x})^2} \sqrt{\sum_{i=1}^n (z_i - \bar{z})^2}}, \quad r_{XZ} \in [-1, 1]$$

2. **Peramalan Deret Waktu Regresi Linear Lokal (*Windowed OLS Forecasting*):**
   Misalkan metrik numerik diagregasi secara kronologis ke dalam $T$ periode waktu berurutan $(t, y_t)$ dengan indeks waktu diskrit $t \in \{1, 2, \dots, T\}$. Estimasi tren kuadrat terkecil (*Ordinary Least Squares* / OLS) pada mesin SQL analitik dihitung melalui operator agregasi regresi `REGR_SLOPE`, `REGR_INTERCEPT`, dan koefisien determinasi `REGR_R2`:
   $$\beta_1 = \frac{\text{Cov}(t, y)}{\text{Var}(t)}, \qquad \beta_0 = \bar{y} - \beta_1 \bar{t}, \qquad R^2 = \frac{\big(\text{Cov}(t, y)\big)^2}{\text{Var}(t)\text{Var}(y)} \in [0, 1]$$
   Proyeksi nilai untuk $h$ periode ke depan ($h \in \{1, \dots, H\}$) diperoleh secara deterministik melalui persamaan ekstrapolasi linear $\hat{y}_{T+h} = \max(0, \; \beta_0 + \beta_1 (T + h))$.

3. **Uji Hipotesis Dua-Sampel Welch, Ukuran Efek *Cohen's d*, dan Kontrol FDR Benjamini–Hochberg:**
   Untuk menguji kesamaan rata-rata antara dua kelompok independen $A$ dan $B$ tanpa mengasumsikan kesamaan varians ($s_A^2 \neq s_B^2$), digunakan statistik-$t$ Welch dengan derajat kebebasan Welch–Satterthwaite ($\nu$) serta ukuran efek praktis *Cohen's d*:
   $$t = \frac{\bar{x}_A - \bar{x}_B}{\sqrt{\frac{s_A^2}{n_A} + \frac{s_B^2}{n_B}}}, \qquad d = \frac{\bar{x}_A - \bar{x}_B}{\sqrt{\frac{(n_A - 1)s_A^2 + (n_B - 1)s_B^2}{n_A + n_B - 2}}}$$
   Saat menguji $m$ fitur secara serentak, laju penemuan positif palsu dikendalikan menggunakan prosedur Benjamini–Hochberg (Benjamini & Hochberg, 1995) terhadap urutan nilai-$p$ menaik $p_{(1)} \le p_{(2)} \le \dots \le p_{(m)}$:
   $$q_{(k)} = \min_{j \ge k} \left(\min\left(1, \; \frac{m}{j} p_{(j)}\right)\right)$$
   di mana hipotesis nol $H_{0,(k)}$ ditolak secara sah apabila $q_{(k)} < 0,05$.

### 2.2.5 Pemulihan Kueri Mandiri (*SQL Self-Healing*) dan Verifikasi Deterministik Lingkar-Tertutup (*Closed-Loop Verification*)
Dalam teori kendali perangkat lunak otonom, arsitektur *open-loop* menghasilkan keluaran akhir tanpa memeriksa kesesuaian keluaran tersebut terhadap invarian kebenaran sistem. Sebaliknya, arsitektur *closed-loop* menempatkan fungsi verifikator deterministik $\mathcal{V}(C, G) \mapsto [0, 100]$ yang membandingkan himpunan klaim numerik keluaran model $C$ dengan himpunan fakta eksekusi basis data $G$. Apabila skor verifikasi berada di bawah ambang batas kelayakan $\tau$, sinyal galat spesifik $\mathcal{E} = C \setminus G_{\text{valid}}$ diumpanbalikkan ke model untuk memperbaiki representasi keluarannya sebelum diteruskan ke antarmuka pengguna. Prinsip serupa diterapkan pada level kompilasi kueri (*compiler-guided self-healing*), di mana pesan eksepsi *parser/binder* basis data dipetakan bersama kamus skema sah untuk memandu penulisan ulang kueri yang bebas galat.

---

## 2.3 Kerangka Pemikiran Penelitian (*Conceptual Framework*)

Kerangka pemikiran penelitian ini memetakan hubungan kausal antara permasalahan mendasar pada sistem analitik AI eksisting, rancangan solusi arsitektural serta algoritmik pada platform **Tabula**, dan parameter kinerja terukur yang menjadi sasaran evaluasi penelitian, sebagaimana divisualisasikan pada Gambar 2.1.

```mermaid
flowchart LR
    subgraph Masalah ["1. Kesenjangan Masalah (Research Gaps)"]
        G1["Kebocoran Data Mentah & PII ke Cloud vs. Kebutaan Distribusi pada Bare Schema"]
        G2["Halusinasi Numerik & Kontradiksi Signifikansi pada Sintesis Narasi LLM"]
        G3["Kegagalan Sintaksis SQL & Lambatnya Analitik/Pembersihan Data Berbasis Cloud"]
    end

    subgraph Solusi ["2. Arsitektur & Kebaruan Platform Tabula"]
        N1["In-Browser DuckDB-WASM + Single-Pass Statistical Sketching + Automated PII Redaction"]
        N2["Three-Tier Closed-Loop Numerical & Semantic Faithfulness Verification + Auto-Repair"]
        N3["Self-Healing SQL + Analitik Vektor Lokal (1.5xIQR, Pearson r, REGR_SLOPE/R2, Auto-Clean & JOIN)"]
    end

    subgraph Evaluasi ["3. Indikator Capaian Kinerja"]
        M1["Proteksi Privasi Maksimal: PRR > 99,9% (0 Baris Mentah & 0 PII Bocor)"]
        M2["Integritas Faktual Laporan: Numerical Faithfulness Score (NFS >= 90%)"]
        M3["Ketahanan & Kecepatan Eksekusi: ESR Tinggi & Latensi Lokal Milidetik"]
    end

    G1 --> N1 --> M1
    G2 --> N2 --> M2
    G3 --> N3 --> M3
```
**Gambar 2.1 Diagram Kerangka Pemikiran Penelitian Pengembangan Platform *Tabula***

---

## 2.4 Hipotesis Penelitian

Berdasarkan landasan teori dan kerangka pemikiran yang telah diuraikan, penelitian ini merumuskan tiga hipotesis kerja yang akan diuji secara empiris melalui studi ablasi:

* **H1 (Hipotesis Privasi dan Kesadaran Statistik):** Penerapan mekanisme *Single-Pass Vectorized Statistical Sketching* yang dipadukan dengan *Zero-Row Privacy* dan *Automated PII Redaction* pada arsitektur *in-browser* mampu mempertahankan *Privacy Reduction Ratio* ($\text{PRR}$) di atas $99,9\%$ dengan nol eksposur baris mentah, sekaligus menurunkan latensi dan galat perencanaan analisis dibandingkan konfigurasi tanpa sketsa statistik (*ablated w/o sketch*).
* **H2 (Hipotesis Mitigasi Halusinasi Numerik):** Penerapan algoritma *Three-Tier Closed-Loop Numerical Verification* beserta mekanisme *auto-repair* meningkatkan *Numerical Faithfulness Score* ($\text{NFS}$) secara signifikan dibandingkan konfigurasi tanpa verifikasi tertutup (*ablated w/o faithfulness verifier*), sehingga menjamin akurasi faktual laporan $\ge 90\%$ pada berbagai tingkat kompleksitas tugas.
* **H3 (Hipotesis Ketahanan Eksekusi Kueri):** Penerapan mekanisme *Compiler-Guided Self-Healing SQL Execution* dan perkakas analitik vektor lokal meningkatkan *Execution Success Rate* ($\text{ESR}$) secara signifikan dibandingkan eksekusi kueri satu-langkah tanpa pemulihan mandiri (*ablated w/o self-healing*).

---
---

# BAB 3
# METODOLOGI PENELITIAN DAN PERANCANGAN SISTEM

## 3.1 Metode dan Alur Tahapan Penelitian (*Research Workflow*)

Penelitian ini mengadopsi metodologi *Design Science Research Methodology* (DSRM) dalam bidang Ilmu Komputer yang dipadukan dengan evaluasi eksperimental kuantitatif berbasis studi ablasi. Pelaksanaan penelitian terbagi ke dalam enam tahapan sistematis sebagaimana ditampilkan pada Gambar 3.1:

```mermaid
flowchart TD
    T1["Tahap 1: Analisis Kebutuhan & Formulasi Masalah Privasi serta Halusinasi LLM"] --> T2["Tahap 2: Perancangan Arsitektur Hibrida Tabula (In-Browser DuckDB-WASM + Stateless LLM)"]
    T2 --> T3["Tahap 3: Implementasi 3 Algoritma Kebaruan (Sketching+PII, Self-Healing SQL, 3-Tier Verifier)"]
    T3 --> T4["Tahap 4: Pengembangan Fitur Rekayasa Terpadu (Auto-Clean+Undo, Auto-JOIN, Forecast, SQL Console, Ekspor)"]
    T4 --> T5["Tahap 5: Penggelaran Produksi (tabula.web.id) & Eksekusi Benchmark L1-L5 pada Mode Audit Ablasi"]
    T5 --> T6["Tahap 6: Analisis Komparatif Metrik (PRR, ESR, NFS, Latensi) & Penarikan Kesimpulan"]
```
**Gambar 3.1 Alur Tahapan Metodologi Penelitian**

1. **Tahap 1 — Analisis Kebutuhan & Formulasi Masalah:** Mengidentifikasi celah kebocoran privasi data mentah/PII, halusinasi numerik pasca-eksekusi, dan kebutuhan instrumen analitik lintas peran (*Data Engineer, Data Analyst, Data Scientist, Admin/Eksekutif*).
2. **Tahap 2 — Perancangan Arsitektur Hibrida:** Merancang pemisahan tegas batas komputasi data di peramban klien (*WebAssembly memory boundary*) dengan batas penalaran bahasa pada API LLM.
3. **Tahap 3 — Implementasi Algoritma Inti (*Core Novelty*):** Mengimplementasikan modul profil vektor satu-lintasan dengan redaksi PII, eksekutor SQL *self-healing*, serta verifikator numerik tiga-tingkat lingkar-tertutup.
4. **Tahap 4 — Pengembangan Fitur Rekayasa Pengguna:** Membangun fitur pembersihan data 1-klik + *undo*, *multi-file JOIN* otomatis, peramalan linear lokal, konsol SQL langsung, serta ekspor PDF/Excel/CSV.
5. **Tahap 5 — Penggelaran Produksi & Pengujian Ablasi:** Menggelar sistem penuh ke **https://tabula.web.id** dan menjalankan pengujian terotomatisasi 5 level tugas (L1–L5) pada 5 konfigurasi ablasi melalui modul **Audit Sistem**.
6. **Tahap 6 — Analisis Evaluasi & Dokumentasi Ilmiah:** Menganalisis log telemetri eksperimen beserta *provenance hash* untuk memvalidasi hipotesis penelitian.

---

## 3.2 Arsitektur Sistem Hibrida *Tabula* (*Hybrid Client-WASM & Stateless Cloud LLM*)

Arsitektur **Tabula** dirancang dengan prinsip *Local-First, Zero-Raw-Exposure*, yang membagi sistem ke dalam dua zona keamanan yang terpisah secara fisik dan logis (Gambar 3.2):

1. **Zona Komputasi Klien (*Client-Side Browser WebAssembly Boundary*):**
   Berjalan sepenuhnya di perangkat pengguna menggunakan React 18, TypeScript, dan mesin kolumnar **DuckDB-WASM** (`:memory:`). Seluruh operasi pembacaan berkas CSV/Excel, penyimpanan tabel, pembersihan data, penggabungan relasional (*JOIN*), deteksi anomali $1.5\times\text{IQR}$, korelasi Pearson, peramalan regresi linear (`REGR_SLOPE`/`REGR_R2`), eksekusi konsol SQL, hingga pembuatan berkas ekspor (CSV/Excel/PDF) dilakukan 100% secara lokal tanpa transmisi jaringan.
2. **Zona Penalaran Bahasa (*Stateless Cloud LLM Reasoning Boundary*):**
   Berfungsi murni sebagai pengorkestrasi rencana analitik dan penyintesis narasi yang bersifat *stateless* (mendukung skema *Multi-Provider* seperti DeepSeek, Google Gemini, dan Groq dalam mode *Cepat* maupun *Lengkap*). Zona ini hanya menerima metadata sketsa statistik yang telah disanitasi dari PII serta ringkasan hasil agregasi kueri.

```mermaid
flowchart TD
    User["Pengguna di Peramban Web (https://tabula.web.id)"] -->|"Unggah Multi-File CSV / Excel"| Ingest["Modul Ingesti Lokal & Auto-JOIN Detector"]
    
    subgraph BrowserZone ["Zona Eksekusi Lokal Peramban Klien (100% Memori WebAssembly — 0 Baris Mentah Keluar)"]
        Ingest --> DuckWASM["Mesin OLAP In-Memory DuckDB-WASM (:memory:)"]
        DuckWASM --> SketchPII["Single-Pass Vectorized Sketching & Automated PII Redaction"]
        DuckWASM --> ZeroLLM["Modul Analitik Lokal Instan (Zero-LLM):<br/>• 1-Klik Auto-Clean + Undo Backup<br/>• Anomali 1.5xIQR & Korelasi Pearson (r)<br/>• Forecasting Linear (REGR_SLOPE / REGR_R2)<br/>• Konsol SQL Langsung & Tabel Pratinjau"]
        DuckWASM --> AgentTools["6 Perkakas Agen Deterministik:<br/>inspect_schema | run_sql | audit_data_quality<br/>analyze_correlations | test_hypothesis | explain_query_plan"]
        AgentTools -->|"Galat Kompilasi SQL"| SelfHeal["Compiler-Guided SQL Self-Healing<br/>(Injeksi Petunjuk Skema Kolom)"]
        AgentTools -->|"Jejak Skalar Ground-Truth (G)"| Verifier["3-Tier Closed-Loop Numerical Verifier<br/>(Tier-1 Skala | Tier-2 Aljabar | Tier-3 Semantik)"]
        ZeroLLM --> Exporter["Mesin Ekspor Lokal: CSV | Excel (+Grafik) | PDF / Markdown"]
    end

    subgraph CloudZone ["Zona Penalaran LLM Eksternal (Stateless API)"]
        LLM["Orkestrator Multi-Provider LLM<br/>(Mode Cepat / Lengkap)"]
    end

    SketchPII -->|"Hanya Sketsa Statistik Terproteksi (PRR > 99,9%)"| LLM
    LLM -->|"Pemanggilan Perkakas / Kueri SQL"| AgentTools
    SelfHeal -->|"Umpan Balik Penulisan Ulang SQL"| LLM
    LLM -->|"Draf Narasi Analitik (C)"| Verifier
    Verifier -->|"Skor NFS < 90% (Koreksi Otomatis)"| LLM
    Verifier -->|"Terverifikasi (NFS >= 90%) + Provenance Hash"| Exporter
    Exporter --> User
```
**Gambar 3.2 Arsitektur Sistem Hibrida Platform *Tabula***

---

## 3.3 Perancangan Metodologis Kebaruan Utama (*Core Algorithmic Contributions*)

### 3.3.1 *Single-Pass Vectorized Statistical Sketching*, *Zero-Row Privacy*, dan *Automated PII Redaction*
Ketika sebuah tabel $\mathcal{D}$ dengan $N$ baris dan $M$ kolom $\{X_1, \dots, X_M\}$ dimuat ke dalam DuckDB-WASM, modul `profileTable` mengeksekusi **satu kueri agregasi vektor terpadu** untuk menghitung profil seluruh kolom sekaligus tanpa melakukan iterasi baris di JavaScript:

```sql
SELECT
  COUNT(*) FILTER (WHERE "col_i" IS NULL)::INTEGER AS null_i,
  COUNT(DISTINCT "col_i")::INTEGER AS dist_i,
  AVG("col_i"::DOUBLE) AS mean_i,
  MEDIAN("col_i"::DOUBLE) AS med_i,
  STDDEV_SAMP("col_i"::DOUBLE) AS std_i,
  QUANTILE_CONT("col_i"::DOUBLE, 0.25) AS q25_i,
  QUANTILE_CONT("col_i"::DOUBLE, 0.75) AS q75_i,
  SKEWNESS("col_i"::DOUBLE) AS skew_i,
  MIN("col_i") AS min_i,
  MAX("col_i") AS max_i
FROM "target_table";
```

Selanjutnya, untuk menegakkan perlindungan data pribadi secara otomatis (**Automated PII & Quasi-Identifier Redaction**), sistem mengevaluasi fungsi predikat deteksi sensitivitas $\Phi_{\text{PII}}(X_j)$ pada setiap kolom $X_j$ melalui dua lapis aturan:
1. **Pencocokan Leksikal Entitas Sensitif:** Memeriksa apakah nama atribut mengandung pola identitas rahasia seperti `nik`, `ktp`, `ssn`, `npwp`, `email`, `phone`, `telepon`, `hp`, `alamat`, `address`, `nama_lengkap`, `full_name`, `password`, `token`, `rekening`, `credit_card`, atau `passport`.
2. **Deteksi *Quasi-Identifier* Berkardinalitas Tinggi:** Apabila kolom bertipe teks/non-numerik dan non-temporal memiliki ukuran sampel $N \ge 20$ serta rasio keunikan $\frac{\delta_j}{N} > 0,85$, kolom tersebut secara otomatis ditandai sebagai pengidentifikasi unik individu (`isPiiProtected = true`).

Pada saat menyusun konteks pengondisian untuk LLM (`formatPrewarmedSchemas`):
* Seluruh sampel baris mentah (`sampleRows` dan `c.sample`) **diblokir sepenuhnya** (*100% Zero Raw-Row Exposure*).
* Untuk setiap kolom dengan `isPiiProtected = true`, distribusi nilai kategorinya disensor di dalam peramban dan digantikan dengan penanda keamanan `privacyShield=PII_QUASI_IDENTIFIER_REDACTED_IN_BROWSER (0 raw values sent)`.
* Untuk kolom numerik dan kategorikal non-PII ($\delta_j \le 12$), sistem menyertakan parameter $\mu_j, \text{Median}_j, \sigma_j, Q_{0.25}, Q_{0.75}, \text{IQR}_j, \gamma_1^{(j)}$, bentuk distribusi $\phi_j$, jumlah baris duplikat tabel, serta entropi Shannon ternormalisasi $H_{\text{norm}}(X_j)$.

Tingkat efisiensi perlindungan privasi pada setiap giliran interaksi ke-$t$ diukur dengan metrik **Privacy Reduction Ratio ($\text{PRR}_t$)**:
$$\text{PRR}_t = \left(1 - \frac{|\mathcal{P}_t|_{\text{bytes}}}{|\mathcal{D}|_{\text{bytes}}}\right) \times 100\%$$
di mana $|\mathcal{D}|_{\text{bytes}}$ merupakan ukuran asli dataset mentah di memori klien dan $|\mathcal{P}_t|_{\text{bytes}}$ adalah ukuran muatan teks (prompt pengguna + ringkasan hasil perkakas) yang dikirimkan ke API LLM.

---

### 3.3.2 *Three-Tier Closed-Loop Numerical & Semantic Faithfulness Verification*
Untuk mencegah halusinasi angka ketika LLM menyusun laporan analisis, modul `verifyFaithfulness` mengumpulkan seluruh nilai skalar numerik dari jejak eksekusi perkakas DuckDB pada giliran berjalan ke dalam himpunan kebenaran dasar (*ground-truth set*) $G = \{g_1, g_2, \dots, g_K\}$, termasuk bentuk persentase proporsinya ($100 \cdot g_k$ untuk $0 < |g_k| \le 1$). Sistem kemudian mengekstrak seluruh token klaim numerik non-trivial $C = \{c_1, c_2, \dots, c_L\}$ dari draf respons LLM (setelah membersihkan blok sintaksis kode SQL dan penomoran daftar).

Setiap klaim $c_\ell \in C$ diaudit melewati **Tiga Tingkat Verifikasi Deterministik**:

1. **Tier-1 (*Scale-Adaptive Direct & Complement Matching*):**
   Klaim $c_\ell$ terverifikasi pada Tier-1 apabila cocok secara eksak dengan salah satu $g \in G$, cocok pada pembulatan $0$ hingga $4$ angka desimal, berada dalam batas toleransi adaptif-skala hibrida $\epsilon(g) = \max(0,015, \; 0,001 \cdot |g|)$, atau merupakan komplemen persentase langsung ($100 - g$ untuk $0 < g < 100$):
   $$\mathcal{M}_1(c_\ell, g) = \mathbb{I}\Big(\min_{r \in \{0..4\}} |c_\ell - \text{round}(g, r)| = 0 \;\lor\; |c_\ell - g| \le \max(0,015, \; 10^{-3}|g|) \;\lor\; \mathcal{M}_{\text{comp}}(c_\ell, g)\Big)$$

2. **Tier-2 (*First-Order Algebraic Closure*):**
   Apabila klaim $c_\ell$ merupakan angka hasil perhitungan selisih atau penjumlahan antar-baris/antar-kelompok yang dilakukan oleh LLM dalam penjelasannya, verifikator memeriksa penutupan aljabar orde pertama terhadap pasangan nilai $(g_i, g_j)$ pada langkah eksekusi yang sama (dibatasi pada kandidat teratas agar kompleksitas waktu tetap $< 2\text{ ms}$):
   $$\mathcal{M}_2(c_\ell, G) = \mathbb{I}\Big(\exists (g_i, g_j) \in G_{\text{step}} \times G_{\text{step}}, i < j \text{ s.d. } \mathcal{M}_1(c_\ell, |g_i - g_j|) = 1 \;\lor\; \mathcal{M}_1(c_\ell, g_i + g_j) = 1\Big)$$

3. **Tier-3 (*Semantic Polarity & Statistical Significance Contradiction Guard*):**
   Verifikator memeriksa koherensi semantik antara angka statistik dan klaim kalimat di sekitarnya. Apabila hasil `test_hypothesis` pada DuckDB menunjukkan suatu variabel **tidak signifikan** ($p_{\text{adj}} \ge 0,05$, gagal tolak $H_0$), namun kalimat narasi LLM menyatakan variabel tersebut *"signifikan secara statistik"* tanpa kata negasi (*tidak/bukan/non*), maka sistem mencatat pelanggaran kontradiksi semantik dan menjatuhkan penalti sebesar $15$ poin pada skor faktualitas.

Skor akhir **Numerical Faithfulness Score ($\text{NFS}$)** dihitung sebagai:
$$\text{NFS}(C, G) = \max\left(0, \; \text{round}\left(\frac{\sum_{\ell=1}^{|C|} \text{verified}(c_\ell)}{|C|} \times 100\right) - 15 \cdot |\mathcal{S}_{\text{contradict}}|\right)$$

**Mekanisme *Closed-Loop Auto-Repair*:** Apabila draf respons memiliki $|C| \ge 3$ dan $\text{NFS}(C, G) < 90\%$, sistem menahan draf tersebut dan memicu putaran perbaikan otomatis dengan mengirimkan daftar klaim yang meleset ($C_{\text{unverified}}$), catatan kontradiksi semantik, serta daftar nilai *ground-truth* resmi dari DuckDB kepada LLM untuk menghasilkan laporan revisi yang akurat.

---

### 3.3.3 *Compiler-Guided Self-Healing SQL Execution* dan Analitik Vektor Lokal
1. **Pemulihan Kueri Mandiri (*Self-Healing SQL*):**
   Pada modul `executeTool`, setiap kegagalan eksekusi kueri `run_sql` pada DuckDB ditangkap oleh blok penanganan eksepsi. Apabila fitur *Self-Healing SQL* aktif, sistem secara otomatis menginterogasi katalog `DESCRIBE` tabel aktif, memformat ulang daftar seluruh nama kolom dengan pengutipan ganda yang presisi beserta tipe datanya (`buildSelfHealingSchemaHint`), lalu mengembalikannya bersama pesan galat kompilator DuckDB kepada agen LLM agar kueri ditulis ulang dan dieksekusi kembali secara mulus dalam giliran yang sama.
2. **Deteksi Anomali $1.5\times\text{IQR}$ & Korelasi Pearson Vektor (`advancedAnalytics.ts`):**
   Sistem menghitung matriks korelasi berpasangan $\binom{k}{2}$ menggunakan fungsi vektor `CORR(colA, colB)::DOUBLE` dalam satu kueri tunggal (menyaring pasangan dengan $|r| \ge 0,2$ ke dalam klasifikasi *Sedang*, *Kuat*, dan *Sangat Kuat* beserta arah *Searah* atau *Berlawanan*), dilanjutkan satu kueri vektor `COUNT(*) FILTER (WHERE col < lower OR col > upper)` untuk mendeteksi jumlah baris anomali di luar pagar $1,5\times\text{IQR}$.
3. **Peramalan Regresi Linear Lokal (*Local Linear Forecasting* — `quickChartAndForecast.ts`):**
   Untuk tabel yang memiliki atribut temporal/tanggal dan metrik numerik, **Tabula** menyediakan peramalan tren deret waktu lokal tanpa memanggil LLM. Data dikelompokkan ke dalam periode bulanan (`DATE_TRUNC('month', ...)`), diberi indeks urutan waktu $t$ melalui `ROW_NUMBER()`, lalu dihitung kemiringan tren (`REGR_SLOPE(val, t) OVER ()`), titik potong (`REGR_INTERCEPT(val, t) OVER ()`), dan kekuatan tren (`REGR_R2(val, t) OVER ()`) langsung di dalam mesin jendela analitik DuckDB-WASM untuk memproyeksikan $3$ periode ke depan beserta label tren (*Naik*, *Turun*, atau *Stabil*).

---

## 3.4 Perancangan Rekayasa Fitur Fungsional Platform *Tabula*

Selain ketiga algoritma inti di atas, **Tabula** dilengkapi lima subsistem fungsional yang mendukung alur kerja siklus hidup data secara menyeluruh:

### 3.4.1 Pembersihan Data Atomik Satu-Klik dengan Mekanisme Pemulihan (*1-Click Auto-Clean & Undo*)
Pada modul `cleanTable.ts`, pengguna dapat membersihkan dataset yang kotor hanya dengan satu klik melalui tahapan transaksional berikut:
1. **Pencadangan Memori (*In-Memory Snapshot Backup*):** Sebelum memodifikasi tabel sumber `T`, sistem menyalin rekaman asli ke tabel cadangan tersembunyi `__tabula_backup_T`.
2. **Deduplikasi Baris Eksak:** Mengeksekusi `CREATE TEMP TABLE ... AS SELECT DISTINCT * FROM T` untuk mengeliminasi seluruh baris ganda dan menghitung jumlah duplikat yang dihapus.
3. **Imputasi Nilai Kosong Adaptif Berbasis Tipe Data:** Menyusun ekspresi proyeksi `COALESCE` secara dinamis berdasarkan profil distribusi masing-masing kolom:
   - Kolom numerik (*integer/floating-point*) diisi menggunakan estimator tahan-pencilan **nilai tengah (*median*)** (atau rata-rata jika median tidak tersedia).
   - Kolom kategorikal/teks (`VARCHAR`) dan boolean diisi menggunakan **kategori terbanyak (*modus*)** dari distribusi `topCategories`.
   - Kolom tanggal/waktu diisi menggunakan nilai referensi temporal terdekat yang valid.
4. **Penggantian Atomik & Fitur *Undo*:** Tabel bersih menggantikan tabel aktif melalui `CREATE OR REPLACE TABLE`, menyegarkan tembolok sketsa statistik, dan mengaktifkan tombol **Urungkan (*Undo*)** (`restoreTableFromBackup`) yang dapat mengembalikan tabel ke kondisi mentah semula kapan saja tanpa kehilangan data.

### 3.4.2 Penggabungan Multi-Berkas Relasional Otomatis (*Automated Multi-File JOIN*)
Ketika pengguna mengunggah dua atau lebih berkas CSV/Excel dalam satu sesi, fungsi `findJoinCandidates` secara otomatis memindai irisan skema antar-tabel untuk menemukan atribut kunci relasional yang berpadanan (*matching foreign/primary key candidates*). Pengguna dapat menggabungkan kedua tabel secara instan melalui `executeAutoJoinTables` yang menjalankan operasi `INNER JOIN` aman-tipe (`ON CAST(l.key AS VARCHAR) = CAST(r.key AS VARCHAR)`) menggunakan klausa `EXCLUDE` DuckDB guna mencegah duplikasi kolom kunci, serta menghasilkan tabel gabungan baru di memori lokal.

### 3.4.3 Konsol Eksekusi SQL Langsung (*Direct SQL Console*) dan Pratinjau Tabel Terpaginasi
Untuk memfasilitasi kebutuhan teknis *Database Administrator* (DBA) dan *Data Engineer*, antarmuka **Tabula** menyediakan:
* **Konsol SQL Langsung:** Editor kueri interaktif yang terhubung langsung ke koneksi DuckDB-WASM untuk mengeksekusi kueri SQL kustom, menampilkan hasil baris dalam tabel terformat, serta mencatat waktu eksekusi presisi dalam milidetik (`sqlExecMs`).
* **Pratinjau Tabel Bergaya Lembar Kerja (*Paginated Data Preview*):** Menampilkan isi tabel secara langsung ($50$ baris per halaman) lengkap dengan fitur pencarian lintas-kolom waktu-nyata dan pengurutan kolom dua-arah (`ASC`/`DESC`).

### 3.4.4 Subsistem Pelaporan dan Ekspor Multi-Format (PDF, Excel + Grafik, dan CSV)
Hasil olahan data dan temuan analitik pada **Tabula** dapat diekspor secara lokal ke dalam berbagai format profesional:
1. **Ekspor CSV Bersih:** Mengunduh seluruh baris dari tabel aktif (yang telah dibersihkan atau digabungkan) kembali menjadi berkas `.csv`.
2. **Ekspor Buku Kerja Excel Terintegrasi Grafik (`.xlsx`):** Mengonversi data tabel beserta visualisasi grafik analisis menjadi berkas buku kerja Microsoft Excel yang rapi.
3. **Ekspor Laporan Eksekutif PDF / Cetak & Markdown Reprodusibel (`.md`):** Menghasilkan dokumen laporan terstruktur yang memuat ringkasan temuan, grafik visual, kueri SQL deterministik yang dieksekusi, hingga tabel telemetri audit dan kode LaTeX untuk kebutuhan dokumentasi manajerial maupun publikasi akademik.

### 3.4.5 Panel Audit Sistem dan Pengendali Mode Ablasi (*System Audit & Ablation Lab*)
Di bagian bilah navigasi atas aplikasi terdapat fitur **Audit Sistem**, yaitu laboratorium evaluasi terintegrasi yang memungkinkan peneliti:
* Mengaktifkan atau menonaktifkan ketiga komponen kebaruan secara independen (*Statistical Sketching*, *Self-Healing SQL*, dan *Closed-Loop Faithfulness Verification*).
* Menjalankan **5-Task Standardized Benchmark Suite (L1–L5)** secara otomatis dalam satu klik.
* Memantau telemetri per giliran secara transparan, mencakup waktu eksekusi DuckDB (ms), waktu respons LLM (ms), ukuran *payload* (KB), skor $\text{PRR}$ (%), skor $\text{NFS}$ sebelum dan sesudah *auto-repair*, serta kode segel audit deterministik **Provenance Hash** (FNV-1a 8-karakter heksadesimal).

---

## 3.5 Spesifikasi Dataset Uji dan Protokol *5-Level Analytical Benchmark Suite* (L1–L5)

Untuk mengevaluasi performa sistem secara komprehensif dari tugas deskriptif sederhana hingga inferensi statistik kompleks, pengujian menggunakan dataset tabular dunia nyata berskala besar (seperti dataset *Airline Passenger Satisfaction* dengan $N \approx 699.635$ baris dan $23$ atribut campuran numerik-kategorikal, serta dataset uji multi-tabel dan dataset dengan atribut PII/kotor untuk pengujian fungsional).

Protokol pengujian otomatis pada modul `buildStandardizedBenchmarkSuite` mencakup lima tingkatan tugas analitik berjenjang:

* **Tugas Level 1 (L1 — *Profil Statistik Deskriptif & Distribusi*):** Menguji ketepatan ekstraksi dimensi baris dan kolom eksak, proporsi kategori variabel target, serta parameter pemusatan dan sebaran ($\text{mean}, \text{median}, \sigma, Q_{0.25}, Q_{0.75}, \gamma_1, \min, \max$).
* **Tugas Level 2 (L2 — *Audit Kualitas Data & Deteksi Outlier $1.5\times\text{IQR}$*):** Menguji perhitungan *Data Hygiene Score* (%), jumlah baris duplikat, rasio sel kosong (`NULL`), serta batas pagar bawah/atas Tukey $1,5\times\text{IQR}$ dan cacah pencilan per fitur numerik.
* **Tugas Level 3 (L3 — *Agregasi SQL Multi-Segmen & Visualisasi Grafik*):** Menguji ketahanan pembangkitan kueri SQL `GROUP BY` multi-dimensi beserta penyajian blok tabel interaktif dan sintaksis grafik batang Mermaid.
* **Tugas Level 4 (L4 — *Analisis Korelasi Pearson & Penemuan Faktor Pendorong*):** Menguji perhitungan koefisien korelasi Pearson ($r$), ukuran sampel efektif ($n$), klasifikasi kekuatan hubungan, serta deteksi potensi pembalikan tren sub-kelompok (*Simpson's Paradox*).
* **Tugas Level 5 (L5 — *Uji Hipotesis Inferensial Terkontrol-FDR*):** Menguji komputasi simultan *Welch's two-sample t-test*, derajat kebebasan, *p-value*, koreksi *Benjamini–Hochberg FDR* ($q\text{-value}$), selisih median ($\Delta\text{Median}$), ukuran efek *Cohen's d*, dan ketepatan penarikan keputusan *Tolak $H_0$* vs. *Gagal Tolak $H_0$*.

---

## 3.6 Rancangan Skenario Pengujian Studi Ablasi (*Ablation Study*) dan Metrik Evaluasi

Guna mengisolasi dan membuktikan kontribusi empiris dari setiap komponen kebaruan ilmiah yang diusulkan pada **Tabula**, dirancang **Skenario Eksperimen Studi Ablasi Lima-Konfigurasi** yang dikendalikan langsung melalui sakelar `AblationConfig` pada panel **Audit Sistem** (Tabel 3.1).

**Tabel 3.1 Matriks Skenario Pengujian Studi Ablasi pada Platform *Tabula***

| Kode Skenario | Konfigurasi Sistem | *Vectorized Sketching & PII Guard* (`statisticalSketching`) | *Self-Healing SQL* (`selfHealingSQL`) | *3-Tier Closed-Loop Verifier* (`closedLoopFaithfulness`) | Tujuan & Hipotesis yang Diuji |
| :---: | :--- | :---: | :---: | :---: | :--- |
| **S1 (Proposed)** | **Tabula Full Architecture** | **Aktif (`true`)** | **Aktif (`true`)** | **Aktif (`true`)** | Mengukur performa optimal arsitektur penuh yang diusulkan. |
| **S2 (Ablasi-1)** | *Tabula w/o Statistical Sketch* | Nonaktif (`false`) | Aktif (`true`) | Aktif (`true`) | Menguji **H1**: mengukur dampak hilangnya konteks distribusi (*bare schema*) terhadap langkah kueri tambahan dan ketepatan estimator. |
| **S3 (Ablasi-2)** | *Tabula w/o Self-Healing SQL* | Aktif (`true`) | Nonaktif (`false`) | Aktif (`true`) | Menguji **H3**: mengukur penurunan tingkat keberhasilan eksekusi kueri ($\text{ESR}$) saat terjadi galat kompilasi SQL tanpa petunjuk skema. |
| **S4 (Ablasi-3)** | *Tabula w/o 3-Tier Verifier* | Aktif (`true`) | Aktif (`true`) | Nonaktif (`false`) | Menguji **H2**: mengukur tingkat halusinasi numerik mentah pada narasi LLM tanpa intervensi koreksi *closed-loop*. |
| **S5 (Baseline)** | *Baseline All-Ablated* | Nonaktif (`false`) | Nonaktif (`false`) | Nonaktif (`false`) | Merepresentasikan agen *Text-to-SQL* standar tanpa sketsa distribusi, tanpa *self-healing*, dan tanpa verifikasi angka otomatis. |

Selain eksperimen lintas konfigurasi ablasi (S1–S5), pengujian juga dijalankan lintas mode kapasitas model pada antarmuka **Tabula**—yakni **Mode Cepat** (*lightweight/flash reasoning*) dan **Mode Lengkap** (*deep/pro reasoning*)—untuk menganalisis ketahanan kerangka kerja pada ukuran model yang berbeda.

Setiap skenario dievaluasi menggunakan **lima metrik kuantitatif objektif**:

1. **Privacy Reduction Ratio ($\text{PRR}$, dalam %):**
   $$\text{PRR} = \frac{1}{T}\sum_{t=1}^{T} \left(1 - \frac{|\mathcal{P}_t|_{\text{bytes}}}{|\mathcal{D}|_{\text{bytes}}}\right) \times 100\%$$
   Ditambah audit biner kebocoran baris mentah dan PII ($\text{Raw Row & PII Leakage Count} = 0$).
2. **Execution Success Rate ($\text{ESR}$, dalam %):**
   $$\text{ESR} = \frac{N_{\text{first-try pass}} + N_{\text{self-healed pass}}}{N_{\text{total benchmark tasks}}} \times 100\%$$
   Mengukur persentase tugas analitik yang berhasil mengeksekusi kueri basis data hingga menghasilkan keluaran valid (termasuk mencatat proporsi kueri yang diselamatkan oleh *Self-Healing SQL*).
3. **Numerical Faithfulness Score ($\text{NFS}$, dalam %):**
   Mengukur persentase klaim kuantitatif pada laporan akhir yang terverifikasi secara deterministik terhadap jejak *ground-truth* DuckDB melalui verifikator 3-tingkat, serta mencatat peningkatan skor $\Delta\text{NFS} = \text{NFS}_{\text{post-repair}} - \text{NFS}_{\text{pre-repair}}$.
4. **Dekomposisi Latensi Eksekusi ($\text{Latency}$, dalam milidetik):**
   Memisahkan secara presisi waktu komputasi mesin lokal **DuckDB-WASM Latency** ($L_{\text{WASM}}$) dan waktu inferensi jaringan **LLM Latency** ($L_{\text{LLM}}$), di mana $L_{\text{total}} = L_{\text{WASM}} + L_{\text{LLM}}$.
5. **Verifikasi Keterlacakan Deterministik (*Provenance Hash Integrity*):**
   Ketersediaan kode sidik jari heksadesimal 8-karakter yang dihitung secara deterministik dari kombinasi identitas model, jumlah kueri SQL, jumlah skalar *ground-truth*, skor $\text{NFS}$, dan rasio $\text{PRR}$ pada setiap baris hasil eksperimen.

---

## 3.7 Lingkungan Implementasi dan Penggelaran Sistem (*Deployment Environment*)

Platform **Tabula** telah diimplementasikan secara penuh dan digelar pada lingkungan produksi web publik dengan spesifikasi teknis pada Tabel 3.2.

**Tabel 3.2 Spesifikasi Lingkungan Rekayasa dan Penggelaran Platform *Tabula***

| Komponen Sistem | Spesifikasi Teknologi yang Digunakan |
| :--- | :--- |
| **Nama & Domain Produksi** | **Tabula** — https://tabula.web.id |
| **Kerangka Kerja Antarmuka** | React 18, TypeScript 5.6 (Strict Mode), Vite Bundler, Dual-Theme UI (Terang/Gelap) |
| **Mesin Basis Data Lokal** | `@duckdb/duckdb-wasm` (*In-Browser Columnar OLAP Engine* berjalan pada *Web Worker*) |
| **Orkestrasi Agen & LLM** | Vercel AI SDK (`streamText` ReAct Loop) + Konektor Multi-Provider (DeepSeek, Google Gemini Native, Groq) |
| **Modul Pemrosesan Berkas** | Ingesti CSV/TSV & SheetJS Excel (`.xlsx`/`.xls`), Ekspor Buku Kerja Excel + Grafik Visual & Cetak PDF |
| **Instrumen Audit Ilmiah** | Modul *Audit Sistem* terintegrasi dengan Ekspor Telemetri CSV, Laporan Reprodusibel Markdown, dan Tabel LaTeX |

---

## 3.8 Jadwal Pelaksanaan Penelitian

**Tabel 3.3 Rencana Jadwal Pelaksanaan Penelitian Tesis**

| No | Tahapan Kegiatan Penelitian | Bulan 1 | Bulan 2 | Bulan 3 | Bulan 4 |
| :-: | :--- | :---: | :---: | :---: | :---: |
| 1 | Studi Literatur, Formulasi Masalah, dan Perancangan Arsitektur Hibrida *Tabula* | $\blacksquare$ | | | |
| 2 | Implementasi Mesin DuckDB-WASM, *Statistical Sketching*, & *PII Redaction* | $\blacksquare$ | $\blacksquare$ | | |
| 3 | Implementasi *3-Tier Closed-Loop Verifier*, *Self-Healing SQL*, & Fitur Fungsional | | $\blacksquare$ | | |
| 4 | Penggelaran Produksi (`tabula.web.id`) dan Pelaksanaan Seminar Proposal Tesis | | $\blacksquare$ | $\blacksquare$ | |
| 5 | Eksekusi Eksperimen Benchmark L1–L5 & Studi Ablasi (S1–S5) Lintas Mode Model | | | $\blacksquare$ | |
| 6 | Analisis Data Eksperimen, Penyusunan Bab 4 & Bab 5, serta Sidang Akhir Tesis | | | $\blacksquare$ | $\blacksquare$ |

---
---

# DAFTAR PUSTAKA

* Benjamini, Y., & Hochberg, Y. (1995). Controlling the false discovery rate: A practical and powerful approach to multiple testing. *Journal of the Royal Statistical Society: Series B (Methodological)*, 57(1), 289–300.
* Dwork, C., McSherry, F., Nissim, K., & Smith, A. (2006). Calibrating noise to sensitivity in private data analysis. *Theory of Cryptography Conference (TCC)*, 265–284.
* Gao, D., Wang, H., Li, Y., Xi, N., Peng, Z., Lin, W., ... & Zhou, J. (2024). Text-to-SQL empowered by large language models: A benchmark evaluation. *Proceedings of the VLDB Endowment*, 17(5), 1132–1145.
* Gou, Z., Shao, Z., Gong, Y., Shen, Y., Yang, Y., Duan, N., & Chen, W. (2024). CRITIC: Large language models can self-correct with tool-interactive critiquing. *International Conference on Learning Representations (ICLR)*.
* Hong, S., Lin, Y., Liu, B., Liu, B., Wu, B., Zhang, C., ... & Wu, C. (2024). Data Interpreter: An LLM agent for data science. *arXiv preprint arXiv:2402.18679*.
* Ji, Z., Lee, N., Frieske, R., Yu, T., Su, D., Xu, Y., ... & Fung, P. (2023). Survey of hallucination in natural language generation. *ACM Computing Surveys*, 55(12), 1–38.
* Kohn, A., Leis, V., & Neumann, T. (2022). DuckDB-Wasm: Fast analytical processing for the web. *Proceedings of the VLDB Endowment*, 15(12), 3574–3577.
* Li, J., Hui, B., Qu, G., Yang, J., Li, B., Li, B., ... & Li, Y. (2023). Can LLM already serve as a database interface? A big bench for large-scale database grounded text-to-SQLs. *Advances in Neural Information Processing Systems (NeurIPS)*, 36, 42330–42357.
* Madaan, A., Tandon, N., Gupta, P., Hallinan, S., Gao, L., Wiegreffe, S., ... & Clark, P. (2023). Self-Refine: Iterative refinement with self-feedback. *Advances in Neural Information Processing Systems (NeurIPS)*, 36, 46539–46594.
* Pourreza, M., & Rafiei, D. (2023). DIN-SQL: Decomposed in-context learning of text-to-SQL with self-correction. *Advances in Neural Information Processing Systems (NeurIPS)*, 36, 36339–36348.
* Qiao, B., Li, L., Zhang, X., He, S., Kang, Y., Zhang, C., ... & Rajmohan, S. (2024). TaskWeaver: A code-first agent framework for seamlessly planning and executing data analytics tasks. *arXiv preprint arXiv:2311.17541*.
* Raasveldt, M., & Mühleisen, H. (2019). DuckDB: An embeddable analytical database. *Proceedings of the 2019 International Conference on Management of Data (SIGMOD)*, 1981–1984.
* Republik Indonesia. (2022). *Undang-Undang Nomor 27 Tahun 2022 tentang Pelindungan Data Pribadi*. Lembaran Negara Republik Indonesia Tahun 2022 Nomor 196.
* Tukey, J. W. (1977). *Exploratory Data Analysis*. Addison-Wesley.
* Wang, B., Ren, C., Yang, J., Liang, X., Bai, J., Chai, L., ... & Li, Z. (2024). MAC-SQL: A multi-agent collaborative framework for text-to-SQL. *Proceedings of the 2025 International Conference on Computational Linguistics (COLING)*.
* Wang, Z., Zhang, H., Li, C. L., Eisenschlos, J. M., Perot, V., Wang, Z., ... & Pfister, T. (2024). Chain-of-Table: Evolving tables in the reasoning chain for table understanding. *International Conference on Learning Representations (ICLR)*.
* Welch, B. L. (1947). The generalization of 'Student's' problem when several different population variances are involved. *Biometrika*, 34(1/2), 28–35.
* Yao, S., Zhao, J., Yu, D., Du, N., Shafran, I., Narasimhan, K., & Cao, Y. (2023). ReAct: Synergizing reasoning and acting in language models. *International Conference on Learning Representations (ICLR)*.
* Yu, T., Zhang, R., Yang, K., Yasunaga, M., Wang, D., Li, Z., ... & Radev, D. (2018). Spider: A large-scale human-labeled dataset for complex and cross-domain semantic parsing and text-to-SQL task. *Proceedings of the 2018 Conference on Empirical Methods in Natural Language Processing (EMNLP)*, 3911–3921.
* Zhang, W., Shen, Y., Lu, W., & Zhuang, Y. (2024). Data-Copilot: Bridging billions of data and humans with autonomous workflow. *arXiv preprint arXiv:2306.07209*.
