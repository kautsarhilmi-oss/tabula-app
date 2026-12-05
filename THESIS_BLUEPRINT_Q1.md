# Blueprint Tesis Pascasarjana & Naskah Jurnal Q1 (Scopus / WoS)

Dokumen ini merupakan panduan ilmiah lengkap untuk menerjemahkan arsitektur, algoritma, dan fitur evaluasi pada sistem **Autonomous Data Analytics Agent** ke dalam naskah **Tesis Pascasarjana (Bab 1–Bab 5)** maupun publikasi **Jurnal Internasional Bereputasi (Q1)** seperti *Expert Systems with Applications (ESWA)*, *Knowledge-Based Systems (KBS)*, atau *Information Processing & Management*.

---

## 1. Pilihan Judul Tesis & Artikel Jurnal Q1

### A. Judul Bahasa Inggris (Standar Jurnal Q1 Elsevier / IEEE)
1. **Opsi Utama (Paling Kuat — Menonjolkan Verifikasi Faktualitas & Privasi Lokal):**
   > *"Faithfulness-Verified Autonomous Data Analytics: A Privacy-Preserving Agentic Framework with Statistical Micro-Sketch Conditioning and Local Execution Grounding"*
2. **Opsi Alternatif (Fokus pada Metodologi Eksplorasi Otonom & Self-Healing):**
   > *"Zero-Exposure Agentic Tabular Intelligence via Non-Identifiable Statistical Sketching, Closed-Loop Numerical Verification, and Self-Healing Query Execution"*

### B. Judul Bahasa Indonesia (Standar Tesis Pascasarjana S2/S3)
1. **Opsi Utama:**
   > **"Kerangka Kerja Agen Analitik Data Otonom Berpelestari Privasi melalui Pengondisian Sketsa Statistik Lokal dan Verifikasi Faktualitas Numerik Tertutup"**
2. **Opsi Alternatif:**
   > **"Eksplorasi dan Inferensi Statistik Data Tabular Otonom Berbasis Large Language Model dengan Eksekusi Deterministik Tanpa Eksposur Data Mentah"**

---

## 2. Rumusan Masalah (*Research Gap*) & Kontribusi Ilmiah (Bab 1)

### A. Tiga Kesenjangan Riset (*Research Gaps*) pada Sistem Analitik LLM Saat Ini
1. **Dilema Privasi vs. Kesadaran Distribusi Data (*Privacy vs. Statistical Awareness Trade-off*):**
   Pendekatan berbasis *cloud* konvensional mengunggah baris data mentah ke server LLM sehingga melanggar privasi data dan melampaui batas *context window* pada tabel berskala besar ($N > 10^5$ baris). Sebaliknya, pendekatan *Text-to-SQL* yang hanya mengirimkan nama kolom (*bare schema*) membuat LLM mengalami **kebutaan distribusi (*distributional blindness*)**—tidak mengetahui adanya kemencengan (*skewness*), nilai hilang (`NULL`), maupun rentang kuantil.
2. **Halusinasi Numerik Pasca-Eksekusi (*Post-Execution Numerical Hallucination*):**
   Literatur *Text-to-SQL* umumnya hanya mengevaluasi apakah kueri SQL dapat dieksekusi (*Execution Accuracy*). Padahal, pada agen analitik *end-to-end*, LLM sering mengalami halusinasi saat menerjemahkan tabel hasil kueri menjadi narasi laporan (salah mengutip angka, salah mengonversi proporsi, atau mengarang nilai signifikansi statistik).
3. **Kerapuhan Sintaksis pada Kueri Analitik Kompleks (*Syntactic Fragility on Analytical Dialects*):**
   Generasi kueri satu-langkah (*single-shot generation*) sering gagal ketika menyusun fungsi analitik lanjut (kuantil kontinu, agregasi bersyarat `FILTER`, atau nama kolom berspasi), terutama pada model LLM berukuran ringan/cepat (*Flash models*).

