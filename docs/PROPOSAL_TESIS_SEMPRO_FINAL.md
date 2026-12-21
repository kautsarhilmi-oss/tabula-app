# PROPOSAL TESIS PASCASARJANA (SEMINAR PROPOSAL: BAB 1 – BAB 3)

**Judul Resmi Tesis (Bahasa Indonesia):**
> **"Arsitektur Hibrida *Large Language Model* dan *In-Browser Database* untuk Analisis Data Tabular Terproteksi Privasi dengan Verifikasi Numerik Otomatis"**

**Judul Artikel Publikasi Jurnal Q1 Bereputasi (*English Title for Elsevier / IEEE Q1 Submission*):**
> *"A Hybrid In-Browser Database and Large Language Model Architecture for Privacy-Preserving Tabular Data Analytics with Automated Numerical Verification"*

---

## DAFTAR ISI PROPOSAL TESIS

* **BAB 1 PENDAHULUAN**
  * 1.1 Latar Belakang Masalah
  * 1.2 Identifikasi dan Perumusan Masalah (*Research Gaps*)
  * 1.3 Pertanyaan Penelitian (*Research Questions*)
  * 1.4 Tujuan Penelitian
  * 1.5 Kontribusi Ilmiah dan Kebaruan Penelitian (*Scientific Novelty*)
  * 1.6 Batasan Masalah (*Scope and Delimitations*)
  * 1.7 Manfaat Penelitian (Teoretis dan Praktis)
  * 1.8 Sistematika Penulisan Proposal
* **BAB 2 TINJAUAN PUSTAKA DAN LANDASAN TEORI**
  * 2.1 Tinjauan Penelitian Terdahulu (*State-of-the-Art Review*)
    * 2.1.1 Pendekatan *Text-to-SQL* dan Penalaran Data Tabular Berbasis LLM
    * 2.1.2 Agen Analitik Data Otonom dan Lingkungan Eksekusi
    * 2.1.3 Pelestarian Privasi Data pada Komputasi AI dan Peringkasan Statistik
    * 2.1.4 Fenomena Halusinasi Numerik (*Numerical Hallucination*) dan Metode Verifikasi
    * 2.1.5 Matriks Posisi Kebaruan Penelitian (*Research Positioning*)
  * 2.2 Landasan Teori
    * 2.2.1 Paradigma *Tool-Augmented Large Language Models* (ReAct)
    * 2.2.2 Mesin Basis Data Analitik Tersemat di Peramban (*DuckDB-WASM*)
    * 2.2.3 Karakterisasi Distribusi Data: Momen Statistik, Kemencengan (*Skewness*), Pagar Tukey ($1.5 \times \text{IQR}$), dan Entropi Shannon
    * 2.2.4 Inferensi Statistik Parametrik dan Non-Parametrik: *Welch's t-Test*, Ukuran Efek *Cohen's d*, Pergeseran Median, serta Kontrol *False Discovery Rate* (FDR) Benjamini–Hochberg
    * 2.2.5 Verifikasi Deterministik dan Pemulihan Kueri Mandiri (*SQL Self-Healing*)
  * 2.3 Kerangka Pemikiran Penelitian (*Conceptual Framework*)
  * 2.4 Hipotesis Penelitian
* **BAB 3 METODOLOGI PENELITIAN**
  * 3.1 Tahapan dan Alur Penelitian (*Research Methodology Workflow*)
  * 3.2 Arsitektur Sistem Hibrida (*Client-Side WASM vs Stateless Cloud LLM Boundary*)
  * 3.3 Metodologi Kontribusi 1: *Entropy- & Skewness-Aware Zero-Row Statistical Micro-Sketch Conditioning*
  * 3.4 Metodologi Kontribusi 2: *Automated Three-Tier Deterministic Numerical & Semantic Faithfulness Verification with Closed-Loop Auto-Repair*
  * 3.5 Metodologi Kontribusi 3: *Single-Pass Vectorized Analytical Execution, Compiler-Guided Self-Healing, and Confounding-Aware Hypothesis Testing*
  * 3.6 Dataset Penelitian dan Rancangan Pengujian Bertingkat (*5-Level Benchmark Suite L1–L5*)
  * 3.7 Protokol Eksperimen, Desain Studi Ablasi (*Ablation Study*), dan Metrik Evaluasi Kinerja
  * 3.8 Jadwal Pelaksanaan Penelitian
* **DAFTAR PUSTAKA**

---

# BAB 1
# PENDAHULUAN

## 1.1 Latar Belakang Masalah

Eksplorasi data tabular terstruktur (*tabular data analytics*) dan pengujian hipotesis statistik merupakan instrumen krusial dalam pengambilan keputusan berbasis bukti (*evidence-based decision making*) di berbagai ranah strategis, seperti sektor keuangan, rekam medis klinis, logistik, dan operasional bisnis. Namun, proses ekstraksi wawasan analitik dari tabel berskala besar secara konvensional menuntut kemahiran tinggi dalam bahasa kueri (*Structured Query Language* / SQL), pemrograman statistik (seperti Python atau R), serta pemahaman mendalam mengenai asumsi distribusi probabilitas data. Kesenjangan kompetensi teknis ini kerap menimbulkan hambatan aksesibilitas (*technical bottleneck*) bagi analis bisnis, akademisi non-komputasi, maupun pengambil kebijakan.

Kehadiran *Large Language Models* (LLM) generasi mutakhir telah membuka peluang otomatisasi analitik melalui pemahaman bahasa alami dan sintesis kode (*code generation*). Pengguna dapat mengajukan pertanyaan bisnis dalam bahasa percakapan sehari-hari, yang selanjutnya diterjemahkan oleh LLM menjadi kueri analitik dan narasi kesimpulan. Kendati demikian, pemanfaatan model bahasa komersial berbasis *cloud* (seperti ChatGPT atau Gemini) secara langsung pada analisis data tabular menghadapi dua permasalahan mendasar yang sangat kritis dalam dunia nyata: **risiko pelanggaran privasi data mentah** dan **kerentanan halusinasi numerik (*numerical hallucination*)**.

