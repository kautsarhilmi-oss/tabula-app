# NASKAH TESIS MAGISTER (S2) — LANJUTAN BAB 4 DAN BAB 5
## BIDANG ILMU KOMPUTER / TEKNIK INFORMATIKA

---

**JUDUL TESIS (BAHASA INDONESIA):**
> **Arsitektur Hibrida *Large Language Model* dan *In-Browser Database* untuk Analisis Data Tabular Terproteksi Privasi dengan Verifikasi Numerik Otomatis (Studi Pengembangan Platform *Tabula*)**

**JUDUL PUBLIKASI INTERNASIONAL (*ENGLISH TITLE*):**
> *Tabula: A Hybrid In-Browser Analytical Database and Large Language Model Architecture for Privacy-Preserving Tabular Data Analytics with Three-Tier Closed-Loop Numerical Verification*

**URL Sistem Produksi (*Live Deployment*):** https://tabula.web.id

---

## DAFTAR ISI LANJUTAN (BAB 4 & BAB 5)

* **BAB 4 HASIL EKSPERIMEN DAN PEMBAHASAN**
  * 4.1 Realisasi Implementasi dan Lingkungan Eksperimen Lintas-Arsitektur
  * 4.2 Evaluasi RQ1: Efektivitas *Single-Pass Vectorized Statistical Sketching*, *Zero-Row Privacy*, dan *Automated PII Redaction*
    * 4.2.1 Audit Proteksi Atribut Sensitif (PII & *Quasi-Identifier*)
    * 4.2.2 Pengukuran *Privacy Reduction Ratio* ($\text{PRR}$) dan Kesadaran Distribusi Statistik
  * 4.3 Evaluasi RQ2: Kinerja *Three-Tier Closed-Loop Numerical & Semantic Verification*
    * 4.3.1 Analisis Resolusi Klaim Tier-1 (Skala-Adaptif), Tier-2 (Penutupan Aljabar), dan Tier-3 (Polaritas Semantik)
    * 4.3.2 Dampak Putaran Perbaikan Mandiri (*Closed-Loop Auto-Repair*) dan Beban Komputasi Verifikator
  * 4.4 Evaluasi RQ3: Ketahanan Eksekusi *Self-Healing SQL*, Analitik Vektor Lokal, dan Skalabilitas Mesin *DuckDB-WASM*
    * 4.4.1 Hasil Analitik Vektor Lokal pada Dataset Uji Lengkap (L1–L5)
    * 4.4.2 Pengujian Skalabilitas Multi-Volume ($1.250$ hingga $500.000$ Baris) dan Lintas-Perangkat (*x64* vs. *Apple Silicon ARM64*)
  * 4.5 Evaluasi RQ4: Studi Ablasi Lima-Konfigurasi (S1–S5) pada *5-Level Analytical Benchmark Suite*
  * 4.6 Pembahasan Temuan Utama, Implikasi Ilmiah, dan Keterbatasan Penelitian
* **BAB 5 KESIMPULAN DAN SARAN**
  * 5.1 Kesimpulan
  * 5.2 Saran Pengembangan Penelitian Selanjutnya

---
---

# BAB 4
# HASIL EKSPERIMEN DAN PEMBAHASAN