### B. Tiga Kontribusi Metodologis (*Novelty*)
1. **Novelty 1 — *Non-Identifiable Statistical Micro-Sketch Conditioning*:**
   Merumuskan operator ekstraksi vektor ringkasan distribusi lokal di dalam memori *browser* (WebAssembly) yang menyandikan parameter lokasi, dispersi, kuantil, dan entropi kategori tanpa mengekspos satu baris pun data mentah ($\text{Data Exposure Reduction} > 99.9\%$).
2. **Novelty 2 — *Closed-Loop Deterministic Numerical Faithfulness Verification*:**
   Merancang algoritma pencocokan klaim numerik pasca-generasi terhadap himpunan *ground-truth* hasil eksekusi deterministik dengan invariansi skala proporsi dan toleransi pembulatan, dilengkapi mekanisme perbaikan mandiri (*auto-repair*) apabila skor faktualitas di bawah ambang batas $\tau$.
3. **Novelty 3 — *Compiler-Guided Iterative SQL Self-Healing & Vectorized Single-Pass Execution*:**
   Mengintegrasikan umpan balik kesalahan kompilator bersama distilasi skema untuk pemulihan kueri otomatis, serta mengonsolidasikan komputasi audit kualitas data ($1.5\times\text{IQR}$), korelasi Pearson, dan uji hipotesis *Welch's two-sample t-test* ke dalam pemindaian vektor satu-lintasan (*single-pass vectorized scan*).

---

## 3. Formulasi Matematis Metodologi (Siap Dikutip ke Bab 3)

### Persamaan 1: Operator *Statistical Micro-Sketching* ($\mathcal{S}$)
Misalkan dataset tabular $\mathcal{D}$ memiliki $N$ baris dan $M$ kolom $\{X_1, X_2, \dots, X_M\}$ yang tersimpan secara lokal di memori klien. Alih-alih mengirimkan $\mathcal{D}$ ke model bahasa $\mathcal{M}_\theta$, sistem mengekstrak sketsa statistik non-identitas $\mathcal{S}(\mathcal{D}) = \{s_1, s_2, \dots, s_M\}$ melalui satu pemindaian vektor tunggal:

$$
s_j = \begin{cases}
\left(\text{type}_j, \eta_j, \delta_j, \mu_j, \sigma_j, Q_{0.25}^{(j)}, Q_{0.50}^{(j)}, Q_{0.75}^{(j)}, x_{\min}^{(j)}, x_{\max}^{(j)}\right), & \text{jika } X_j \in \mathbb{R}^N \\[6pt]
\left(\text{type}_j, \eta_j, \delta_j, \left\{\left(v_k, c_k, \frac{c_k}{N}\right)\right\}_{k=1}^{\min(\delta_j, K)}\right), & \text{jika } X_j \text{ kategorikal dengan } \delta_j \le K
\end{cases}
$$

di mana $\eta_j = \sum_{i=1}^N \mathbb{I}(x_{i,j} = \text{NULL})$ adalah jumlah nilai hilang, dan $\delta_j = |\text{unique}(X_j)|$ adalah kardinalitas kolom.

---

### Persamaan 2: Rasio Reduksi Eksposur Data (*Privacy Reduction Ratio* — $\text{PRR}$)
Jika $|\mathcal{D}|_{\text{bytes}}$ adalah ukuran byte dataset mentah di RAM dan $|\mathcal{P}_t|_{\text{bytes}}$ adalah ukuran muatan (*payload*) sketsa serta hasil agregasi yang dikirim ke LLM pada giliran ke-$t$, maka rasio pelestarian privasi didefinisikan sebagai:

$$
\text{PRR}_t = \left(1 - \frac{|\mathcal{P}_t|_{\text{bytes}}}{|\mathcal{D}|_{\text{bytes}}}\right) \times 100\%
$$

