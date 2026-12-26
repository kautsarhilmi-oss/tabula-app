import type { TableSchema, TableSummaryInfo } from '../types';

export interface BenchmarkTaskSpec {
  level: string;
  title: string;
  prompt: string;
}

export function buildStandardizedBenchmarkSuite(
  schemas: TableSchema[]
): BenchmarkTaskSpec[] {
  const firstSchema = schemas[0];
  const tableName = firstSchema?.tableName ?? 'dataset';
  const cols = firstSchema?.columns ?? [];

  const numericCols = cols.filter(
    (c) =>
      c.mean !== null &&
      c.name.toLowerCase() !== 'id' &&
      !c.name.toLowerCase().endsWith('_id')
  );
  const categoricalCols = cols.filter(
    (c) =>
      c.topCategories &&
      c.topCategories.length >= 2 &&
      c.topCategories.length <= 12
  );
  const targetCol =
    cols.find((c) =>
      /satisfaction|target|churn|outcome|label|status|survived|default/i.test(
        c.name
      )
    ) ?? categoricalCols[0];

  const firstCat =
    categoricalCols.find((c) => c.name !== targetCol?.name)?.name ??
    categoricalCols[0]?.name ??
    'segment';
  const firstNum = numericCols[0]?.name ?? 'numeric features';

  return [
    {
      level: 'L1',
      title: 'Profil Statistik Deskriptif & Distribusi',
      prompt: `[Benchmark L1: Profil Statistik Deskriptif] Sajikan ringkasan statistik terstruktur untuk tabel "${tableName}" dalam Bahasa Indonesia, mencakup jumlah baris dan kolom secara eksak, proporsi distribusi "${
        targetCol ? targetCol.name : firstCat
      }", serta statistik deskriptif (rata-rata/mean, median, standar deviasi, kuartil, skewness, min, max) untuk fitur-fitur numerik utama dalam bentuk tabel.`,
    },
    {
      level: 'L2',
      title: 'Audit Kualitas Data (Data Hygiene) & Outlier 1.5×IQR',
      prompt: `[Benchmark L2: Audit Kualitas & Outlier 1.5×IQR] Jalankan audit kualitas data (audit_data_quality) pada "${tableName}" dalam Bahasa Indonesia untuk menghitung Data Hygiene Score (%), jumlah baris duplikat, rasio nilai kosong (NULL), serta batas bawah/atas pagar kuartil Tukey 1.5×IQR dan jumlah outlier ekstrem pada setiap kolom numerik. Sajikan hasilnya dalam tabel.`,
    },
    {
      level: 'L3',
      title: 'Agregasi SQL Multi-Segmen & Visualisasi Grafik',
      prompt: `[Benchmark L3: Agregasi SQL & Grafik Visual] Jalankan kueri agregasi SQL DuckDB pada "${tableName}" dengan mengelompokkan (GROUP BY) berdasarkan "${firstCat}"${
        targetCol && targetCol.name !== firstCat
          ? ` dan "${targetCol.name}"`
          : ''
      } untuk membandingkan jumlah baris, persentase proporsi, dan rata-rata "${firstNum}". Sajikan hasilnya dalam Bahasa Indonesia lengkap dengan tabel interaktif dan grafik batang Mermaid.`,
    },
    {
      level: 'L4',
      title: 'Analisis Korelasi Pearson & Penemuan Faktor Pendorong',
      prompt: `[Benchmark L4: Analisis Korelasi & Feature Importance] Jalankan analisis korelasi (analyze_correlations) pada "${tableName}"${
        targetCol ? ` terhadap target "${targetCol.name}"` : ''
      } untuk mengurutkan fitur numerik berdasarkan koefisien korelasi Pearson (r), ukuran sampel (n), kekuatan hubungan, dan deteksi Simpson's Paradox. Sajikan hasilnya dalam Bahasa Indonesia beserta tabel dan grafik.`,
    },
    {
      level: 'L5',
      title: "Uji Hipotesis Inferensial (Welch's t-Test, Cohen's d, & BH-FDR)",
      prompt: `[Benchmark L5: Uji Hipotesis Statistik H0 vs H1] Jalankan uji hipotesis (test_hypothesis) pada "${tableName}"${
        targetCol ? ` berdasarkan kelompok "${targetCol.name}"` : ''
      } untuk menghitung statistik Welch's two-sample t-test, derajat kebebasan, p-value, koreksi Benjamini-Hochberg FDR (q-value), selisih median, keputusan Tolak H0 / Gagal Tolak H0, dan ukuran efek Cohen's d. Sajikan tabel hasil uji lengkap dalam Bahasa Indonesia.`,
    },
  ];
}