Permasalahan pertama adalah **dilema privasi dan kebocoran data mentah (*raw data privacy dilemma*)**. Model analitik *cloud* konvensional mensyaratkan pengguna untuk mengunggah berkas data mentah (CSV/Excel) ke peladen pihak ketiga agar model dapat membaca sampel baris data dan mengeksekusi analisis pada wadah komputasi jarak jauh (*remote cloud sandbox*). Pada sektor yang terikat regulasi kerahasiaan ketat (seperti UU Perlindungan Data Pribadi di Indonesia atau GDPR di Uni Eropa), pengunggahan data transaksi finansial atau riwayat pasien merupakan pelanggaran privasi yang tidak dapat ditoleransi. Selain itu, pengunggahan tabel berukuran ratusan ribu baris ($N > 10^5$) menimbulkan kendala latensi transmisi jaringan serta melampaui batas jendela konteks (*context window*) model. Sebaliknya, pendekatan *Text-to-SQL* konservatif yang berupaya menjaga privasi dengan hanya mengirimkan nama dan tipe kolom (*bare schema*) ke LLM justru menyebabkan **kebutaan distribusi statistik (*distributional blindness*)**. Tanpa informasi mengenai ketimpangan kemencengan data (*skewness* $\gamma_1$), proporsi data hilang (`NULL`), keberagaman kelas (*Shannon entropy* $H$), dan nilai pencilan (*outliers*), LLM kerap memilih estimator statistik yang keliru atau merumuskan kueri analitik yang bias.

Permasalahan kedua adalah **halusinasi numerik pasca-eksekusi (*post-execution numerical hallucination*)**. LLM pada hakikatnya merupakan model probabilistik (*autoregressive token predictor*), bukan mesin hitung deterministik. Sebagian besar literatur *Text-to-SQL* hanya mengevaluasi keberhasilan sintaksis kueri (*execution accuracy*), padahal pada alur kerja analitik ujung-ke-ujung (*end-to-end analytics*), LLM masih harus membaca tabel hasil eksekusi kueri dan menyintesisnya menjadi laporan naratif bagi pengambil keputusan. Pada tahap inilah distorsi faktual sering terjadi: LLM dapat salah mengutip angka desimal, keliru mengonversi proporsi persentase, mengira-ngira nilai signifikansi statistik ($p\text{-value}$), atau menyimpulkan korelasi yang berlawanan dengan fakta matematis. Di samping itu, algoritma verifikasi string sederhana sering kali gagal mengenali angka turunan aljabar yang sah (seperti selisih dua kelompok atau persentase komplementer $100\% - g$), sehingga berpotensi menghasilkan evaluasi yang tidak akurat.

Untuk mengatasi kedua tantangan tersebut secara simultan, penelitian ini mengusulkan sebuah **Arsitektur Hibrida *Large Language Model* dan *In-Browser Database*** yang memindahkan seluruh lingkungan eksekusi data tabular ke dalam mesin komputasi lokal berbasis WebAssembly (**DuckDB-WASM**) di peramban klien. Sistem ini memadukan eksekusi lokal berpelestari privasi dengan kemampuan penalaran tingkat tinggi LLM melalui tiga pilar metodologis:
1. **Pengondisian Sketsa Mikro-Statistik Sadar-Entropi dan Kemencengan Tanpa Eksposur Data Mentah:** Mesin lokal mengekstrak ringkasan parameter matematika padat ($\mu, \text{Median}, \sigma, \text{IQR}, \gamma_1, H_{\text{norm}}$) dalam satu lintasan memori linier peramban. Hanya ringkasan matematika non-identitas ini yang disuntikkan ke konteks LLM, sehingga model memiliki kesadaran distribusi penuh tanpa satu baris pun data mentah keluar dari perangkat klien (rasio reduksi privasi $\text{PRR} > 99.9\%$).
2. **Verifikasi Numerik Otomatis Tiga-Tingkat dengan Koreksi Mandiri Lingkar-Tertutup (*Automated Three-Tier Numerical & Semantic Faithfulness Verification*):** Sistem mengaudit secara deterministik setiap klaim angka pada narasi LLM terhadap jejak hasil eksekusi DuckDB (mencakup pencocokan langsung skala-adaptif, penutupan operasi aljabar orde pertama untuk selisih dan komplemen, serta pengaman polaritas signifikansi statistik), dan secara otonom memicu perbaikan mandiri (*auto-repair*) apabila terdeteksi halusinasi angka.
3. **Inferensi Analitik Tervektorisasi Satu-Lintasan dengan Pengendalian *False Discovery Rate* (FDR) dan Deteksi Paradoks Simpson:** Mengonsolidasikan audit kualitas data ($1.5 \times \text{IQR}$), matriks korelasi, dan pengujian hipotesis adaptif (*Welch's t-test*, *Cohen's d*, $\Delta\text{Median}$, dan koreksi Benjamini–Hochberg) ke dalam eksekusi vektor di WebAssembly berlatensi sub-detik.

---

## 1.2 Identifikasi dan Perumusan Masalah (*Research Gaps*)