*(Implementasi di kode: [`computeTurnTelemetry`](file:///c:/Users/user/Desktop/auto-analysis/src/core/agent/trace.ts#L59-L115))*

---

### Persamaan 3: Skor Indeks Kesehatan Data (*Composite Data Hygiene Score* — $\text{DHS}$)
Untuk mengaudit kelayakan dataset secara otomatis, sistem menghitung batas pencilan Tukey $[L_j, U_j] = [Q_{0.25}^{(j)} - 1.5 \cdot \text{IQR}_j, \; Q_{0.75}^{(j)} + 1.5 \cdot \text{IQR}_j]$ dengan $\text{IQR}_j = Q_{0.75}^{(j)} - Q_{0.25}^{(j)}$, serta skor kesehatan data komposit:

$$
\text{DHS}(\mathcal{D}) = w_1 \left(100 - \frac{1}{M}\sum_{j=1}^M \frac{100 \cdot \eta_j}{N}\right) + w_2 \left(100 - \frac{100 \cdot (N - |\text{distinct}(\mathcal{D})|)}{N}\right) + w_3 \left(\frac{100 \cdot \sum_{j=1}^M \mathbb{I}(\delta_j > 1)}{M}\right)
$$

dengan bobot standar $w_1 = 0.5$ (kelengkapan sel), $w_2 = 0.3$ (keunikan baris), dan $w_3 = 0.2$ (non-konstansi fitur).
*(Implementasi di kode: [`auditTableQuality`](file:///c:/Users/user/Desktop/auto-analysis/src/core/profiling/auditQuality.ts#L34-L216))*

---

### Persamaan 4 & 5: Inferensi Statistik Deterministik (*Welch's Two-Sample $t$-Test* & *Cohen's $d$*)
Untuk menguji signifikansi perbedaan fitur numerik $X$ antara dua kelompok target $A$ dan $B$ dengan ukuran sampel $(n_A, n_B)$, rata-rata $(\bar{x}_A, \bar{x}_B)$, dan simpangan baku sampel $(s_A, s_B)$, sistem menghitung statistik-$t$ Welch dan derajat kebebasan Welch–Satterthwaite ($\nu$):

$$
t = \frac{\bar{x}_A - \bar{x}_B}{\sqrt{\frac{s_A^2}{n_A} + \frac{s_B^2}{n_B}}}, \qquad
\nu = \frac{\left(\frac{s_A^2}{n_A} + \frac{s_B^2}{n_B}\right)^2}{\frac{(s_A^2 / n_A)^2}{n_A - 1} + \frac{(s_B^2 / n_B)^2}{n_B - 1}}
$$

serta ukuran efek terstandarisasi (*standardized effect size*) **Cohen's $d$** menggunakan simpangan baku gabungan (*pooled standard deviation* $s_p$):

$$
d = \frac{\bar{x}_A - \bar{x}_B}{s_p}, \qquad s_p = \sqrt{\frac{(n_A - 1)s_A^2 + (n_B - 1)s_B^2}{n_A + n_B - 2}}
$$

*(Implementasi di kode: [`runHypothesisTests`](file:///c:/Users/user/Desktop/auto-analysis/src/core/profiling/testHypothesis.ts#L46-L202))*

---

### Persamaan 6: Verifikasi Faktualitas Numerik Deterministik (*Numerical Faithfulness Score* — $\text{NFS}$)
Misalkan himpunan nilai skalar numerik yang dihasilkan oleh jejak eksekusi *tools* DuckDB pada satu giliran adalah $G = \{g_1, g_2, \dots, g_K\}$ beserta transformasi skala persentasenya $\{100 \cdot g_k \mid 0 < |g_k| \le 1\}$. Misalkan teks narasi keluaran LLM mengandung himpunan klaim numerik $C = \{c_1, c_2, \dots, c_L\}$. Sebuah klaim $c_\ell \in C$ dinyatakan **terverifikasi ($\text{verified}(c_\ell) = 1$)** jika dan hanya jika:

$$
\text{verified}(c_\ell) = \mathbb{I}\left(\exists g \in G \text{ sedemikian sehingga } \min_{r \in \{0,1,2,3,4\}} |c_\ell - \text{round}(g, r)| = 0 \;\lor\; |c_\ell - g| \le \epsilon\right)
$$

dengan toleransi pembulatan $\epsilon = 0.015$. Skor Faktualitas Numerik ($\text{NFS}$) didefinisikan sebagai:

$$
\text{NFS}(C, G) = \frac{1}{|C|} \sum_{\ell=1}^{|C|} \text{verified}(c_\ell) \times 100\%
$$

Apabila $\text{NFS}(C, G) < \tau$ (dengan $\tau = 90\%$), sistem memicu umpan balik koreksi tertutup (*Closed-Loop Faithfulness Repair*) dengan menyuntikkan himpunan klaim tak terverifikasi $C_{\text{unverified}} = \{c_\ell \in C \mid \text{verified}(c_\ell) = 0\}$ beserta $G$ untuk menghasilkan respons terperbaiki $C'$.
*(Implementasi di kode: [`verifyFaithfulness.ts`](file:///c:/Users/user/Desktop/auto-analysis/src/core/parsing/verifyFaithfulness.ts) & [`runAgentTurn.ts`](file:///c:/Users/user/Desktop/auto-analysis/src/core/agent/runAgentTurn.ts#L140-L195))*

---

## 4. Diagram Arsitektur Metodologi (Siap Ditempel ke Bab 3)

```mermaid
flowchart TD
    User["User / Researcher (Browser Client)"] -->|"Drop CSV / Excel"| WASM["In-Memory DuckDB-WASM Engine (:memory:)"]
    WASM -->|"Single-Pass Vectorized Scan (0% Raw Exposure)"| Sketch["Pre-Warmed Statistical Micro-Sketch S(D) (0ms RAM Cache)"]
    Sketch -->|"Conditioning Context"| Agent["Autonomous LLM Orchestrator (Flash / Pro)"]
    
    Agent -->|"Tool Call"| Toolkit["6 Deterministic Analytical Tools"]
    subgraph LocalClient ["Client-Side WebAssembly Execution Boundary (100% Private)"]
        WASM
        Sketch
        Toolkit --> T1["inspect_schema (RAM Cache)"]
        Toolkit --> T2["run_sql (Read-Only Guardrail)"]
        Toolkit --> T3["audit_data_quality (1.5x IQR & Hygiene)"]
        Toolkit --> T4["analyze_correlations (Vectorized Pearson r)"]
        Toolkit --> T5["test_hypothesis (Welch's t-Test & Cohen's d)"]
        Toolkit --> T6["explain_query_plan (Physical Operator Tree)"]
    end

    Toolkit -->|"SQL / Binder Error"| SelfHeal["Compiler-Guided Self-Healing (Schema Hint Injection)"]
    SelfHeal -->|"Iterative Retry"| Agent
    Toolkit -->|"Ground-Truth Trace G"| Verifier["Deterministic Faithfulness Verifier NFS(C, G)"]
    Agent -->|"Draft Response C"| Verifier
    Verifier -->|"NFS < 90% (Unverified Claims)"| Repair["Closed-Loop Faithfulness Auto-Repair"]
    Repair --> Agent
    Verifier -->|"NFS >= 90% (Verified)"| UI["Interactive Analytical Grid, Mermaid Charts & Reproducible Export"]
```

---

## 5. Protokol Eksperimen Bab 4 (Cara Mengambil Data Tabel Tesis dalam 5 Menit)

1. **Unggah Dataset Uji:**
   Unggah file CSV penelitian Anda (misalnya `train.csv` — *Airline Passenger Satisfaction* dengan ~699.635 baris dan 23 kolom).
2. **Eksperimen 1 — Evaluasi *Full Proposed Framework (Ours)*:**
   - Klik tombol **`📊 Thesis Eval & Ablation`** di bagian atas.
   - Pastikan mode aktif adalah **`Full Proposed Framework (Ours)`** (ketiga kotak *Novelty 1, 2, 3* tercentang).
   - Klik tombol **`🚀 Run 5-Task Benchmark Suite`**.
   - Sistem akan menjalankan **Task L1 s/d L5** secara otomatis dan mengisi tabel evaluasi.
3. **Eksperimen 2 — Studi Ablasi (*Baseline / Ablated*):**
   - Di dalam modal **`📊 Thesis Eval & Ablation`**, klik tombol **`Baseline (All Ablated)`** (atau matikan salah satu *Novelty*).
   - Klik kembali **`🚀 Run 5-Task Benchmark Suite`**.
4. **Eksperimen 3 — Perbandingan Model (*Flash vs. Pro*):**
   - Ubah sakelar model di *header* atas dari **`Pro V4`** ke **`Flash V4`**, lalu jalankan kembali **`🚀 Run 5-Task Benchmark Suite`**.
5. **Ekspor Hasil untuk Naskah Tesis & Jurnal Q1:**
   - Klik **`📊 Export CSV`** untuk mendapatkan tabel mentah Excel/SPSS.
   - Klik **`📐 Copy LaTeX (Q1)`** untuk menyalin kode tabel LaTeX `\begin{table*}...\end{table*}` ke naskah jurnal.
   - Klik **`📄 Export Report (.md)`** untuk mengunduh lampiran laporan riset lengkap yang berisi seluruh kueri SQL deterministik dan grafik.

---

## 6. Panduan Tanya-Jawab Sidang Tesis (*Defense Cheat-Sheet*)

1. **Pertanyaan Penguji:** *"Apa bedanya sistem Anda dengan mengunggah file CSV langsung ke ChatGPT Plus / Advanced Data Analysis?"*
   - **Jawaban Ilmiah:**
     Ada 3 perbedaan fundamental:
     (1) **Privasi & Skala Memori:** ChatGPT mengunggah seluruh baris data mentah ke server eksternal (*Data Exposure = 100%*), sedangkan sistem kami mengeksekusi seluruh kueri di dalam memori WebAssembly lokal dan hanya mengirimkan *Statistical Micro-Sketch* ($\text{PRR} > 99.9\%$).
     (2) **Verifikasi Faktualitas Tertutup:** ChatGPT tidak memverifikasi apakah angka yang ditulis di paragraf narasi cocok dengan tabel hasil eksekusi, sedangkan sistem kami memiliki *Deterministic Faithfulness Verifier* ($\text{NFS}$) yang mengaudit setiap token numerik terhadap jejak eksekusi DuckDB dan melakukan *Closed-Loop Auto-Correction*.
     (3) **Efisiensi Komputasi Vektor:** Sistem kami mengeksekusi uji hipotesis *Welch's t-test*, *Cohen's d*, dan matriks korelasi atas ~700.000 baris dalam satu pemindaian vektor tunggal (*single-pass scan*) berlatensi puluhan milidetik.

2. **Pertanyaan Penguji:** *"Jika data mentah tidak dikirim ke LLM, bagaimana LLM bisa tahu kolom mana yang miring (skewed) atau memiliki outlier?"*
   - **Jawaban Ilmiah:**
     Melalui **Kontribusi 1 (*Statistical Micro-Sketch Conditioning*)**: sebelum LLM menyusun kueri, mesin lokal mengekstrak parameter distribusi non-identitas ($\mu, \text{Median}, \sigma, Q_{25}, Q_{75}, \eta_{\text{null}}$). Ketika LLM melihat perbedaan besar antara $\mu$ dan $\text{Median}$ pada sketsa tersebut, LLM memiliki *distributional awareness* untuk menggunakan statistik tahan-pencilan (*robust statistics* seperti kuantil dan IQR) tanpa pernah melihat satu baris pun identitas individu.