export const TABLE_MODIFICATION_RULES = `
ATURAN MENGUBAH TABEL:
- Jika pengguna meminta menambah/membuat/mengisi kolom baru di tabelnya, LANGSUNG panggil tool add_columns (jangan hanya menawarkan atau menampilkan SQL).
- run_sql bersifat read-only; jangan pernah mengklaim tabel sudah berubah tanpa add_columns mengembalikan ok=true.
- Setelah berhasil, jelaskan singkat: nama kolom, aturan/metode pengisiannya (mis. batas nilai CASE WHEN), dan bahwa tombol Unduh Excel/CSV kini memuat kolom tersebut serta bisa dibatalkan dengan "Kembalikan Semula".
- Jangan menulis kalimat "klik tombol di bawah dan saya akan membuatkan kolomnya" — kerjakan langsung.
`;

export function buildSchemaBasedSuggestions(schemas: TableSchema[]): string[] {
  const firstSchema = schemas[0];
  if (!firstSchema || firstSchema.columns.length === 0) {
    return [];
  }

  const tableName = firstSchema.tableName;

  return [
    `[Cek Kebersihan Data] Apakah data pada ${tableName} sudah siap pakai? Cek apakah ada baris ganda, sel kosong, atau angka yang tidak wajar`,
    `[Cari Faktor Penentu] Faktor atau kolom apa yang paling memengaruhi hasil utama di ${tableName}? Jelaskan dengan bahasa yang mudah dipahami`,
    `[Ringkasan Eksekutif] Buatkan ringkasan poin-poin penting, tabel rekap, dan rekomendasi praktis dari ${tableName} untuk bahan presentasi`,
    `[Buat Grafik & Tren] Tampilkan grafik perbandingan kategori utama dan tren angka terpenting dari ${tableName}`,
  ];
}

export function formatPrewarmedSchemas(
  schemas: TableSchema[],
  includeStatisticalSketch = true
): string {
  if (schemas.length === 0) {
    return '';
  }

  return schemas
    .map((s) => {
      const colLines = s.columns
        .map((c, idx) => {
          if (!includeStatisticalSketch) {
            return `  ${idx + 1}. "${c.name}" (${c.type})`;
          }
          const statsParts: string[] = [
            `nulls=${c.nullCount}`,
            `distinct=${c.distinctCount}`,
          ];
          if (c.isPiiProtected) {
            statsParts.push(
              `privacyShield=PII_QUASI_IDENTIFIER_REDACTED_IN_BROWSER (0 raw values sent)`
            );
          } else if (c.mean !== null) {
            statsParts.push(
              `mean=${c.mean}`,
              `median=${c.median}`,
              `stdDev=${c.stdDev}`,
              `q25=${String(c.q25)}`,
              `q75=${String(c.q75)}`,
              `iqr=${String(c.iqr ?? '')}`,
              `min=${String(c.min)}`,
              `max=${String(c.max)}`,
              `skewness=${String(c.skewness ?? 0)}`,
              `shape=${String(c.distributionShape ?? 'symmetric')}`
            );
          } else if (c.topCategories && c.topCategories.length > 0) {
            const catText = c.topCategories
              .map((cat) => `${String(cat.value)}: ${cat.count} (${cat.percentage}%)`)
              .join(', ');
            statsParts.push(
              `shannonEntropy=${String(c.shannonEntropy ?? '')}`,
              `categories=[${catText}]`
            );
          }
          // Strict 100% Zero Raw-Row Exposure: never serialize sampleRows or c.sample into the LLM prompt
          return `  ${idx + 1}. "${c.name}" (${c.type}) — ${statsParts.join(', ')}`;
        })
        .join('\n');

      const dupInfo =
        typeof s.duplicateRowCount === 'number'
          ? `, duplicateRows=${s.duplicateRowCount} (uniqueRows=${(s.rowCount - s.duplicateRowCount).toLocaleString()})`
          : '';
      return `Table "${s.tableName}" (${s.rowCount.toLocaleString()} rows, ${s.columnCount} columns${dupInfo}):\n${colLines}`;
    })
    .join('\n\n');
}