Berdasarkan latar belakang di atas, perumusan kesenjangan penelitian (*research gaps*) yang diidentifikasi adalah:
1. **Kesenjangan Privasi vs. Kesadaran Distribusi:** Belum tersedianya arsitektur analitik hibrida yang mampu menjamin nol paparan baris data mentah (*zero raw-data exposure*) ke peladen pihak ketiga tanpa menyebabkan kebutaan distribusi (*distributional blindness*) pada LLM saat menangani tabel berskala ratusan ribu baris di peramban web.
2. **Kesenjangan Verifikasi Integritas Numerik Pasca-Eksekusi:** Belum adanya mekanisme verifikasi deterministik otomatis yang mampu memvalidasi klaim angka langsung, angka turunan operasi aljabar ($\Delta = |g_1 - g_2|$ dan $100\% - g$), serta keselarasan makna polaritas signifikansi statistik pada narasi LLM secara *closed-loop* lintas berbagai penyedia model.
3. **Kesenjangan Efisiensi Eksekusi dan Pengendalian Positif Palsu Multi-Hipotesis:** Pendekatan generasi kueri analitik konvensional pada agen LLM rentan terhadap kegagalan sintaksis, pemindaian tabel berulang yang lambat, serta pengujian multi-variabel tanpa kendali laju penemuan palsu (*False Discovery Rate* / FDR) dan pengabaian potensi pembalikan tren sub-grup (*Simpson's Paradox*).

---

## 1.3 Pertanyaan Penelitian (*Research Questions*)

Penelitian ini bertujuan menjawab empat pertanyaan penelitian (*Research Questions* / RQ) berikut:
* **RQ1:** Bagaimana merancang representasi *Statistical Micro-Sketch* berbasis DuckDB-WASM yang menyandikan parameter lokasi, kuantil, kemencengan ($\gamma_1$), dan entropi Shannon ($H_{\text{norm}}$) sehingga mencapai rasio proteksi privasi $\text{PRR} > 99\%$ tanpa mengirimkan satu baris pun data mentah ke LLM?
* **RQ2:** Bagaimana merumuskan algoritma *Automated Three-Tier Deterministic Numerical & Semantic Verification* dan mekanisme perbaikan lingkar-tertutup (*closed-loop auto-repair*) untuk mengeliminasi halusinasi angka pada narasi keluaran LLM hingga mencapai skor faktualitas numerik $\text{NFS} \ge 90\%$?
* **RQ3:** Bagaimana mengintegrasikan eksekusi analitik vektor satu-lintasan, pemulihan mandiri SQL terpandu kompilator (*compiler-guided self-healing*), dan pengujian hipotesis adaptif terkontrol Benjamini–Hochberg FDR di dalam memori peramban klien?
* **RQ4:** Bagaimana dampak kontribusi masing-masing komponen metodologis berdasarkan studi ablasi (*ablation study*) terhadap tingkat keberhasilan eksekusi ($\text{ESR}$), skor faktualitas numerik ($\text{NFS}$), rasio reduksi privasi ($\text{PRR}$), dan latensi komputasi pada skenario pengujian analitik berjenjang (Level L1 hingga L5)?

---

## 1.4 Tujuan Penelitian

1. Mengembangkan arsitektur sistem analitik data hibrida yang memisahkan batas eksekusi data lokal di memori peramban (*DuckDB-WASM*) dengan batas penalaran bahasa di *cloud LLM*.
2. Mengimplementasikan operator ekstraksi *Statistical Micro-Sketch* satu-lintasan yang memberikan pemahaman bentuk distribusi kepada LLM dengan jaminan nol baris data mentah keluar dari perangkat lokal.
3. Membangun modul *Automated Numerical & Semantic Verification* tiga-tingkat yang mengaudit draf narasi LLM terhadap angka *ground-truth* database dan melakukan koreksi otomatis sebelum ditampilkan ke pengguna.
4. Mengintegrasikan perkakas analisis statistik tervektorisasi lokal yang mencakup deteksi pencilan Tukey $1.5 \times \text{IQR}$, matriks korelasi, pengujian hipotesis *Welch's t-test* dengan kendali Benjamini–Hochberg FDR, serta pemulihan ralat SQL mandiri.
5. Mengevaluasi performa arsitektur yang diusulkan secara empiris menggunakan *5-Level Benchmark Suite* dan studi ablasi pada dataset dunia nyata berskala besar ($N \approx 7 \times 10^5$ baris).

---

## 1.5 Kontribusi Ilmiah dan Kebaruan Penelitian (*Scientific Novelty*)

1. **Kontribusi Metodologis 1 — *Entropy- & Skewness-Aware Zero-Row Statistical Micro-Sketch Conditioning*:** Formulasi representasi sketsa distribusi kompak non-identitas yang diekstrak langsung di memori WebAssembly peramban. Sketsa ini menyandikan momen ketiga kemencengan ($\gamma_1$), rentang interkuartil ($\text{IQR}$), klasifikasi bentuk distribusi, serta entropi Shannon kategori ternormalisasi ($H_{\text{norm}}$), sehingga menjembatani kesadaran statistik LLM dengan jaminan proteksi privasi $\text{PRR} > 99.9\%$.
2. **Kontribusi Metodologis 2 — *Automated Three-Tier Deterministic Numerical & Semantic Faithfulness Verification with Closed-Loop Repair*:** Algoritma verifikasi deterministik pasca-generasi yang memadukan toleransi adaptif-skala multi-presisi (*Tier-1*), penutupan operasi aljabar orde pertama untuk selisih dan komplemen (*Tier-2*), serta pencegahan kontradiksi polaritas signifikansi statistik (*Tier-3*), dilengkapi mekanisme intervensi koreksi otomatis sebelum laporan disajikan.
3. **Kontribusi Metodologis 3 — *Single-Pass Vectorized Analytical Execution with Benjamini–Hochberg FDR Control & Simpson's Paradox Detection*:** Penyatuan operasi audit kualitas data, korelasi Pearson, dan pengujian multi-hipotesis simultan (*Welch's t-test*, *Cohen's d*, dan pergeseran non-parametrik $\Delta\text{Median}$) di bawah kendali tingkat penemuan palsu Benjamini–Hochberg serta deteksi pembalikan tren sub-grup dalam satu kueri vektor WebAssembly berkecepatan tinggi.

---

## 1.6 Batasan Masalah

1. Format data masukan dibatasi pada data tabular terstruktur (CSV, TSV, atau lembar kerja Excel `.xlsx`/`.xls`) yang dimuat langsung ke memori linier peramban web klien.
2. Lingkungan eksekusi analitik lokal beroperasi di dalam batas alokasi memori peramban klien modern berbasis WebAssembly (mendukung tabel hingga skala ratusan ribu hingga satu juta baris).
3. Seluruh interaksi SQL analitik berada di bawah pengaman baca-saja (*Read-Only Guardrail*) untuk menjamin keutuhan dataset sumber.
4. Verifikasi faktualitas numerik difokuskan pada integritas nilai-nilai kuantitatif dan klaim signifikansi statistik terhadap jejak eksekusi deterministik basis data.

---

## 1.7 Manfaat Penelitian

* **Manfaat Teoretis:** Memperkaya khazanah keilmuan Informatika pada domain *Neuro-Symbolic AI*, *Privacy-Preserving Machine Learning*, dan integrasi *In-Browser OLAP Database* dengan *Large Language Models*.
* **Manfaat Praktis:** Menyediakan platform asisten data cerdas berstandar ilmiah yang mendukung produktivitas empat peran data sekaligus—*Data Engineer* (audit data & pipeline ETL), *Data Analyst* (visualisasi & uji hipotesis formal), *Data Scientist* (pemilihan model prediksi berbasis karakteristik data), serta *Admin/Eksekutif* (rekapitulasi terverifikasi dan unduh data bersih 1-klik).

---

## 1.8 Sistematika Penulisan Proposal

Proposal ini disusun dalam tiga bab: **Bab 1 Pendahuluan** (latar belakang, identifikasi masalah, pertanyaan dan tujuan penelitian, kebaruan ilmiah, dan batasan masalah), **Bab 2 Tinjauan Pustaka dan Landasan Teori** (kajian literatur mutakhir, matriks posisi kebaruan, landasan teori komputasi dan matematika, kerangka pemikiran, dan hipotesis), serta **Bab 3 Metodologi Penelitian** (tahapan riset, arsitektur sistem, formulasi matematis ketiga inovasi, spesifikasi dataset dan skenario benchmark L1–L5, serta protokol studi ablasi).

---
---

# BAB 2
# TINJAUAN PUSTAKA DAN LANDASAN TEORI

## 2.1 Tinjauan Penelitian Terdahulu (*State-of-the-Art Review*)

### 2.1.1 Pendekatan *Text-to-SQL* dan Penalaran Data Tabular Berbasis LLM
Penerjemahan bahasa alami ke bahasa basis data relasional (*Text-to-SQL*) telah mengalami lompatan kapabilitas melalui pemanfaatan LLM dan metode penalaran dekomposisi rantai pikiran (*chain-of-thought*), seperti DIN-SQL (Pourreza & Rafiei, 2023), DAIL-SQL (Gao et al., 2024), dan MAC-SQL (Wang et al., 2024). Meskipun mencapai akurasi eksekusi tinggi pada tolok ukur akademis seperti Spider dan BIRD, metode-metode tersebut umumnya hanya mengandalkan metadata skema kolom (*bare schema*). Akibatnya, model mengalami kebutaan terhadap variansi statistik aktual di dalam tabel. Sebaliknya, metode penalaran tabel langsung seperti TableGPT dan Chain-of-Table (Wang et al., 2024) yang menyisipkan baris tabel mentah ke dalam prompt LLM tidak dapat diterapkan pada tabel besar karena keterbatasan jendela konteks serta melanggar kerahasiaan data.

### 2.1.2 Agen Analitik Data Otonom dan Lingkungan Eksekusi
Perkembangan agen analitik berbasis LLM seperti Data-Copilot (Zhang et al., 2024), TaskWeaver (Qiao et al., 2024), dan Data Interpreter (Hong et al., 2024) mengadopsi kerangka kerja *ReAct* (Yao et al., 2023) untuk mengeksekusi kode Python dan visualisasi di lingkungan *server-side container*. Meskipun fleksibel, ketergantungan pada peladen jarak jauh mengharuskan pengunggahan seluruh dataset mentah ke infrastruktur penyedia, menimbulkan kerentanan keamanan data institusional. Selain itu, eksekusi skrip dinamis pada agen-agen tersebut rentan mengalami kegagalan waktu-jalan (*runtime error*) serta belum menerapkan standardisasi koreksi pengujian multi-hipotesis statistik formal.

### 2.1.3 Pelestarian Privasi Data pada Komputasi AI dan Peringkasan Statistik
Teknik perlindungan privasi data tradisional pada pembelajaran mesin umumnya bertumpu pada *Differential Privacy* (Dwork et al., 2006) yang menginjeksikan derau acak pada komputasi agregasi. Namun, penambahan derau tersebut merusak ketepatan angka statistik deterministik yang krusial bagi audit kualitas dan pelaporan bisnis. Sementara itu, kemajuan teknologi WebAssembly pada sistem basis data kolumnar, khususnya DuckDB-WASM (Kohn et al., 2022; Raasveldt & Mühleisen, 2019), membuka peluang baru untuk menjalankan operasi analitik OLAP secara aman di dalam peramban klien tanpa transmisi data keluar.

### 2.1.4 Fenomena Halusinasi Numerik (*Numerical Hallucination*) dan Metode Verifikasi
Halusinasi pada model bahasa besar merupakan fenomena terdokumentasi secara luas di mana model menghasilkan pernyataan yang meyakinkan namun bertentangan dengan fakta sumber (Ji et al., 2023). Dalam domain kuantitatif, halusinasi numerik termanifestasi dalam bentuk kesalahan kutip angka, kesalahan operasi aritmetika, maupun fabrikasi parameter signifikansi ($p\text{-value}$). Kerangka verifikasi berbasis *LLM-as-a-Judge* (seperti G-Eval) tetap bersifat probabilistik dan rentan terhadap ketidakkonsistenan. Diperlukan algoritma verifikasi deterministik pasca-eksekusi yang menjembatani korespondensi antara token teks narasi dengan keluaran basis data relasional.

### 2.1.5 Matriks Posisi Kebaruan Penelitian (*Research Positioning*)

**Tabel 2.1 Matriks Perbandingan Penelitian Terdahulu (*State-of-the-Art Positioning*)**

| Aspek / Dimensi Metodologi | DIN-SQL (2023) | Data Interpreter (2024) | Chain-of-Table (2024) | TaskWeaver (2024) | **Arsitektur yang Diusulkan (Tesis Ini)** |
| :--- | :---: | :---: | :---: | :---: | :---: |
| **Batas Eksekusi Komputasi** | Peladen Cloud | Wadah Sandbox Cloud | LLM Prompt Token | Peladen Cloud | **100% In-Browser (DuckDB-WASM)** |
| **Tingkat Proteksi Privasi** | Tinggi (*Bare Schema*) | Rendah (Data Diunggah) | Nol (Baris di Prompt) | Rendah (Data Diunggah) | **Maksimal (*Strict Zero-Row*, $\text{PRR} > 99.9\%$)** |
| **Kondisi Distribusi Statistik** | Buta Distribusi | Sebagian (via Python) | Parsial (Sampel Baris) | Sebagian | **Kaya ($\mu, \text{Med}, \sigma, \text{IQR}, \gamma_1, H_{\text{norm}}$)** |
| **Mitigasi Halusinasi Numerik** | Tidak Ada | Tidak Ada | Terbatas | Tidak Ada | **Otomatis 3-Tingkat (Skala, Aljabar, Polaritas)** |
| **Mekanisme Koreksi Mandiri** | Koreksi Sintaks SQL | Umpan Balik Eksekusi | Iterasi Langkah | Retry Skrip | **Closed-Loop Faithfulness Auto-Repair** |
| **Uji Hipotesis Terstandarisasi** | Tidak Ada | Kode Python Bebas | Tidak Ada | Kode Bebas | **Vektor Adaptif + Benjamini–Hochberg FDR** |

---

## 2.2 Landasan Teori

### 2.2.1 Paradigma *Tool-Augmented Large Language Models* (ReAct)
Paradigma *Reasoning and Acting* memformulasikan interaksi agen cerdas sebagai proses penentuan keputusan berbasis riwayat observasi $h_t$. Pada setiap langkah, model menghasilkan pemikiran internal (*thought*) dan aksi eksternal (*tool action*) $a_t \in \mathcal{T}$. Pendelegasian tugas komputasi ke perkakas deterministik membebaskan jaringan saraf LLM dari keharusan menghitung nilai aritmetika di dalam representasi bobot parametriknya.

### 2.2.2 Mesin Basis Data Analitik Tersemat di Peramban (*DuckDB-WASM*)
DuckDB mengimplementasikan mesin eksekusi relasional kolumnar tervektorisasi (*vectorized query execution*) yang memproses data dalam potongan vektor berukuran 1.024 hingga 2.048 tupel. Kompilasi ke standar instruksi WebAssembly memungkinkan eksekusi kueri agregasi SQL kompleks di atas memori linier peramban web modern dengan utilisasi *CPU cache* yang efisien dan jaminan isolasi keamanan sisi klien.

### 2.2.3 Karakterisasi Distribusi Data: Momen Statistik, Kemencengan, Pagar Tukey, dan Entropi Shannon
Karakterisasi fitur numerik $X = \{x_1, \dots, x_N\}$ dilakukan tanpa mengungkap data individu melalui kombinasi parameter:
1. **Pagar Kuartil Tukey ($1.5 \times \text{IQR}$):** Didefinisikan dengan kuartil pertama $Q_{0.25}$ dan kuartil ketiga $Q_{0.75}$, di mana rentang interkuartil $\text{IQR} = Q_{0.75} - Q_{0.25}$. Nilai di luar interval $[Q_{0.25} - 1.5\text{IQR}, \; Q_{0.75} + 1.5\text{IQR}]$ diklasifikasikan sebagai pencilan (*outlier*).
2. **Koefisien Kemencengan (*Skewness* $\gamma_1$):** Mengukur derajat ketidaksimetrisan sebaran probabilitas:
   $$\gamma_1 = \frac{\frac{1}{N}\sum_{i=1}^N (x_i - \mu)^3}{\sigma^3}$$
   Distribusi diklasifikasikan menjadi *symmetric* ($|\gamma_1| \le 0.5$), *moderately skewed* ($0.5 < |\gamma_1| \le 1.0$), dan *highly skewed* ($|\gamma_1| > 1.0$).
3. **Entropi Informasi Shannon Ternormalisasi ($H_{\text{norm}}$):** Untuk variabel kategorikal beranggotakan $K$ kelas dengan frekuensi relatif $p_k = c_k / N$:
   $$H_{\text{norm}} = -\frac{1}{\log_2 K} \sum_{k=1}^K p_k \log_2(p_k), \quad H_{\text{norm}} \in [0, 1]$$
   Nilai $H_{\text{norm}} \approx 1$ menunjukkan distribusi kelas yang seragam/seimbang, sementara $H_{\text{norm}} \approx 0$ mencerminkan ketidakseimbangan kelas ekstrem.

### 2.2.4 Inferensi Statistik Parametrik dan Non-Parametrik Terkontrol-FDR
Perbandingan dua kelompok independen $A$ dan $B$ pada data berukuran sampel besar menggunakan **Uji-$t$ Dua-Sampel Welch (*Welch's t-test*)** yang robust terhadap heterogenitas varians ($s_A^2 \neq s_B^2$):
$$t = \frac{\bar{x}_A - \bar{x}_B}{\sqrt{\frac{s_A^2}{n_A} + \frac{s_B^2}{n_B}}}, \qquad \nu = \frac{\left(\frac{s_A^2}{n_A} + \frac{s_B^2}{n_B}\right)^2}{\frac{(s_A^2/n_A)^2}{n_A-1} + \frac{(s_B^2/n_B)^2}{n_B-1}}$$
didampingi ukuran efek terstandarisasi **Cohen's $d$** serta selisih nilai tengah non-parametrik ($\Delta\text{Median} = Q_{0.50}^{(A)} - Q_{0.50}^{(B)}$).
Ketika menguji $m$ fitur secara simultan, prosedur **Benjamini–Hochberg (BH)** diterapkan pada nilai-$p$ terurut $p_{(1)} \le \dots \le p_{(m)}$ untuk menghitung nilai-$p$ terkoreksi (*adjusted $p\text{-value}$* / $q\text{-value}$):
$$q_{(k)} = \min_{j \ge k} \left(\min\left(1, \frac{m}{j} p_{(j)}\right)\right)$$
sehingga laju kesalahan penemuan palsu (*False Discovery Rate*) tetap terkendali pada ambang batas signifikansi $\alpha = 0.05$.

---

## 2.3 Kerangka Pemikiran Penelitian (*Conceptual Framework*)

```mermaid
flowchart TD
    subgraph ProblemZone ["Kesenjangan Masalah Eksisting"]
        P1["Eksposur Data Mentah ke Cloud vs Kebutaan Distribusi Bare Schema"]
        P2["Halusinasi Numerik Pasca-Eksekusi pada Narasi Laporan LLM"]
        P3["Kerapuhan Sintaksis SQL & Inflasi Positif Palsu pada Multi-Hipotesis"]
    end

    subgraph SolutionZone ["Pilar Inovasi Metodologis (Novelty)"]
        S1["Entropy- & Skewness-Aware Zero-Row Statistical Micro-Sketch S(D)"]
        S2["Automated Three-Tier Deterministic Faithfulness Verifier & Auto-Repair"]
        S3["Single-Pass Vectorized Execution, Self-Healing SQL, & BH-FDR Testing"]
    end

    subgraph TargetZone ["Metrik & Luaran Kinerja"]
        T1["Privasi Maksimal: PRR > 99.9% (0 Baris Mentah Terkirim)"]
        T2["Integritas Data: Numerical Faithfulness Score NFS >= 90%"]
        T3["Keandalan Komputasi: ESR = 100% & Latensi Sub-Detik"]
    end

    P1 --> S1 --> T1
    P2 --> S2 --> T2
    P3 --> S3 --> T3
```
**Gambar 2.1 Diagram Kerangka Pemikiran Penelitian**

---

## 2.4 Hipotesis Penelitian

* **H1:** Pengondisian sketsa mikro-statistik sadar-kemencengan dan entropi ($\mathcal{S}(\mathcal{D})$) menghasilkan rasio reduksi eksposur data ($\text{PRR}$) di atas $99.9\%$ dengan nol baris data mentah terkirim, sekaligus mempertahankan ketepatan LLM dalam memilih strategi analisis statistik.
* **H2:** Penerapan algoritma verifikasi numerik otomatis tiga-tingkat dan perbaikan lingkar-tertutup (*closed-loop auto-repair*) meningkatkan skor faktualitas numerik ($\text{NFS}$) secara signifikan dibandingkan arsitektur tanpa verifikasi tertutup hingga mencapai $\text{NFS} \ge 90\%$.
* **H3:** Integrasi eksekusi vektor satu-lintasan dengan pemulihan kueri SQL mandiri dan koreksi Benjamini–Hochberg FDR menjamin tingkat keberhasilan eksekusi ($\text{ESR}$) dan meminimalkan positif palsu pada pengujian inferensial multi-variabel.

---
---

# BAB 3
# METODOLOGI PENELITIAN

## 3.1 Tahapan dan Alur Penelitian (*Research Methodology Workflow*)

Penelitian ini mengikuti metodologi riset rekayasa komputasi dan eksperimen kuantitatif (*Design Science & Empirical Evaluation*) melalui enam tahap:
1. **Tahap 1 — Pemuatan Data Lokal & Inisialisasi Basis Data:** Pengguna memuat dataset tabular ke dalam lingkungan basis data *in-memory* DuckDB-WASM di peramban web klien.
2. **Tahap 2 — Ekstraksi Sketsa Mikro-Statistik (Kontribusi 1):** Ekstraksi parameter sebaran distribusi satu-lintasan ke tembolok memori RAM lokal ($0\text{ ms}$) dan pembentukan prompt pengondisian.
3. **Tahap 3 — Orkestrasi Agen & Eksekusi Perkakas Tervektorisasi (Kontribusi 3):** Penerjemahan instruksi pengguna menjadi pemanggilan perkakas analitik deterministik (SQL, kualitas data, korelasi, dan inferensi hipotesis terkontrol FDR) dengan pemulihan sintaksis mandiri.
4. **Tahap 4 — Verifikasi Numerik Otomatis Tiga-Tingkat & Koreksi Mandiri (Kontribusi 2):** Audit kecocokan nilai numerik dan polaritas semantik pada draf respons LLM terhadap jejak eksekusi DuckDB, serta eksekusi koreksi otomatis jika skor $\text{NFS} < 90\%$.
5. **Tahap 5 — Evaluasi Tolok Ukur Bertingkat (L1–L5) & Studi Ablasi:** Pengujian sistem pada berbagai tingkat kompleksitas dan konfigurasi ablasi komponen.
6. **Tahap 6 — Sintesis Hasil, Visualisasi, dan Penarikan Kesimpulan.**

---

## 3.2 Arsitektur Sistem Hibrida (*Client-Side WASM vs Stateless Cloud LLM Boundary*)

```mermaid
flowchart TD
    User["Pengguna (Analis / Peneliti di Browser)"] -->|"Unggah CSV/Excel"| WASM["Mesin Basis Data In-Memory DuckDB-WASM (:memory:)"]
    WASM -->|"Pemindaian Vektor Satu-Lintasan"| Sketch["Sketsa Mikro-Statistik S(D) (0 Baris Mentah)"]
    Sketch -->|"Konteks Pengondisian (PRR > 99.9%)"| LLM["Orkestrator Large Language Model (Gemini / DeepSeek / Groq)"]
    
    LLM -->|"Pemanggilan Aksi"| Tools["Perkakas Analitik Deterministik Lokal"]
    subgraph ClientBoundary ["Batas Keamanan Komputasi Lokal Klien (WebAssembly)"]
        WASM
        Sketch
        Tools --> T1["inspect_schema (Tembolok RAM 0ms)"]
        Tools --> T2["run_sql (Guardrail Baca-Saja)"]
        Tools --> T3["audit_data_quality (1.5x IQR & Skor DHS)"]
        Tools --> T4["analyze_correlations (Pearson r & Simpson's Check)"]
        Tools --> T5["test_hypothesis (Welch-t, Cohen-d, Delta-Med, BH-FDR)"]
        Tools --> T6["explain_query_plan (Pohon Eksekusi Fisik)"]
    end

    Tools -->|"Ralat Kompilator SQL"| SelfHeal["Compiler-Guided SQL Self-Healing"]
    SelfHeal -->|"Koreksi Kueri Otonom"| LLM
    Tools -->|"Jejak Ground-Truth G"| Verifier["Automated Three-Tier Numerical & Semantic Verifier"]
    LLM -->|"Draf Narasi Laporan C"| Verifier
    Verifier -->|"NFS < 90% (Koreksi Otomatis)"| Repair["Closed-Loop Auto-Repair Intervention"]
    Repair --> LLM
    Verifier -->|"NFS >= 90% (Terverifikasi)"| UI["Tabel Interaktif, Grafik Mermaid, Unduh CSV & Segel Audit SHA"]
```
**Gambar 3.1 Arsitektur Sistem Hibrida *In-Browser Database* dan *Large Language Model***

---

## 3.3 Metodologi Kontribusi 1: *Entropy- & Skewness-Aware Zero-Row Statistical Micro-Sketch Conditioning*

Diberikan dataset tabular $\mathcal{D}$ berukuran $N$ baris dan $M$ kolom $\{X_1, \dots, X_M\}$. Sistem mengekstrak sketsa mikro-statistik $\mathcal{S}(\mathcal{D}) = \{s_1, \dots, s_M\}$ menggunakan pemindaian batch vektor terpadu di dalam memori peramban:

$$
s_j = \begin{cases}
\Big(\text{type}_j, \eta_j, \delta_j, \mu_j, Q_{0.50}^{(j)}, \sigma_j, Q_{0.25}^{(j)}, Q_{0.75}^{(j)}, \text{IQR}_j, \gamma_1^{(j)}, \phi_j, x_{\min}^{(j)}, x_{\max}^{(j)}\Big), & \text{jika } X_j \text{ numerik} \\[8pt]
\Big(\text{type}_j, \eta_j, \delta_j, H_{\text{norm}}(X_j), \big\{\left(v_k, c_k, p_k\right)\big\}_{k=1}^{\min(\delta_j, 12)}\Big), & \text{jika } X_j \text{ kategorikal}
\end{cases}
$$

di mana:
* $\eta_j$ adalah jumlah nilai hilang (`NULL`), $\delta_j$ adalah kardinalitas nilai unik.
* $\text{IQR}_j = Q_{0.75}^{(j)} - Q_{0.25}^{(j)}$ adalah rentang interkuartil empiris.
* $\gamma_1^{(j)}$ adalah koefisien kemencengan (*skewness*), dan $\phi_j \in \{\text{symmetric}, \text{moderately\_skewed}, \text{highly\_skewed}\}$ adalah klasifikasi bentuk sebaran data.
* $H_{\text{norm}}(X_j) \in [0, 1]$ adalah entropi Shannon ternormalisasi yang menyandikan keseimbangan proporsi kelas.

Ketika pengondisian aktif, pengaman **Strict Zero-Row Privacy Guard** memastikan tidak ada baris data individu yang dimasukkan ke prompt LLM. Efisiensi proteksi privasi diukur melalui rasio reduksi data (**Privacy Reduction Ratio** / $\text{PRR}$):
$$\text{PRR} = \left(1 - \frac{|\mathcal{P}|_{\text{bytes}}}{|\mathcal{D}|_{\text{bytes}}}\right) \times 100\%$$
dengan $|\mathcal{D}|_{\text{bytes}}$ adalah ukuran dataset mentah di RAM dan $|\mathcal{P}|_{\text{bytes}}$ adalah ukuran muatan sketsa teks yang dikirim ke LLM.

---

## 3.4 Metodologi Kontribusi 2: *Automated Three-Tier Deterministic Numerical & Semantic Faithfulness Verification with Closed-Loop Repair*

Setelah draf respons naratif LLM dihasilkan dengan himpunan klaim numerik $C = \{c_1, \dots, c_L\}$, sistem mengagregasikan seluruh nilai skalar numerik dari jejak eksekusi perkakas DuckDB ke dalam himpunan *ground-truth* $G = \{g_1, \dots, g_K\}$ serta skala persentasenya.

Verifikasi dilakukan melalui mekanisme deterministik tiga-tingkat (**Three-Tier Grounding Verifier**):

1. **Tingkat 1 (*Tier-1: Scale-Adaptive Direct & Complement Match*):**
   Klaim $c_\ell$ dinyatakan cocok langsung dengan skalar $g \in G$ apabila memenuhi presisi desimal $r \in \{0..4\}$, toleransi adaptif-skala hibrida, atau komplemen persentase:
   $$\mathcal{M}_1(c_\ell, g) = \mathbb{I}\Big(\min_{r \in \{0..4\}} |c_\ell - \text{round}(g, r)| = 0 \;\lor\; |c_\ell - g| \le \max(0.015, 10^{-3}|g|) \;\lor\; (0 < g < 100 \land |c_\ell - (100 - g)| \le \epsilon)\Big)$$

2. **Tingkat 2 (*Tier-2: First-Order Algebraic Closure*):**
   Memeriksa apakah klaim $c_\ell$ merupakan hasil operasi aljabar sah (selisih absolut $|g_i - g_j|$ atau penjumlahan $g_i + g_j$) dari pasangan skalar dalam langkah eksekusi yang sama:
   $$\mathcal{M}_2(c_\ell, G) = \mathbb{I}\Big(\exists (g_i, g_j) \in G_{\text{step}} \times G_{\text{step}} \text{ s.d. } \mathcal{M}_1(c_\ell, |g_i - g_j|) = 1 \;\lor\; \mathcal{M}_1(c_\ell, g_i + g_j) = 1\Big)$$

3. **Tingkat 3 (*Tier-3: Semantic Polarity & Significance Contradiction Guard*):**
   Mendeteksi jika teks narasi mengklaim suatu variabel berpengaruh *"signifikan secara statistik"* padahal jejak uji *ground-truth* menunjukkan nilai $p_{\text{adj}} \ge 0.05$. Jika kontradiksi semantik terdeteksi, skor faktualitas diberikan penalti penyesuaian.

Skor akhir **Numerical Faithfulness Score ($\text{NFS}$)** didefinisikan sebagai:
$$\text{NFS}(C, G) = \frac{1}{|C|} \sum_{\ell=1}^{|C|} \text{verified}(c_\ell) \times 100\%$$

Apabila $|C| \ge 3$ dan $\text{NFS} < 90\%$, modul **Closed-Loop Auto-Repair** secara otomatis menyuntikkan daftar token yang tidak terverifikasi beserta nilai *ground-truth* DuckDB untuk menghasilkan laporan akhir yang terverifikasi penuh sebelum ditampilkan kepada pengguna.

---

## 3.5 Metodologi Kontribusi 3: *Single-Pass Vectorized Analytical Execution, Compiler-Guided Self-Healing, and Confounding-Aware Hypothesis Testing*

1. **Audit Kualitas Data Tervektorisasi ($1.5 \times \text{IQR}$):** Perkakas `audit_data_quality` menghitung batas pagar Tukey dan skor kebersihan data komposit (**Composite Data Hygiene Score** / $\text{DHS}$):
   $$\text{DHS}(\mathcal{D}) = 0.5 \left(100 - \frac{100 \sum \eta_j}{M \cdot N}\right) + 0.3 \left(\frac{100 \cdot |\text{distinct}(\mathcal{D})|}{N}\right) + 0.2 \left(\frac{100 \sum \mathbb{I}(\delta_j > 1)}{M}\right)$$
2. **Inferensi Multi-Hipotesis Adaptif Terkendali Benjamini–Hochberg FDR:** Perkakas `test_hypothesis` mengeksekusi kueri agregasi batch vektor untuk menghitung statistik-$t$ Welch, derajat kebebasan Welch–Satterthwaite, ukuran efek *Cohen's d*, selisih median ($\Delta\text{Median}$), dan nilai-$p$ terkoreksi $p_{\text{adj}}$ (BH-FDR) untuk puluhan fitur secara simultan dalam puluhan milidetik.
3. **Pendeteksi Paradoks Simpson Otomatis:** Perkakas `analyze_correlations` mengevaluasi korelasi global ($r_{\text{global}}$) terhadap korelasi bersyarat sub-grup pada variabel pengganggu potensial ($r_{\text{sub}}$) guna memperingatkan pengguna jika terjadi pembalikan tanda korelasi secara lokal.
4. **Pemulihan SQL Terpandu Kompilator (*Compiler-Guided SQL Self-Healing*):** Menangkap pesan ralat kompilator DuckDB dan menyuntikkan skema valid kolom ke LLM untuk melakukan perbaikan kueri berulang secara otonom.

---

## 3.6 Dataset Penelitian dan Rancangan Pengujian Bertingkat (*5-Level Benchmark Suite L1–L5*)

Penelitian dievaluasi menggunakan dataset standar berskala besar **Airline Passenger Satisfaction** ($N \approx 699.635$ baris, 23 atribut campuran) serta dapat direplikasi pada dataset tabular lainnya. Protokol pengujian disusun ke dalam lima level analitik:
* **Level L1 (*Descriptive Profiling*):** Menghitung dimensi baris/kolom, pembagian proporsi target, serta statistik dasar ($\mu, \text{Med}, \sigma, \text{Min}, \text{Max}, \gamma_1$).
* **Level L2 (*Data Hygiene & Outlier Audit*):** Menghitung skor $\text{DHS}$, rasio nilai hilang, duplikat, serta batas pagar pencilan $1.5 \times \text{IQR}$.
* **Level L3 (*Multi-Segment SQL & Visualization*):** Menghasilkan kueri agregasi SQL multi-dimensi `GROUP BY` beserta tabel JSON dan grafik visual Mermaid.
* **Level L4 (*Correlation & Driver Discovery*):** Menghitung korelasi Pearson, ukuran sampel ($n$), kekuatan hubungan, dan deteksi pembalikan sub-grup.
* **Level L5 (*Inferential Hypothesis Testing*):** Menjalankan pengujian hipotesis dua sampel (*Welch's t*, derajat kebebasan, $p_{\text{adj}}$ terkoreksi FDR, $\Delta\text{Median}$, dan *Cohen's d*).

---

## 3.7 Protokol Eksperimen, Desain Studi Ablasi (*Ablation Study*), dan Metrik Evaluasi Kinerja

Untuk memvalidasi kebaruan metodologis secara kuantitatif, dilakukan **Studi Ablasi** dengan 5 konfigurasi uji:

**Tabel 3.1 Desain Konfigurasi Eksperimen Studi Ablasi**

| Kode | Nama Konfigurasi | Kontribusi 1 (*Statistical Sketch*) | Kontribusi 2 (*Closed-Loop Verifier*) | Kontribusi 3 (*Vectorized & Self-Healing*) | Tujuan Pengujian |
| :---: | :--- | :---: | :---: | :---: | :--- |
| **C1** | **Full Proposed Framework (Ours)** | **Aktif** | **Aktif** | **Aktif** | Evaluasi performa puncak sistem terintegrasi |
| **C2** | *Ablated w/o Statistical Sketch* | Nonaktif | Aktif | Aktif | Mengukur dampak kebutaan sebaran data |
| **C3** | *Ablated w/o Numerical Verifier* | Aktif | Nonaktif | Aktif | Mengukur tingkat halusinasi numerik mentah |
| **C4** | *Ablated w/o SQL Self-Healing* | Aktif | Aktif | Nonaktif | Mengukur kerapuhan eksekusi tanpa pemulihan mandiri |
| **C5** | *Baseline (All Ablated)* | Nonaktif | Nonaktif | Nonaktif | Representasi agen *Text-to-SQL* konvensional |

**Metrik Evaluasi Utama:**
1. **Privacy Reduction Ratio ($\text{PRR}$, %):** Efisiensi pemangkasan muatan data ke peladen luar ($\text{Target} > 99.9\%$).
2. **Execution Success Rate ($\text{ESR}$, %):** Persentase kueri yang berhasil dieksekusi tanpa kegagalan fatal.
3. **Numerical Faithfulness Score ($\text{NFS}$, %):** Persentase klaim angka narasi yang terverifikasi matematis terhadap database.
4. **End-to-End Latency ($\text{ms}$):** Waktu respons total per giliran tugas analitik.
5. **Deterministic Provenance Hash:** Bukti integritas eksekusi deterministik lokal.

---

## 3.8 Jadwal Pelaksanaan Penelitian

**Tabel 3.2 Matriks Rencana Jadwal Penelitian Tesis**

| No | Tahapan Pelaksanaan Penelitian | Bulan 1 | Bulan 2 | Bulan 3 | Bulan 4 |
| :-: | :--- | :---: | :---: | :---: | :---: |
| 1 | Kajian Literatur & Perumusan Naskah Proposal Tesis (Bab 1–3) | $\blacksquare$ | | | |
| 2 | Seminar Proposal (Sempro) dan Revisi Masukan Dosen | $\blacksquare$ | $\blacksquare$ | | |
| 3 | Finalisasi Implementasi Sistem (*WASM Engine & Verifier*) | | $\blacksquare$ | | |
| 4 | Eksekusi Eksperimen Benchmark L1–L5 dan Pengumpulan Data Ablasi | | $\blacksquare$ | $\blacksquare$ | |
| 5 | Analisis Pembahasan Hasil Eksperimen & Penulisan Naskah Bab 4–5 | | | $\blacksquare$ | $\blacksquare$ |
| 6 | Penyusunan Manuskrip Jurnal Q1 dan Ujian Sidang Akhir Tesis | | | | $\blacksquare$ |

---

# DAFTAR PUSTAKA

1. Dwork, C., McSherry, F., Nissim, K., & Smith, A. (2006). Calibrating noise to sensitivity in private data analysis. *Theory of Cryptography Conference*, 265–284.
2. Gao, D., Wang, H., Li, Y., Xi, N., Peng, Z., et al. (2024). Text-to-SQL empowered by large language models: A benchmark evaluation. *Proceedings of the VLDB Endowment*, 17(11), 3845–3858.
3. Hong, S., Zhuge, M., Chen, J., Zheng, X., Cheng, Y., et al. (2024). Data interpreter: An LLM agent for data science. *arXiv preprint arXiv:2402.18679*.
4. Ji, Z., Lee, N., Frieske, R., Yu, T., Su, D., et al. (2023). Survey of hallucination in natural language generation. *ACM Computing Surveys*, 55(12), 1–38.
5. Kohn, A., Leis, V., & Neumann, T. (2022). Towards dynamic WebAssembly compilation for database query execution. *Proceedings of the 2022 International Conference on Management of Data*, 2453–2459.
6. Li, J., Hui, B., Qu, G., Yang, J., Li, B., et al. (2023). Can LLM already serve as a database interface? A big bench for large-scale database grounded text-to-SQLs. *Advances in Neural Information Processing Systems (NeurIPS)*, 36, 42341–42363.
7. Madaan, A., Tandon, N., Gupta, P., Hallinan, S., Gao, L., et al. (2023). Self-refine: Iterative refinement with self-feedback. *Advances in Neural Information Processing Systems (NeurIPS)*, 36, 46534–46554.
8. Pourreza, M., & Rafiei, D. (2023). DIN-SQL: Decomposed in-context learning of text-to-SQL with self-correction. *Advances in Neural Information Processing Systems (NeurIPS)*, 36, 39542–39557.
9. Qiao, B., Li, L., Zhang, X., He, S., Kang, Y., et al. (2024). TaskWeaver: A code-first agent framework for data analytics. *arXiv preprint arXiv:2311.17541*.
10. Raasveldt, M., & Mühleisen, H. (2019). DuckDB: an embeddable analytical database. *Proceedings of the 2019 International Conference on Management of Data*, 1981–1984.
11. Wang, B., Shen, Y., Swersky, K., Zhou, D., & Schuurmans, D. (2024). Chain-of-table: Evolving tables in the prompt for table-based reasoning. *International Conference on Learning Representations (ICLR)*.
12. Yao, S., Zhao, J., Yu, D., Du, N., Shafran, I., Narasimhan, K., & Cao, Y. (2023). ReAct: Synergizing reasoning and acting in language models. *International Conference on Learning Representations (ICLR)*.
13. Yu, T., Zhang, R., Yang, K., Yasunaga, M., Wang, D., et al. (2018). Spider: A large-scale human-labeled dataset for complex and cross-domain semantic parsing and text-to-SQL task. *EMNLP*, 3911–3921.
14. Zhang, Y., Yang, Z., Long, Y., Lin, X., & Zhang, Y. (2024). Data-copilot: Bridging off-the-shelf software tools with LLMs for autonomous data science. *arXiv preprint arXiv:2306.07209*.