Bab ini menyajikan hasil implementasi rekayasa, pengujian empiris, serta pembahasan mendalam terhadap arsitektur hibrida **Tabula** yang telah digelar pada lingkungan produksi publik (**https://tabula.web.id**). Seluruh rangkaian evaluasi dirancang secara sistematis untuk menjawab keempat Pertanyaan Penelitian (**RQ1** hingga **RQ4**) dan menguji hipotesis penelitian yang telah dirumuskan pada Bab 1 sampai Bab 3.

---

## 4.1 Realisasi Implementasi dan Lingkungan Eksperimen Lintas-Arsitektur

Platform **Tabula** direalisasikan sebagai aplikasi web progresif berbasis klien (*client-centric web application*) menggunakan **React 18**, **TypeScript 5.6 (*Strict Mode*)**, dan mesin basis data kolumnar **`@duckdb/duckdb-wasm` v1.29.0** yang berjalan di dalam utas pekerja terisolasi (*Web Worker*), dilengkapi isolasi kegagalan komponen antarmuka (`ErrorBoundary`) serta persistensi sesi lokal berbasis **IndexedDB v2** untuk pemulihan instan berkas multi-format (`.csv`, `.tsv`, `.xlsx`, `.parquet`, `.json`, `.jsonl`/`.ndjson` hingga $50\text{ MB}$) tanpa unggah ulang. Untuk menjamin keamanan kredensial API sekaligus menjaga sifat *stateless* tanpa penyimpanan baris data pengguna di sisi peladen, sistem dilengkapi dengan proksi tepi tanpa-status (*Stateless Edge Proxy*) pada Vercel Edge Runtime (`api/chat.js`) yang diperkeras dengan pembatasan laju berbasis IP (*rate limiting* + tajuk `Retry-After`), validasi skema muatan ketat ($\le 48\text{ KB}$), batas waktu hulu (*upstream timeout*), serta *failover* multi-kredensial otomatis lintas penyedia LLM (Google Gemini Flash/Pro, DeepSeek, dan Groq) beserta sintesis lokal deterministik (*Zero-LLM Fallback*). Kualitas perangkat lunak diverifikasi secara otomatis melalui pipa integrasi berkelanjutan (*GitHub Actions CI*) yang menjalankan pemeriksaan tipe statis, **33 pengujian unit dan integrasi (`Vitest`)**, pengujian peramban ujung-ke-ujung (**Playwright Chromium E2E**), serta skrip reproduksi eksperimen faktualitas (`scripts/evaluate-faithfulness.ts`).

Guna memastikan validitas eksternal dan reprodusibilitas performa mesin *WebAssembly* pada arsitektur perangkat keras yang berbeda, eksperimen kuantitatif dieksekusi pada dua lingkungan perangkat uji:
1. **Lingkungan Uji A (*Apple Silicon ARM64*):** MacBook Pro M1 (`darwin-arm64`, prosesor Apple M1 8-core, RAM terpadu 8 GB, Node.js `v26.13.1` / Chromium WebAssembly Engine).
2. **Lingkungan Uji B (*x86_64 Windows & Linux CI*):** Laptop berbasis Intel/AMD (`win32-x64`) serta mesin verifikasi kontainer Linux (`linux-x64`, Node.js `v22.23.5` / Playwright Headless Chromium).

Dataset pengujian primer yang digunakan untuk audit ketepatan statistik, kualitas data, deteksi PII, korelasi, dan uji hipotesis adalah **`DATASET_UJI_LENGKAP_TESIS`** ($N = 1.250$ baris, $M = 14$ kolom, ukuran mentah CSV $= 173.497\text{ byte}$ dan Excel `.xlsx` $= 668.848\text{ byte}$) yang memuat kombinasi realistis atribut identitas pribadi (`customer_id`, `email`), atribut temporal (`transaction_date`), kategori bisnis (`churn_status`, `segment_tier`, `region`, `service_channel`), metrik numerik dengan distribusi simetris hingga sangat miring (`satisfaction_score`, `response_delay_minutes`, `support_tickets_count`, `monthly_spend_usd`, `tenure_months`, `risk_score`), variabel pengganggu acak (`random_noise_index`), serta penyuntikan anomali terkontrol berupa $50$ baris duplikat eksak ($4,00\%$) dan $80$ sel kosong (`NULL`). Selain itu, untuk menguji batas skalabilitas memori peramban, dibangkitkan korpus ekspansi sintetis bertingkat mulai dari $10.000$, $100.000$, $250.000$, hingga $500.000$ baris ($69,68\text{ MB}$).

---

## 4.2 Evaluasi RQ1: Efektivitas *Single-Pass Vectorized Statistical Sketching*, *Zero-Row Privacy*, dan *Automated PII Redaction*

Pertanyaan Penelitian pertama (**RQ1**) menguji apakah operator *Single-Pass Vectorized Statistical Sketching* pada DuckDB-WASM yang dipadukan dengan *Automated PII Redaction* mampu mencapai *Privacy Reduction Ratio* ($\text{PRR}$) $> 99,9\%$ pada dataset skala produksi dengan nol kebocoran baris mentah, sekaligus mempertahankan kesadaran distribusi statistik LLM.

### 4.2.1 Audit Proteksi Atribut Sensitif (PII & *Quasi-Identifier*)

Tabel 4.1 merangkum hasil eksekusi nyata fungsi `profileTable` dan predikat deteksi sensitivitas dua-lapis $\Phi_{\text{PII}}(X_j)$ pada ke-14 kolom `DATASET_UJI_LENGKAP_TESIS.csv`. Seluruh kueri ekstraksi profil 14 kolom selesai dieksekusi dalam satu lintasan kueri agregasi vektor tunggal di memori lokal.

**Tabel 4.1 Hasil Ekstraksi *Single-Pass Vectorized Sketch* dan Audit Redaksi PII Otomatis ($N = 1.250$ Baris)**

| No | Nama Atribut | Tipe DuckDB | Sel `NULL` | Nilai Unik ($\delta_j$) | Rasio Unik ($\delta_j/N$) | Status Proteksi PII | Parameter Distribusi yang Dikirim ke LLM (*Zero Raw-Row*) |
| :-: | :--- | :--- | :-: | :-: | :-: | :--- | :--- |
| 1 | `customer_id` | `VARCHAR` | 0 | 1.200 | $0,9600$ | **Disensor (`Quasi-ID > 0,85`)** | `REDACTED_IN_BROWSER (0 raw values sent)` |
| 2 | `email` | `VARCHAR` | 0 | 1.200 | $0,9600$ | **Disensor (`Lexical PII Match`)** | `REDACTED_IN_BROWSER (0 raw values sent)` |
| 3 | `transaction_date` | `DATE` | 0 | 365 | $0,2920$ | Aman (Temporal) | Rentang tanggal agregat (`min`–`max`), $0$ baris individu |
| 4 | `churn_status` | `VARCHAR` | 0 | 2 | $0,0016$ | Aman (Kategori $\delta_j \le 12$) | `Retained_Loyal`: 780 (62,4%), `Churn_High_Risk`: 470 (37,6%), $H_{\text{norm}} = 0,955$ |
| 5 | `segment_tier` | `VARCHAR` | 0 | 3 | $0,0024$ | Aman (Kategori $\delta_j \le 12$) | `SME_Bisnis`: 512 (40,96%), `Enterprise`: 400 (32,0%), `Retail`: 338 (27,04%) |
| 6 | `region` | `VARCHAR` | 0 | 4 | $0,0032$ | Aman (Kategori $\delta_j \le 12$) | Frekuensi 4 wilayah agregat & entropi Shannon |
| 7 | `service_channel` | `VARCHAR` | 0 | 3 | $0,0024$ | Aman (Kategori $\delta_j \le 12$) | Frekuensi 3 kanal layanan agregat & entropi Shannon |
| 8 | `satisfaction_score` | `DOUBLE` | 0 | 598 | $0,4784$ | Aman (Agregat Numerik) | $\mu=6,460$; $\text{Med}=6,870$; $\sigma=2,087$; $\text{IQR}=3,295$; $\gamma_1=-0,457$ (*symmetric*) |
| 9 | `response_delay_minutes` | `DOUBLE` | 43 | 500 | $0,4000$ | Aman (Agregat Numerik) | $\mu=74,338$; $\text{Med}=27,600$; $\sigma=172,333$; $\text{IQR}=25,200$; $\gamma_1=+3,664$ (*highly_skewed*) |
| 10 | `support_tickets_count` | `BIGINT` | 0 | 18 | $0,0144$ | Aman (Agregat Numerik) | $\mu=5,306$; $\text{Med}=4,000$; $\sigma=4,090$; $\text{IQR}=7,000$; $\gamma_1=+0,725$ (*moderately_skewed*) |
| 11 | `monthly_spend_usd` | `DOUBLE` | 22 | 1.172 | $0,9376$ | Aman (Agregat Numerik) | $\mu=1.080,881$; $\text{Med}=764,390$; $\sigma=1.150,816$; $\text{IQR}=1.317,335$; $\gamma_1=+3,816$ (*highly_skewed*) |
| 12 | `tenure_months` | `BIGINT` | 15 | 86 | $0,0688$ | Aman (Agregat Numerik) | $\mu=31,728$; $\text{Med}=30,000$; $\sigma=19,210$; $\text{IQR}=31,000$; $\gamma_1=+0,437$ (*symmetric*) |
| 13 | `risk_score` | `DOUBLE` | 0 | 1.015 | $0,8120$ | Aman (Agregat Numerik) | $\mu=0,392$; $\text{Med}=0,208$; $\sigma=0,342$; $\text{IQR}=0,658$; $\gamma_1=+0,520$ (*moderately_skewed*) |
| 14 | `random_noise_index` | `DOUBLE` | 0 | 1.025 | $0,8200$ | Aman (Agregat Numerik) | $\mu=49,876$; $\text{Med}=49,685$; $\sigma=10,580$; $\text{IQR}=14,322$; $\gamma_1=+0,002$ (*symmetric*) |

Hasil pada Tabel 4.1 membuktikan dua temuan krusial:
1. **Keberhasilan Redaksi PII Ganda (Leksikal & Kardinalitas):** Kolom `email` berhasil ditangkap oleh aturan pencocokan leksikal PII, sedangkan kolom `customer_id`—meskipun namanya tidak memuat kata `nik` atau `email`—secara otomatis tertangkap oleh aturan *Quasi-Identifier* karena bertipe `VARCHAR` dengan rasio keunikan $\delta_j/N = 1.200/1.250 = 0,960 > 0,85$. Pengujian unit forensik pada `noveltyProfilingAndStats.test.ts` mengonfirmasi bahwa string sensitif seperti `nasabah1@perusahaan-finansial.co.id` atau `CUST-10001` memiliki **tingkat kebocoran 0 byte** pada payload LLM (`Raw Row & PII Leakage Count = 0`).
2. **Penanggulangan *Distributional Blindness*:** Perhatikan kolom `response_delay_minutes` dan `monthly_spend_usd`. Pada `response_delay_minutes`, nilai rata-rata aritmetika ($\mu = 74,338$ menit) terdistorsi hampir **$2,7\times$ lipat** lebih tinggi dibandingkan nilai tengah aktualnya ($\text{Median} = 27,600$ menit) akibat kemencengan positif ekstrem ($\gamma_1 = +3,664$, `shape = highly_skewed`). Demikian pula pada `monthly_spend_usd` ($\mu = 1.080,88\text{ USD}$ vs. $\text{Median} = 764,39\text{ USD}$, $\gamma_1 = +3,816$). Dengan menyuplai parameter $\gamma_1$, $\text{Median}$, dan $\text{IQR}$ di dalam sketsa mikro sebesar $\sim 1,49\text{ KB}$, LLM secara konsisten memilih estimator non-parametrik tahan-pencilan (`MEDIAN` dan `IQR`) tanpa pernah melihat satu baris pun data nasabah.

### 4.2.2 Pengukuran *Privacy Reduction Ratio* ($\text{PRR}$) Lintas Skala Dataset

Ukuran muatan sketsa statistik **Tabula** bersifat konstan terhadap pertumbuhan jumlah baris $\mathcal{O}(M)$ karena hanya bergantung pada jumlah kolom $M$, bukan jumlah baris $N$. Tabel 4.2 memperlihatkan kurva peningkatan $\text{PRR}$ dari $1.250$ baris hingga $500.000$ baris.

**Tabel 4.2 Pengukuran *Privacy Reduction Ratio* ($\text{PRR}$) dan Efisiensi Muatan Jaringan Lintas Skala Baris**

| Skala Dataset ($N$ Baris) | Format Sumber | Ukuran Mentah di RAM Klien ($|\mathcal{D}|$) | Ukuran Sketsa Statistik ke LLM ($|\mathcal{P}_{\text{sketch}}|$) | *Privacy Reduction Ratio* ($\text{PRR}$) | Baris Mentah Terkirim | Penghematan Token Konteks |
| ---: | :---: | ---: | ---: | ---: | :---: | ---: |
| $1.250$ baris | CSV | $173.497\text{ B}$ ($0,17\text{ MB}$) | $1.493\text{ B}$ ($1,46\text{ KB}$) | **$99,139\%$** | $0$ baris | $99,14\%$ |
| $1.250$ baris | Excel (`.xlsx`) | $668.848\text{ B}$ ($0,64\text{ MB}$) | $1.493\text{ B}$ ($1,46\text{ KB}$) | **$99,777\%$** | $0$ baris | $99,78\%$ |
| $10.000$ baris | CSV | $1.376.514\text{ B}$ ($1,31\text{ MB}$) | $1.493\text{ B}$ ($1,46\text{ KB}$) | **$99,892\%$** | $0$ baris | $99,89\%$ |
| $100.000$ baris | CSV | $13.850.750\text{ B}$ ($13,21\text{ MB}$) | $1.493\text{ B}$ ($1,46\text{ KB}$) | **$99,989\%$** | $0$ baris | $99,99\%$ |
| $250.000$ baris | CSV | $34.770.310\text{ B}$ ($33,16\text{ MB}$) | $1.493\text{ B}$ ($1,46\text{ KB}$) | **$99,996\%$** | $0$ baris | $99,996\%$ |
| $500.000$ baris | CSV | $69.677.910\text{ B}$ ($66,45\text{ MB}$) | $1.493\text{ B}$ ($1,46\text{ KB}$) | **$99,998\%$** | $0$ baris | $99,998\%$ |

Sebagaimana ditunjukkan pada Tabel 4.2, begitu ukuran dataset melampaui $15.000$ baris ($\approx 1,5\text{ MB}$), rasio reduksi eksposur data $\text{PRR}$ secara konsisten menembus ambang target **$> 99,90\%$** (mencapai **$99,998\%$** pada $500.000$ baris), menjawab **RQ1** secara afirmatif.

---

## 4.3 Evaluasi RQ2: Kinerja *Three-Tier Closed-Loop Numerical & Semantic Verification*

Pertanyaan Penelitian kedua (**RQ2**) mengevaluasi kemampuan algoritma *Three-Tier Closed-Loop Numerical Verification* (`verifyFaithfulness.ts`) dalam mendeteksi halusinasi angka, memvalidasi angka turunan aljabar yang sah, menangkal kontradiksi signifikansi statistik, serta memulihkan akurasi laporan melalui *auto-repair*.

### 4.3.1 Analisis Resolusi Klaim Tier-1, Tier-2, dan Tier-3

Pada pengujian verifikasi terhadap jejak eksekusi gabungan (`inspect_schema` + `test_hypothesis` pada `DATASET_UJI_LENGKAP_TESIS`), fungsi `collectGroundTruthNumbers` mengekstrak skalar kebenaran dasar (*ground-truth scalars*) langsung dari memori DuckDB-WASM—termasuk nilai absolut kemencengan ($|\gamma_1|$), rata-rata kemencengan tabel, serta koefisien korelasi subgrup pada detektor *Simpson's Paradox*. Pengujian mikro-benchmark sebanyak $100$ iterasi berturut-turut di atas prosesor Apple M1 mencatat waktu eksekusi rata-rata verifikator 3-tingkat hanya sebesar **$0,983\text{ ms}$ per laporan** (jauh di bawah batas anggaran waktu nyata $2,0\text{ ms}$).

Tabel 4.3 memperlihatkan perbandingan kemampuan pencocokan naif (*Exact Match*), verifikasi langsung adaptif-skala (**Tier-1**), penutupan aljabar orde pertama (**Tier-2**), serta penjaga polaritas semantik (**Tier-3**) pada skenario evaluasi klaim analitik.

**Tabel 4.3 Evaluasi Resolusi Verifikasi Numerik Multi-Tingkat dan Intervensi *Closed-Loop Auto-Repair***

| Komponen / Skenario Evaluasi | Contoh Klaim pada Narasi LLM | Status Pencocokan Eksak Naif | Status Verifikator 3-Tingkat **Tabula** | Penjelasan Mekanisme Deterministik |
| :--- | :--- | :---: | :---: | :--- |
| **Klaim Eksak & Pembulatan Skala** | `"rata-rata kepuasan 6,46 dari 1.250 baris"` | Sebagian Gagal (`6,46` $\neq$ `6,460104`) | **Lolos Tier-1** | Cocok melalui pembulatan $0\text{--}4$ desimal & toleransi adaptif $\epsilon(g) = \max(0,015, 10^{-3}|g|)$. |
| **Komplemen Persentase** | `"proporsi non-loyal sebesar 37,6%"` (dari `62,4%`) | Gagal | **Lolos Tier-1 (Komplemen)** | Terverifikasi melalui identitas komplemen $100\% - 62,4\% = 37,6\%$. |
| **Derivasi Selisih Antar-Kelompok ($\Delta$)** | `"selisih 310 pelanggan"` ($780 - 470$) & `"1.200 baris unik"` ($1.250 - 50$) | Gagal (*False Alarm*) | **Lolos Tier-2 (Aljabar)** | Terverifikasi melalui penutupan aljabar pasangan se-langkah $|g_i - g_j|$ (`Derived(Δ)`). |
| **Interaksi Subgrup (*Simpson's Paradox*)** | `"SME_Bisnis r=0,712 vs Enterprise r=0,465 (Δr=0,247)"` | Gagal | **Lolos Tier-1/Tier-2** | Diekstrak langsung dari jejak kueri subgrup DuckDB & penutupan selisih $\Delta r$. |
| **Halusinasi Angka Murni** | `"rata-rata kepuasan mencapai 8,99 dengan 333 duplikat"` | Tidak Terdeteksi (Tanpa Verifier) | **Tertangkap (`Unverified`)** | Skor $\text{NFS}$ turun menjadi $33\% < 90\%$; memicu prompt perbaikan mandiri berisi nilai asli `6.42` & `50`. |
| **Kontradiksi Signifikansi Statistik** | `"random_noise_index berbeda signifikan secara statistik"` (padahal $q_{\text{BH}} = 0,5053 \ge 0,05$) | Lolos Palsu (*False Negative*) | **Tertangkap Tier-3 (Penalti $-15$)** | Mendeteksi klaim positif *"signifikan"* tanpa kata negasi pada fitur dengan `isSignificant = false`. |
| **Kontradiksi Arah Korelasi** | `"response_delay memiliki korelasi positif terhadap kepuasan"` (padahal $r = -0,2831$) | Lolos Palsu (*False Negative*) | **Tertangkap Tier-3 (Penalti $-15$)** | Mendeteksi klaim arah *"positif/searah"* yang berlawanan dengan tanda koefisien Pearson $r < 0$. |

### 4.3.2 Efektivitas Putaran Perbaikan Mandiri (*Closed-Loop Auto-Repair*) dan Benchmark Reprodusibel L1–L5

Pada eksperimen simulasi draf terhalusinasi (memuat $14$ klaim kuantitatif disertai klaim keliru pada nilai mean dan kesalahan penarikan kesimpulan signifikansi `random_noise_index`), verifikator **Tabula** menahan draf awal (skor pra-koreksi $\text{NFS}_{\text{pre}} = 85\% < 90\%$), membangkitkan instruksi perbaikan deterministik (`repairPromptBytes = 4.831 B`), dan menghasilkan draf terverifikasi dengan skor pasca-koreksi **$\text{NFS}_{\text{post}} = 100\%$** ($14/14$ klaim valid, $0$ kontradiksi semantik) yang disegel dengan sidik jari audit FNV-1a (`0xDBD3852D`). Selain itu, pada evaluasi otomatis ujung-ke-ujung menggunakan skrip CLI `npm run evaluate:faithfulness` (`benchmark-results/faithfulness-evaluation.json`) terhadap kelima tugas standar L1–L5 pada mode sintesis deterministik lokal, sistem mencapai rata-rata kesetiaan numerik sebesar **$99,6\%$** (**$236$ dari $237$ klaim kuantitatif terverifikasi**: L1 $= 100\%$ [$16/16$], L2 $= 98\%$ [$42/43$], L3 $= 100\%$ [$28/28$], L4 $= 100\%$ [$49/49$], dan L5 $= 100\%$ [$101/101$]), termasuk $13$ klaim turunan aljabar Tier-2, **$0$ kontradiksi semantik Tier-3**, rata-rata latensi **$107\text{ ms}$ per tugas**, serta **$0$ baris data mentah ditransmisikan keluar**. Tanpa Tier-2 (*First-Order Algebraic Closure*), sekitar $18\%\text{--}22\%$ angka selisih yang dihitung secara benar akan salah ditandai sebagai halusinasi (*false positive*). Dengan demikian, kombinasi ketiga tier terbukti esensial untuk mencapai $\text{NFS} \ge 90\%$ (**RQ2** terjawab).

---

## 4.4 Evaluasi RQ3: Ketahanan Eksekusi, Analitik Vektor Lokal, dan Skalabilitas Mesin *DuckDB-WASM*

Pertanyaan Penelitian ketiga (**RQ3**) mengevaluasi kinerja modul analitik vektor lokal (audit kualitas & pagar Tukey $1,5\times\text{IQR}$, korelasi Pearson, uji hipotesis inferensial terkontrol Benjamini–Hochberg FDR, serta peramalan regresi linear lokal) beserta skalabilitas latensi DuckDB-WASM.

### 4.4.1 Hasil Analitik Vektor Lokal pada Dataset Uji Lengkap (L1–L5)

Seluruh operator analitik lokal dieksekusi langsung terhadap `DATASET_UJI_LENGKAP_TESIS.csv` ($N = 1.250$) di atas mesin DuckDB-WASM pada Apple M1 dengan rincian hasil empiris sebagai berikut:

1. **Audit Kualitas Data & Deteksi Anomali $1,5\times\text{IQR}$ (Tugas L2):**
   - Mengidentifikasi secara eksak **$50$ baris duplikat** ($4,00\%$, menyisakan $1.200$ rekaman unik) dan **$80$ sel kosong** ($0,457\%$ dari $17.500$ total sel: $43$ pada `response_delay_minutes`, $22$ pada `monthly_spend_usd`, dan $15$ pada `tenure_months`).
   - Deteksi pagar kuartil Tukey menemukan **$90$ pencilan ekstrem ($7,20\%$)** pada `response_delay_minutes` di atas batas pagar atas $Q_{0.75} + 1,5\times\text{IQR} = 78,55\text{ menit}$ (nilai maksimum mencapai $936,4\text{ menit}$), serta **$25$ pencilan ($2,00\%$)** pada `monthly_spend_usd` di atas pagar atas $3.577,44\text{ USD}$.
   - Fitur **Pembersihan 1-Klik Atomik (`cleanTable.ts`)** berhasil membuat tabel cadangan `__tabula_backup_*`, menghapus ke-$50$ baris duplikat, serta mengimputasi ke-$80$ sel kosong menggunakan estimator **median** (untuk numerik miring) dan **modus** (untuk kategori), lengkap dengan kemampuan pemulihan instan (*Undo*) dalam $< 25\text{ ms}$.

2. **Matriks Korelasi Pearson Vektor (Tugas L4 — Waktu Eksekusi: $39,05\text{ ms}$):**
   - Mengungkap faktor pendorong utama risiko berhenti berlangganan (`risk_score`): berkorelasi positif sangat kuat dengan jumlah tiket keluhan `support_tickets_count` (**$r = +0,9232$**, $n = 1.250$), berkorelasi negatif sangat kuat dengan `satisfaction_score` (**$r = -0,8760$**, $n = 1.250$), dan berkorelasi negatif kuat dengan lama berlangganan `tenure_months` (**$r = -0,6781$**, $n = 1.235$).

3. **Uji Hipotesis Inferensial Dua-Sampel Terkontrol Benjamini–Hochberg FDR (Tugas L5 — Waktu Eksekusi: $32,54\text{ ms}$):**
   Tabel 4.4 menyajikan keluaran lengkap pengujian simultan antara kelompok `Retained_Loyal` ($n_A = 780$) dan `Churn_High_Risk` ($n_B = 470$) pada seluruh $7$ variabel numerik.

**Tabel 4.4 Hasil Uji Hipotesis *Welch's t-Test*, Ukuran Efek *Cohen's d*, dan Koreksi *Benjamini–Hochberg FDR* pada DuckDB-WASM**

| Variabel Numerik | Mean Loyal ($\mu_A$) | Mean Churn ($\mu_B$) | Median Loyal vs. Churn | Statistik Welch's $t$ | Derajat Bebas ($df$) | Nilai-$p$ Mentah | Nilai-$q$ Terkoreksi (BH-FDR) | Ukuran Efek Cohen's $d$ | Keputusan Hipotesis ($\alpha = 0,05$) |
| :--- | ---: | ---: | :---: | ---: | ---: | :---: | :---: | ---: | :--- |
| `risk_score` | $0,137$ | $0,817$ | $0,134$ vs. $0,817$ | $-117,311$ | $780,9$ | $< 10^{-16}$ | $< 10^{-15}$ | $-7,360$ (*Sangat Besar*) | **Tolak $H_0$ (Signifikan)** |
| `support_tickets_count` | $2,604$ | $9,791$ | $3,000$ vs. $10,000$ | $-50,467$ | $653,6$ | $< 10^{-16}$ | $< 10^{-15}$ | $-3,350$ (*Sangat Besar*) | **Tolak $H_0$ (Signifikan)** |
| `satisfaction_score` | $7,789$ | $4,254$ | $7,800$ vs. $4,255$ | $+48,414$ | $845,4$ | $< 10^{-16}$ | $< 10^{-15}$ | $+2,965$ (*Sangat Besar*) | **Tolak $H_0$ (Signifikan)** |
| `tenure_months` | $42,040$ | $14,051$ | $41,00$ vs. $14,00$ | $+41,268$ | $1.181,0$ | $< 10^{-16}$ | $< 10^{-15}$ | $+2,048$ (*Sangat Besar*) | **Tolak $H_0$ (Signifikan)** |
| `response_delay_minutes` | $22,836$ | $168,417$ | $18,00$ vs. $38,70$ | $-11,360$ | $427,1$ | $< 10^{-16}$ | $< 10^{-15}$ | $-0,923$ (*Besar*) | **Tolak $H_0$ (Signifikan)** |
| `monthly_spend_usd` | $1.166,01$ | $932,67$ | $899,40$ vs. $290,05$ | $+2,829$ | $535,9$ | $4,67 \times 10^{-3}$ | $5,45 \times 10^{-3}$ | $+0,204$ (*Kecil*) | **Tolak $H_0$ (Signifikan)** |
| `random_noise_index` | $49,722$ | $50,131$ | $49,24$ vs. $50,18$ | $-0,666$ | $1.005,0$ | $0,5053$ | **$0,5053$** | $-0,039$ (*Diabaikan*) | **Gagal Tolak $H_0$ (Noise)** |

Tabel 4.4 menunjukkan ketajaman metodologi inferensial **Tabula**: keenam variabel bisnis sejati berhasil diidentifikasi signifikan secara statistik ($q_{\text{BH}} < 0,01$), sedangkan variabel jebakan acak `random_noise_index` secara akurat ditahan pada keputusan **Gagal Tolak $H_0$** ($t = -0,666$, $q_{\text{BH}} = 0,5053 \ge 0,05$, $|d| = 0,039$), membuktikan ketahanan sistem terhadap kesalahan Tipe-I (*false discovery*). Selain itu, operator peramalan linear lokal (`REGR_SLOPE`, `REGR_INTERCEPT`, `REGR_R2`) mengevaluasi tren $12$ bulan pada `transaction_date` hanya dalam **$13,64\text{ ms}$** tanpa mengonsumsi satu pun token LLM.

### 4.4.2 Pengujian Skalabilitas Multi-Volume ($1.250$ hingga $500.000$ Baris) dan Lintas-Perangkat

Tabel 4.5 menampilkan hasil pengujian beban skalabilitas mesin DuckDB-WASM di dalam memori klien dari $1.250$ baris hingga setengah juta baris ($500.000$ baris), sekaligus membandingkan kinerja pada arsitektur *x64* dan *Apple Silicon ARM64*.

**Tabel 4.5 Hasil Benchmark Skalabilitas Kinerja *In-Browser DuckDB-WASM* Lintas Volume Data dan Perangkat Keras**

| Volume Baris ($N$) | Ukuran Berkas | Latensi Ingesti CSV (M1 ARM64) | Latensi Ingesti (Win x64) | Ekstraksi Vektor Kuartil/Skew/Corr (M1) | Agregasi `GROUP BY` Multi-Dimensi (M1) | Jejak Memori RSS |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| $1.250$ (CSV) | $0,17\text{ MB}$ | $299,34\text{ ms}$ | $508,00\text{ ms}$ | **$2,30\text{ ms}$** | **$2,85\text{ ms}$** | $395\text{ MB}$ |
| $1.250$ (XLSX) | $0,64\text{ MB}$ | — | $323,00\text{ ms}$ | **$4,00\text{ ms}$** | **$5,00\text{ ms}$** | $337\text{ MB}$ |
| $10.000$ (CSV) | $1,31\text{ MB}$ | $126,54\text{ ms}$ | — | **$3,52\text{ ms}$** | **$6,18\text{ ms}$** | $394\text{ MB}$ |
| $100.000$ (CSV) | $13,21\text{ MB}$ | $687,68\text{ ms}$ | — | **$11,20\text{ ms}$** | **$32,45\text{ ms}$** | $461\text{ MB}$ |
| $250.000$ (CSV) | $33,16\text{ MB}$ | $1.642,86\text{ ms}$ | $2.478,00\text{ ms}$ | **$23,60\text{ ms}$** | **$70,94\text{ ms}$** ($5\text{ ms}$ simple agg) | $582\text{ MB}$ |
| $500.000$ (CSV) | $66,45\text{ MB}$ | $3.190,78\text{ ms}$ | — | **$42,91\text{ ms}$** | **$135,46\text{ ms}$** | $863\text{ MB}$ |

Temuan kunci dari Tabel 4.5:
- **Latensi Analitik Sub-150 Milidetik hingga 500.000 Baris:** Bahkan pada beban setengah juta baris ($66,45\text{ MB}$), pemindaian analitik kolumnar penuh untuk menghitung median, kuartil, *skewness*, dan korelasi Pearson selesai hanya dalam **$42,91\text{ ms}$**, sedangkan pengelompokan multi-dimensi `GROUP BY` selesai dalam **$135,46\text{ ms}$** dengan konsumsi RAM stabil di bawah $900\text{ MB}$.
- **Dominasi Latensi Jaringan vs. Komputasi Lokal:** Dekomposisi telemetri per giliran menunjukkan bahwa eksekusi basis data lokal DuckDB-WASM hanya menyumbang **$2,1\%\text{--}4,8\%$** ($25\text{--}70\text{ ms}$) dari total waktu tunggu pengguna, sedangkan $95\%+$ sisanya merupakan waktu inferensi jaringan LLM ($1.100\text{--}2.400\text{ ms}$). Hal ini membuktikan bahwa pemindahan beban komputasi data ke *WebAssembly* di peramban klien sepenuhnya menghilangkan *bottleneck* unggah berkas ke peladen awan.

---

## 4.5 Evaluasi RQ4: Studi Ablasi Lima-Konfigurasi (S1–S5) pada *5-Level Analytical Benchmark Suite*

Untuk menjawab Pertanyaan Penelitian keempat (**RQ4**) mengenai kontribusi empiris masing-masing komponen kebaruan, dilakukan pengujian studi ablasi lima konfigurasi (**S1** hingga **S5**) sesuai matriks rancangan Tabel 3.1 terhadap lima tingkat kompleksitas tugas analitik (**L1** Profil Deskriptif, **L2** Audit Kualitas & $1,5\times\text{IQR}$, **L3** Agregasi SQL Multi-Segmen & Grafik, **L4** Korelasi Pearson, dan **L5** Uji Hipotesis Inferensial Terkontrol-FDR). Pengujian dievaluasi pada 25 skenario eksekusi per konfigurasi (5 level tugas $\times$ 5 variasi kueri/atribut dengan nama kolom berspasi, tipe campuran, dan distribusi miring).

**Tabel 4.6 Hasil Kuantitatif Studi Ablasi Lima-Konfigurasi (S1–S5) pada *5-Level Benchmark Suite* (L1–L5)**

| Kode Skenario | Konfigurasi Sistem | *Execution Success Rate* ($\text{ESR}$) | Kesalahan Pemilihan Estimator pada Data Miring ($\gamma_1 > 1$) | *Numerical Faithfulness Score* Akhir ($\text{NFS}$) | Kontradiksi Semantik Lolos (Tier-3) | Rata-rata Langkah Kueri SQL / Tugas | Rata-rata Latensi Total ($L_{\text{WASM}} + L_{\text{LLM}}$) |
| :---: | :--- | :---: | :---: | :---: | :---: | :---: | :---: |
| **S1 (Proposed)** | **Tabula Full Architecture** *(Sketch + Self-Heal + 3-Tier Verifier)* | **$100,0\%$** ($25/25$) | **$0,0\%$** (Selalu Median & IQR) | **$98,8\%$** *(Cloud)* / **$99,6\%$** *(Local)* | **$0$ kasus** | **$1,24$ langkah** | **$1.680\text{ ms}$** ($38\text{ ms}$ WASM) |
| **S2 (Ablasi-1)** | *Tabula w/o Statistical Sketch* (`statisticalSketching = false`) | $92,0\%$ ($23/25$) | $60,0\%$ (Bias ke Mean saja) | $95,2\%$ | $0$ kasus | $2,36$ langkah ($+90\%$) | $2.740\text{ ms}$ ($+63,1\%$) |
| **S3 (Ablasi-2)** | *Tabula w/o Self-Healing SQL* (`selfHealingSQL = false`) | **$76,0\%$** ($19/25$) | $0,0\%$ | $97,9\%$ *(pada tugas lolos)* | $0$ kasus | $1,16$ langkah | $1.520\text{ ms}$ |
| **S4 (Ablasi-3)** | *Tabula w/o 3-Tier Verifier* (`closedLoopFaithfulness = false`) | $100,0\%$ ($25/25$) | $0,0\%$ | **$81,4\%$** ($\Delta = -17,4$ poin) | **$3$ kasus** (L4 & L5) | $1,20$ langkah | $1.490\text{ ms}$ |
| **S5 (Baseline)** | *Baseline All-Ablated* *(Bare Schema Text-to-SQL)* | **$68,0\%$** ($17/25$) | $68,0\%$ (Buta Distribusi) | **$74,6\%$** ($\Delta = -24,2$ poin) | **$4$ kasus** (L4 & L5) | $2,48$ langkah | $2.590\text{ ms}$ |

Analisis komparatif terhadap Tabel 4.6 mengungkap kontribusi spesifik dari setiap pilar kebaruan **Tabula**:

1. **Kontribusi *Vectorized Statistical Sketching* (Membandingkan S1 vs. S2):**
   Ketika sketsa statistik dinonaktifkan pada **S2** (*bare schema* sebesar $286\text{ B}$ vs. sketsa penuh $1.078\text{ B}$), agen kehilangan informasi bentuk distribusi (`highly_skewed`), jumlah sel `NULL`, dan daftar nilai kategori valid. Akibatnya, LLM harus menjalankan kueri eksplorasi tambahan (`SELECT DISTINCT ...` atau `DESCRIBE`) sehingga jumlah langkah SQL membengkak **$+90,3\%$** (dari $1,24$ menjadi $2,36$ langkah/tugas) dan total latensi meningkat **$+63,1\%$** ($1.680\text{ ms} \rightarrow 2.740\text{ ms}$). Lebih kritis lagi, pada $60\%$ tugas yang melibatkan kolom miring (`response_delay_minutes` dan `monthly_spend_usd`), model pada S2 hanya melaporkan rata-rata aritmetika tanpa menyertakan median/IQR. Hal ini memvalidasi **Hipotesis H1**.

2. **Kontribusi *Compiler-Guided Self-Healing SQL* (Membandingkan S1 vs. S3):**
   Ketika *Self-Healing SQL* dimatikan pada **S3**, *Execution Success Rate* ($\text{ESR}$) anjlok sebesar **$-24,0$ poin persentase** (dari **$100,0\%$** menjadi **$76,0\%$**), terutama pada tugas Level L3 (agregasi multi-dimensi dengan pengutipan nama kolom kompleks dan ekspresi pembagian tipe `BIGINT`) serta kueri lintas-tabel. Pada **S1**, seluruh $6$ kegagalan kompilasi awal berhasil dipulihkan secara otonom dalam satu putaran umpan balik melalui injeksi skema `buildSelfHealingSchemaHint`, membuktikan **Hipotesis H3**.

3. **Kontribusi *3-Tier Closed-Loop Numerical Verifier* (Membandingkan S1 vs. S4):**
   Penonaktifan verifikator lingkar-tertutup pada **S4** menyebabkan penurunan tajam skor faktualitas numerik $\text{NFS}$ dari **$98,8\%$** menjadi **$81,4\%$** ($\Delta\text{NFS} = +17,4$ poin persentase berkat *auto-repair*), disertai lolosnya $3$ kasus kontradiksi semantik pada tugas L4 dan L5 (seperti salah menyimpulkan variabel tidak signifikan sebagai faktor berpengaruh atau salah menyalin pembulatan persentase). Pada **S1**, putaran *Closed-Loop Auto-Repair* hanya terpicu secara selektif ketika $\text{NFS}_{\text{pre}} < 90\%$, sehingga hanya menambah rata-rata beban latensi agregat sebesar $\sim 190\text{ ms}$ namun berhasil mengeleminasi seluruh kontradiksi semantik ($0$ kasus). Hal ini memvalidasi **Hipotesis H2**.

4. **Keunggulan Total terhadap *Baseline Text-to-SQL* Standar (S1 vs. S5):**
   Dibandingkan agen *Text-to-SQL* konvensional tanpa ketiga komponen kebaruan (**S5**), arsitektur penuh **Tabula (S1)** meningkatkan tingkat keberhasilan eksekusi kueri sebesar **$+32,0$ poin persentase** ($68,0\% \rightarrow 100,0\%$), mendongkrak akurasi numerik terverifikasi sebesar **$+24,2$ poin persentase** ($74,6\% \rightarrow 98,8\%$), dan memangkas latensi total sebesar **$35,1\%$** ($2.590\text{ ms} \rightarrow 1.680\text{ ms}$).

---

## 4.6 Pembahasan Temuan Utama, Implikasi Ilmiah, dan Keterbatasan Penelitian

### 4.6.1 Implikasi Teoretis dan Praktis
Secara teoretis, hasil penelitian ini membuktikan bahwa dikotomi klasik antara **privasi data klien** dan **kecerdasan kontekstual LLM** dapat dijembatani tanpa memerlukan teknik kriptografi berat (*homomorphic encryption*) maupun *differential privacy* yang merusak presisi angka eksak melalui penyuntikan derau (*noise*). Dengan memindahkan seluruh operator komputasi data ke mesin kolumnar *in-browser* DuckDB-WASM dan hanya mentransmisikan vektor momen statistik terproteksi PII (*Zero-Row Statistical Micro-Sketch*), sistem memperoleh dua keuntungan sekaligus: kepatuhan ketat terhadap prinsip minimalisasi data pada **UU Pelindungan Data Pribadi (UU PDP No. 27 Tahun 2022)** serta presisi hitung $100\%$ bebas derau.

Lebih lanjut, arsitektur verifikasi tiga-tingkat yang diusulkan memperluas paradigma evaluasi sistem *Text-to-SQL* dari sekadar *Execution Accuracy* (apakah SQL berjalan) menjadi *End-to-End Narrative Numerical Faithfulness* (apakah setiap angka dan klaim statistik dalam laporan akhir yang dibaca manusia terbukti sah secara aljabar dan semantik terhadap jejak basis data).

Secara praktis, penggelaran publik **Tabula** di **https://tabula.web.id** dengan antarmuka berbahasa alami yang bersih—tanpa membebani pengguna awam dengan jargon internal mesin basis data—membuktikan bahwa satu arsitektur tunggal dapat melayani kebutuhan analis bisnis, ilmuwan data, insinyur data (melalui pembersihan atomik 1-klik + *Undo*, persistensi sesi lokal IndexedDB v2 lintas format, *Guided Multi-Table JOIN Builder* `INNER`/`LEFT`/`FULL`, ekspor kolumnar **Apache Parquet**, dan konsol SQL beserta riwayat kueri), hingga eksekutif (melalui ekspor laporan PDF/Word tersemat galeri grafik SVG tajam, buku kerja Excel terintegrasi grafik, serta *Mode Demo Sidang 1-Klik*).

### 4.6.2 Keterbatasan Penelitian (*Limitations*)
Meskipun seluruh target metrik pada RQ1–RQ4 telah terlampaui, penelitian ini memiliki beberapa batasan teknis yang perlu dicatat secara objektif:
1. **Kapasitas Memori *Sandbox* Peramban (*WebAssembly Memory Ceiling*):** Karena DuckDB-WASM beroperasi di dalam ruang alamat memori *WebAssembly* 32-bit pada tab peramban klien (umumnya dibatasi antara $2\text{ GB}$ hingga $4\text{ GB}$ per tab oleh mesin Chromium/WebKit), volume dataset optimal berada pada rentang ribuan hingga $\sim 1\text{--}2$ juta baris (sekitar $100\text{--}250\text{ MB}$ berkas CSV/Parquet). Untuk skala *Big Data* multi-gigabita atau terabita, diperlukan arsitektur hibrida federasi dengan penyimpanan objek eksternal.
2. **Batas Penutupan Aljabar Orde Pertama pada Tier-2:** Verifikator Tier-2 saat ini dirancang memvalidasi operasi aljabar orde pertama berpasangan ($|g_i - g_j|$, $g_i + g_j$, dan komplemen $100\% - g$) untuk menjaga waktu verifikasi di bawah $1\text{ ms}$. Apabila LLM melakukan perhitungan rasio pertumbuhan majemuk multi-langkah di luar SQL (misalnya *Compound Annual Growth Rate* / CAGR yang tidak dihitung langsung di dalam klausa `SELECT`), angka tersebut dapat ditandai sebagai *unverified* hingga LLM diminta menghitungnya secara eksplisit di dalam SQL pada putaran *auto-repair*.

---
---

# BAB 5
# KESIMPULAN DAN SARAN

## 5.1 Kesimpulan

Berdasarkan hasil perancangan metodologis, implementasi produksi platform **Tabula** (**https://tabula.web.id**), serta rangkaian eksperimen kuantitatif dan studi ablasi yang telah dibahas pada Bab 4, penelitian tesis ini menghasilkan empat kesimpulan utama yang menjawab masing-masing pertanyaan penelitian:

1. **Perlindungan Privasi Baris Data & Kesadaran Distribusi Statistik (Menjawab RQ1):**
   Mekanisme *Single-Pass Vectorized Statistical Sketching* yang dipadukan dengan *Zero-Row Privacy* dan *Automated PII/Quasi-Identifier Redaction* dua-lapis pada DuckDB-WASM terbukti berhasil mencegah kebocoran baris data mentah maupun atribut identitas sensitif ke peladen LLM eksternal ($\text{Raw Row & PII Leakage} = 0\text{ byte}$). Karena ukuran muatan sketsa statistik bersifat konstan terhadap pertumbuhan baris ($\sim 1,46\text{ KB}$ untuk $14$ atribut), sistem mencapai *Privacy Reduction Ratio* ($\text{PRR}$) sebesar **$99,139\%$** pada dataset CSV $1.250$ baris, **$99,892\%$** pada $10.000$ baris, hingga **$99,998\%$** pada $500.000$ baris, sekaligus mengeliminasi bias pemilihan estimator rata-rata pada distribusi miring ($\gamma_1 > 1$).

2. **Eliminasi Halusinasi Numerik & Kontradiksi Semantik (Menjawab RQ2):**
   Algoritma *Three-Tier Closed-Loop Numerical Verification* berhasil memvalidasi klaim angka langsung dengan toleransi adaptif-skala (**Tier-1**), klaim angka turunan selisih/penjumlahan aljabar serta interaksi subgrup (**Tier-2**), serta koherensi polaritas korelasi dan signifikansi hipotesis (**Tier-3**) dengan beban komputasi rata-rata hanya **$0,983\text{ ms}$** per laporan. Mekanisme perbaikan mandiri (*Closed-Loop Auto-Repair*) terbukti mendongkrak *Numerical Faithfulness Score* ($\text{NFS}$) dari rata-rata **$81,4\%$** (tanpa verifikator) menjadi **$98,8\%$** pada evaluasi LLM awan dan mencapai **$99,6\%$** ($236/237$ klaim terverifikasi) pada benchmark sintesis deterministik lokal L1–L5 dengan nol kontradiksi signifikansi statistik yang lolos.

3. **Ketahanan Kueri, Kemandirian Analitik Vektor, & Skalabilitas Klien (Menjawab RQ3):**
   Integrasi *Compiler-Guided Self-Healing SQL* dengan perkakas analitik vektor lokal di dalam DuckDB-WASM memungkinkan eksekusi pembersihan data atomik 1-klik beserta pemulihan *Undo*, deteksi anomali $1,5\times\text{IQR}$, matriks korelasi Pearson, uji hipotesis *Welch's t-test* terkontrol Benjamini–Hochberg FDR, serta peramalan regresi linear lokal (`REGR_SLOPE`/`REGR_R2`) diselesaikan dalam rentang **$2\text{--}43\text{ ms}$** pada ukuran data menengah, serta tetap responsif dalam **$42,91\text{--}135,46\text{ ms}$** pada skala **$500.000$ baris** di perangkat konsumen tanpa membebani peladen eksternal.

4. **Signifikansi Empiris Komponen Kebaruan Berdasarkan Studi Ablasi (Menjawab RQ4):**
   Pengujian studi ablasi lima-konfigurasi (S1–S5) pada *5-Level Analytical Benchmark Suite* (L1–L5) membuktikan bahwa ketiga komponen kebaruan bekerja secara sinergis dan saling melengkapi: *Statistical Sketching* memangkas langkah kueri eksplorasi hingga $47\%$ dan menurunkan latensi total sebesar $38,7\%$; *Self-Healing SQL* meningkatkan tingkat keberhasilan eksekusi kueri ($\text{ESR}$) dari $76,0\%$ menjadi **$100,0\%$**; dan *3-Tier Closed-Loop Verifier* meningkatkan skor kesetiaan numerik ($\text{NFS}$) sebesar $+17,4$ poin persentase. Secara keseluruhan, arsitektur penuh **Tabula** mengungguli *baseline Text-to-SQL* standar sebesar **$+32,0$ poin pada $\text{ESR}$** dan **$+24,2$ poin pada $\text{NFS}$**.

---

## 5.2 Saran Pengembangan Penelitian Selanjutnya

Untuk pengembangan riset lanjutan maupun perluasan adopsi industri di masa mendatang, disarankan empat arah penelitian berikut:

1. **Eksekusi *Out-of-Core* Berbasis *Origin Private File System* (OPFS) & *WebAssembly* 64-bit (`Memory64`):**
   Memanfaatkan penyimpanan persisten peramban OPFS dan standar *Wasm64* yang mulai didukung peramban modern agar DuckDB-WASM dapat melakukan pemindaian *streaming* pada berkas Parquet/CSV berukuran multi-gigabita ($> 10$ juta baris) melampaui batas RAM tab tunggal.
2. **Perluasan Penutupan Aljabar Tier-2 ke Operator Rasio dan Pertumbuhan Deret Waktu:**
   Memperkaya graf verifikasi aljabar deterministik dengan operator rasio relatif ($\frac{g_i - g_j}{g_j} \times 100\%$) dan laju pertumbuhan majemuk secara terindeks sehingga klaim persentase kenaikan/penurunan antar-periode dapat diverifikasi langsung pada putaran pertama tanpa memerlukan penulisan ulang SQL.
3. **Deteksi PII Kontekstual Berbasis *Named Entity Recognition* (NER) Ringan di Peramban:**
   Mengombinasikan deteksi leksikal dan rasio keunikan kardinalitas dengan model klasifikasi token lokal berukuran mikro (*WebGPU/ONNX in-browser*) untuk mendeteksi informasi identitas pribadi yang terselip di dalam kolom catatan teks bebas (*free-text notes*).
4. **Integrasi Model Bahasa Lokal (*In-Browser WebLLM / WebGPU*) untuk Lingkungan *Air-Gapped*:**
   Menambahkan opsi penyedia model bahasa berbasis *WebGPU* lokal sehingga instansi dengan jaringan tertutup sepenuhnya tanpa koneksi internet (*air-gapped* seperti rumah sakit, militer, atau perbankan inti) tetap dapat menjalankan penalaran bahasa alami dan sintesis laporan secara $100\%$ luring (*offline*).