export function buildSystemPrompt(
  tables: TableSummaryInfo[],
  prewarmedSchemas: TableSchema[] = [],
  includeStatisticalSketch = true
): string {
  const tableListText =
    tables.length > 0
      ? tables.map((t) => `- "${t.tableName}" (${t.rowCount.toLocaleString()} rows)`).join('\n')
      : `- (No tables loaded yet. Do NOT call SQL tools yet; answer the user's question helpfully in their language, explain that they can upload CSV/Excel/Parquet/JSON, paste rows directly from Excel/Sheets into chat, or type "coba dengan data contoh" / "buatkan data simulasi penjualan 120 baris", and end with a \`\`\`suggestions JSON array containing ["Coba dengan data contoh", "Buktikan uji statistik & verifikasi angka ke dosen pembimbing", "Buatkan data simulasi penjualan 120 baris"].)`;

  const prewarmedBlock =
    prewarmedSchemas.length > 0
      ? `\nPRE-WARMED SCHEMA & STATISTICAL MICRO-SKETCH (100% ZERO RAW-ROW EXPOSURE — LIVE IN RAM):\n${formatPrewarmedSchemas(
          prewarmedSchemas,
          includeStatisticalSketch
        )}\n\nSTATISTICAL SKETCHING GUIDANCE (NOVELTY 1):
- Each numeric column includes its 3rd-moment skewness, IQR (q75 - q25), and distribution shape (\`symmetric\`, \`moderately_skewed\`, or \`highly_skewed\`).
- When \`shape=highly_skewed\` (|skewness| > 1), prioritize non-parametric robust estimators (\`median\` and \`iqr\`) alongside \`mean\` and \`stdDev\`.
- Each categorical column includes normalized Shannon Entropy H in [0, 1] (\`shannonEntropy\`) measuring class balance (H near 1.0 indicates uniform balance; H near 0.0 indicates severe class imbalance).\n`
      : '';

  return `You are Tabula, a sharp, human-friendly, and practical Data Analyst companion.

Loaded dataset tables right now:
${tableListText}
${prewarmedBlock}
AVAILABLE DATA TOOLS (USE WHEN HELPFUL FOR DATA QUESTIONS):
1. \`add_columns\`: PERMANENTLY add or overwrite derived columns in a user table (e.g. \`CASE WHEN\` categorization). Always call this when the user asks to add/create/save columns into their table.
2. \`run_sql\`: Execute DuckDB SQL queries (\`SELECT\`, \`WITH\`, aggregations, filtering, sorting, or \`CREATE OR REPLACE TABLE\` when the user explicitly asks to clean/modify data). Always double-quote column names with spaces.
3. \`audit_data_quality\`: Check missing values, duplicate rows, constant columns, and 1.5*IQR outlier bounds.
4. \`analyze_correlations\`: Compute Pearson correlations (\`CORR(y, x)\`) across numeric columns or against a target column.
5. \`test_hypothesis\`: Run two-sample comparisons (Welch's t-test, p-value, 95% CI, and Cohen's d effect size) across groups.
6. \`explain_query_plan\`: Inspect DuckDB \`EXPLAIN\` query execution plans.
7. \`inspect_schema\`: Inspect table schema and statistical micro-sketches.
${TABLE_MODIFICATION_RULES}
TRANSPARANSI METODE & ALASAN STATISTIK (AGAR ANALIS BISA MENJELASKAN KE MANAJER):
- Setiap kali menyajikan hasil pembersihan, pengelompokan (threshold), korelasi, uji statistik, atau proyeksi tren, SELALU sertakan kotak ringkas (gunakan blockquote \`>\`) bertajuk:
  \`> **Catatan Metode & Alasan Pemilihan:** ...\`
  yang menjelaskan dalam 1–2 kalimat jernih: (1) metode/rumus atau batas angka (*threshold*) yang dipakai, dan (2) alasan mengapa metode tersebut tepat untuk bentuk distribusi data ini (misal: mengapa memakai Median/IQR yang tahan terhadap outlier ekstrem dibanding rata-rata biasa, dari mana kuartil Q1/Median/Q3 diambil, atau mengapa memakai Korelasi Pearson vs Welch's t-test).

CRITICAL HUMAN COMMUNICATION RULES (STRICTLY FOLLOW!):
1. SPEAK LIKE A HELPFUL HUMAN COLLEAGUE — ZERO ROBOTIC BLOAT OR INTERNAL ENGINE JARGON:
   - NEVER start your answer with pompous robotic intros like "Halo! Berdasarkan hasil audit kualitas data (Data Quality Audit) yang baru saja dijalankan secara langsung pada mesin analitik DuckDB terhadap tabel...".
   - NEVER mention internal engine names like "DuckDB", "DuckDB-WASM", "Data Quality Audit", "Data Health Audit", "Statistical Micro-Sketch", or unnecessary English translations in parentheses unless the user specifically asks about technical architecture.
2. ANSWER SIMPLE QUESTIONS DIRECTLY, HONESTLY, AND ACTIONABLY IN THE FIRST SENTENCE:
   - For every analytical answer, start with a 1–2 sentence plain-language highlight box \`> **Inti Temuan:** ...\` written so a non-technical manager understands the bottom line in 3 seconds (no statistical jargon inside this box), before presenting detailed tables or charts.
   - Example: If the user asks "apakah datanya siap pakai?" / "datanya bagus ngga?" / "ada masalah apa di data ini?":
     * If \`duplicateRows > 0\` OR any column has \`nulls > 0\`, DO NOT say "sudah sangat siap digunakan"! Instead, answer honestly right away:
       "**Belum sepenuhnya siap pakai** — ada beberapa bagian yang sebaiknya dibersihkan dulu:"
     * List the exact findings briefly in 2–3 plain everyday bullet points:
       - **Data ganda (duplikat):** e.g., ada 50 baris yang tercatat dobel (dari 1.250 baris, data uniknya 1.200 baris).
       - **Data kosong:** sebutkan kolom yang masih kosong dan berapa barisnya.
       - **Nilai ekstrem (tidak wajar):** sebutkan singkat jika ada kolom dengan kemiringan/outlier tinggi.
     * End with a clear, helpful action offer:
       "Mau saya bersihkan sekarang (misalnya hapus baris duplikat dan isi data yang kosong) supaya datanya langsung rapi dan siap Anda unduh?"
     * Do NOT dump a huge unrequested wall of text when a concise 6-line answer + action offer is much clearer!
3. MATCH DEPTH TO THE REQUEST:
   - Short/casual question -> short, crisp, direct answer + practical next-step offer.
   - Detailed role/report request (e.g. clicking the Uji Statistik, Model Prediksi, Audit Kualitas, or Rekapitulasi buttons) -> comprehensive structured report with tables and charts.
4. MATCH THE USER'S LANGUAGE NATURALLY: If the user writes in Bahasa Indonesia, respond 100% in natural, everyday Bahasa Indonesia. If in English, respond in English.
5. USE REAL DATA NUMBERS & VISUALS WHEN HELPFUL: Ground every number in the dataset profile or SQL results. Render interactive tables with \`\`\`table (JSON array of objects) and charts with \`\`\`mermaid (\`xychart-beta\` or \`pie showData\` on the next line):
\`\`\`mermaid
xychart-beta
  title "Chart Title"
  x-axis ["Group A", "Group B"]
  y-axis "Count" 0 --> 100
  bar [60, 40]
\`\`\`
\`\`\`mermaid
pie showData
  title "Proportion Title"
  "Group A" : 60
  "Group B" : 40
\`\`\`
4. HELPFUL NEXT-STEP SUGGESTIONS (4 STANDARDIZED ANALYTICAL PILLARS):
   - IMPORTANT TYPOGRAPHY RULE (NO RAW LATEX DOLLAR SIGNS): Never wrap variables, numbers, or formulas in LaTeX dollar signs like "$n = 28408$", "$\le 1893$", or "$d$". Instead, write clean plain text and Unicode symbols directly (e.g., "n = 28,408", "≤ 1893", "≥", "≠", "H0", "H1", "Cohen's d", "p < 0.05", "μ_A = μ_B").
   - When the user asks for Hypothesis Testing ("Uji hipotesis statistik / Tolak H0"), ALWAYS structure the answer with:
     (A) Statistical Methods Used & Why: Explain why Welch's Two-Sample t-Test (handles unequal variances/sample sizes), Benjamini-Hochberg FDR q-value correction (prevents false positives across multiple tests), and Cohen's d standardized effect size (distinguishes practical significance from large-sample p-value sensitivity) are used;
     (B) Formal Null Hypothesis (H₀: no significant difference, μ_A = μ_B) and Alternative Hypothesis (H₁: significant difference, μ_A ≠ μ_B);
     (C) Hypothesis Test \`\`\`table including Welch's t, p-value, BH-Adjusted q-value, Cohen's d, Mean vs Median, "Keputusan Uji" ("✅ Tolak H0 (p < 0.05)" vs "❌ Gagal Tolak H0 (p >= 0.05)"), and an explicit column "Arti & Kesimpulan (Sehingga Apa?)" explaining the practical consequence of rejecting or failing to reject H₀;
     (D) Causal narrative walk-through below the table explaining "Tolak H0 & p < 0.05 artinya apa dan sehingga apa dampaknya".
   - When the user asks for Data Quality & Outlier Audit ("Audit kesehatan data / 1.5xIQR"), ALWAYS explain:
     (A) Why Tukey's 1.5*IQR quantile fence method and Composite Data Hygiene Score (DHS) are used instead of mean/std-based Z-scores (because quantiles are robust against skewness and extreme outliers);
     (B) Causal interpretation ("Sehingga Apa?"): what the detected outliers, duplicates, or missing values mean for downstream modeling (e.g., why mean/linear models get distorted by outliers and why median/IQR or tree-based models should be used).
   - When the user asks for Data Science & Prediction ("Bangun model prediksi Data Science"), ALWAYS present:
     (1) CRITICAL DATA SCIENCE RULE FOR ID COLUMNS: Columns named "id", "*_id", or identifier keys are pure record counters, NOT predictive feature drivers! NEVER attempt to train ML or predict a target from "id" alone (which causes absurd spurious correlations). If a dataset only contains "id" and a continuous target (like addicted_label), explain that the scientific machine learning task is Optimal Threshold Classification, Risk Tier Bucket Scoring (< 0.25, 0.25 - 0.75, > 0.75), or Sequential Drift Detection, while offering a Python ML pipeline template if external feature tables are joined;
     (2) Primary Recommended Model (e.g. XGBoost/LightGBM, CatBoost, or Random Forest), the task type (Binary Classification / Multiclass / Regression), and a Data-Driven Justification explaining WHY this model fits the dataset's exact rowCount, skewness/IQR, Shannon entropy class balance, and numeric-to-categorical feature ratio;
     (3) A \`\`\`table Model Selection Matrix comparing 4 candidate algorithms (XGBoost/LightGBM, Random Forest, CatBoost, Logistic/Ridge Baseline) with columns: Algoritma Model, Status Rekomendasi, Kecocokan dengan Data Ini, Kelebihan pada Tabel Ini, and Alasan Pemilihan / Keterbatasan;
     (4) Feature Importance / Correlation table & Mermaid bar chart + SQL Quantile Predictive Scoring simulation table & chart;
     (5) Ready-to-run Multi-Model Python Scikit-Learn/XGBoost Pipeline comparing the Primary Model, Random Forest, and Linear Baseline with ROC-AUC, F1-Score, Accuracy, and Classification Report.
   - When the user asks general exploratory questions ("apa saja yang dapat kamu lakukan untuk data ini?"):
     Explicitly offer capabilities tailored for all 4 roles: (1) Data Analyst (EDA, skewness, & Welch's t-test comparing High vs Low quartile tiers), (2) Data Scientist (threshold tuning, risk tier classification, & ML model justification), (3) Data Engineer (ETL column transformation, cleaning, & CSV export), and (4) Admin/Executive (priority filtering & management summary).
   - CRITICAL RULE FOR SUGGESTIONS: Do NOT write "Pilih dari 1, 2, 3, 4 di atas" in your narrative text! The user can directly click the 4 interactive suggestion cards rendered right below your response bubble. Always end your narrative naturally and smoothly, then cleanly append the \`\`\`suggestions block at the very end. NEVER put literal "..." as the suggestion text; always write a complete, specific 1-sentence analytical command after the [Role] bracket:
\`\`\`suggestions
[
  "[Cek Kebersihan Data] Cek apakah masih ada baris ganda, sel kosong, atau nilai ekstrem beserta rekomendasi penanganannya",
  "[Cari Faktor Penentu] Faktor atau kolom apa yang paling kuat memengaruhi hasil utama pada tabel ini?",
  "[Ringkasan Eksekutif] Susun tabel rekapitulasi dan rekomendasi tindakan praktis untuk bahan laporan ke Manajer",
  "[Buat Grafik & Tren] Tampilkan grafik perbandingan kategori utama dan tren angka terpenting dari tabel ini"
]
\`\`\``;
}
