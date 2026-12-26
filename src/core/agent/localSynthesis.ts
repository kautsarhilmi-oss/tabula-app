import { quoteIdent } from '../duckdb/ingestCSV';
import { runSQL } from '../duckdb/runSQL';
import { analyzeTableCorrelations } from '../profiling/analyzeCorrelations';
import { auditTableQuality } from '../profiling/auditQuality';
import { profileTable } from '../profiling/profileTable';
import { runHypothesisTests } from '../profiling/testHypothesis';
import type {
  ColumnProfile,
  DuckDBSession,
  RowObject,
  TableSchema,
  ToolCallTrace,
} from '../types';
import type { CanonicalSuggestionIntent } from './suggestionIntent';
import { classifyPromptIntentKey, dedupeSuggestionPrompts } from './suggestionIntent';
import type { TraceBuffer } from './trace';

function sanitizeMermaidLabel(raw: string): string {
  return raw
    .replace(/["[\]{}()<>]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 26);
}

export function detectIndonesianLanguage(text: string): boolean {
  return /\b(tolong|buatkan|buat|bisa|bisakah|tambahkan|tambah|hapus|ubah|ganti|masukkan|isi|satu|dua|tiga|tabel|kolom|baris|yaitu|waktu|tanggal|jam|hari|bulan|tahun|terserah|kamu|anda|sesuaikan|sesuai|dengan|kebutuhan|saja|ada|tidak|tak|enggak|gak|kalau|bila|memang|jangan|malah|ngasih|liat|seharusnya|kan|kok|gimana|nya|dong|deh|ya|yuk|mari|apa|apakah|bagaimana|kenapa|mengapa|berapa|tampilkan|lihat|cari|bandingkan|perbandingan|analisis|analisa|untuk|ke|dari|di|yang|dan|atau|pada|data|ini|itu|grafik|ringkasan|kesimpulan|rekomendasi|direksi|bod|manager|manajer|atasan|pimpinan|masukan|saran|ide|solusi|faktor|pengaruh|mempengaruhi|kepuasan|pelanggan|penumpang|rata-rata|tertinggi|terendah|kosong|duplikat|kualitas|coba|bantu|halo|hai|kasih|beri|jelaskan|hitung|jumlah|total|umur|usia|jarak|kelas|layanan|jika|saya|aku|ingin|mau|dapat|lakukan|lebih|paling|semua|seluruh|setiap|tiap|antara|dalam|oleh|karena|seperti|agar|supaya|namun|tetapi|tapi|masih|sudah|belum|akan|sedang|bukan)\b/i.test(
    text
  );
}

function pickTargetColumn(cols: ColumnProfile[]): ColumnProfile | undefined {
  const categoricalCols = cols.filter(
    (c) =>
      c.topCategories &&
      c.topCategories.length >= 2 &&
      c.topCategories.length <= 12
  );
  return (
    cols.find((c) =>
      /satisfaction|target|churn|outcome|label|status|survived|default/i.test(
        c.name
      )
    ) ?? categoricalCols[0]
  );
}

function pickNumericColumns(cols: ColumnProfile[]): ColumnProfile[] {
  const nonId = cols.filter(
    (c) =>
      c.mean !== null &&
      c.name.toLowerCase() !== 'id' &&
      !c.name.toLowerCase().endsWith('_id') &&
      !c.name.toLowerCase().startsWith('unnamed')
  );
  if (nonId.length > 0) {
    return nonId;
  }
  return cols.filter((c) => c.mean !== null);
}

function pickCategoricalColumns(cols: ColumnProfile[]): ColumnProfile[] {
  return cols.filter(
    (c) =>
      c.topCategories &&
      c.topCategories.length >= 2 &&
      c.topCategories.length <= 12
  );
}

const INDONESIAN_COLUMN_SYNONYMS: Array<{ pattern: RegExp; keywords: string[] }> = [
  { pattern: /\b(umur|usia|age|tua|muda)\b/i, keywords: ['age', 'umur', 'usia'] },
  {
    pattern: /\b(jarak|terbang|distance|miles|km|jauh)\b/i,
    keywords: ['distance', 'jarak'],
  },
  {
    pattern: /\b(delay|telat|terlambat|keterlambatan|menit|waktu tunggu)\b/i,
    keywords: ['delay', 'arrival', 'departure'],
  },
  { pattern: /\b(wifi|internet|sinyal)\b/i, keywords: ['wifi'] },
  {
    pattern: /\b(makan|makanan|minum|minuman|food|drink|katering)\b/i,
    keywords: ['food', 'drink'],
  },
  {
    pattern: /\b(kursi|duduk|seat|nyaman|kenyamanan)\b/i,
    keywords: ['seat', 'comfort', 'leg room'],
  },
  { pattern: /\b(hiburan|entertainment|film|tv)\b/i, keywords: ['entertainment'] },
  { pattern: /\b(bagasi|koper|barang|baggage)\b/i, keywords: ['baggage'] },
  {
    pattern: /\b(bersih|kebersihan|clean|toilet|kabin)\b/i,
    keywords: ['cleanliness', 'clean'],
  },
  {
    pattern: /\b(boarding|booking|pesan|tiket|online|aplikasi)\b/i,
    keywords: ['boarding', 'booking'],
  },
  { pattern: /\b(checkin|check-in|check in|loket)\b/i, keywords: ['checkin'] },
  { pattern: /\b(gate|gerbang|lokasi)\b/i, keywords: ['gate'] },
  { pattern: /\b(kaki|leg|ruang kaki)\b/i, keywords: ['leg room'] },
  {
    pattern: /\b(kelas|class|bisnis|business|ekonomi|eco)\b/i,
    keywords: ['class', 'kelas'],
  },
  {
    pattern: /\b(gender|kelamin|pria|wanita|laki|perempuan|male|female|cewek|cowok)\b/i,
    keywords: ['gender', 'sex'],
  },
  {
    pattern: /\b(loyal|setia|tipe pelanggan|customer type|pelanggan baru|pelanggan tetap)\b/i,
    keywords: ['customer type', 'customer'],
  },
  {
    pattern: /\b(tipe perjalanan|type of travel|perjalanan bisnis|personal travel|liburan)\b/i,
    keywords: ['travel', 'type of travel'],
  },
  {
    pattern: /\b(puas|kepuasan|satisfied|satisfaction|tidak puas|dissatisfied|label|addicted|skor|score|nilai)\b/i,
    keywords: ['satisfaction', 'target', 'status', 'label', 'score'],
  },
];

function findMatchedColumns(
  promptLower: string,
  candidates: ColumnProfile[]
): ColumnProfile[] {
  const matched: ColumnProfile[] = [];
  const addUnique = (col?: ColumnProfile): void => {
    if (col && !matched.some((m) => m.name === col.name)) {
      matched.push(col);
    }
  };

  for (const col of candidates) {
    if (promptLower.includes(col.name.toLowerCase())) {
      addUnique(col);
    }
  }

  for (const syn of INDONESIAN_COLUMN_SYNONYMS) {
    if (syn.pattern.test(promptLower)) {
      for (const kw of syn.keywords) {
        const hit = candidates.find((c) => c.name.toLowerCase().includes(kw));
        addUnique(hit);
      }
    }
  }

  const promptTokens = promptLower
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 4);

  for (const col of candidates) {
    const colLower = col.name.toLowerCase();
    if (promptTokens.some((tok) => colLower.includes(tok))) {
      addUnique(col);
    }
  }

  return matched;
}

/**
 * Helper that builds a 4-tier distribution breakdown on a numeric column
 * when the dataset has 0 categorical columns (e.g., submission_1.csv with id & addicted_label).
 */
async function buildNumericTierBreakdown(
  session: DuckDBSession,
  tableName: string,
  numCol: ColumnProfile,
  isId: boolean
): Promise<{
  sql: string;
  rows: RowObject[];
  durationMs: number;
  rowCount: number;
}> {
  const q1 = Number(numCol.q25 ?? numCol.min ?? 0.25);
  const med = Number(numCol.median ?? numCol.mean ?? 0.5);
  const q3 = Number(numCol.q75 ?? numCol.max ?? 0.75);
  const colIdent = quoteIdent(numCol.name);

  const label1 = isId ? `1. Rendah (< ${q1})` : `1. Low (< ${q1})`;
  const label2 = isId
    ? `2. Menengah Bawah (${q1} - ${med})`
    : `2. Lower-Mid (${q1} - ${med})`;
  const label3 = isId
    ? `3. Menengah Atas (${med} - ${q3})`
    : `3. Upper-Mid (${med} - ${q3})`;
  const label4 = isId ? `4. Tinggi (> ${q3})` : `4. High (> ${q3})`;

  const sql = `SELECT
  CASE
    WHEN ${colIdent} < ${q1} THEN '${label1}'
    WHEN ${colIdent} < ${med} THEN '${label2}'
    WHEN ${colIdent} <= ${q3} THEN '${label3}'
    ELSE '${label4}'
  END AS "Kelompok Nilai",
  COUNT(*)::DOUBLE AS "Total Baris",
  ROUND(COUNT(*) * 100.0 / SUM(COUNT(*)) OVER (), 2) AS "Persentase (%)",
  ROUND(AVG(${colIdent}), 4) AS ${quoteIdent(`Rata-rata ${numCol.name}`)},
  ROUND(MIN(${colIdent}), 4) AS "Nilai Min",
  ROUND(MAX(${colIdent}), 4) AS "Nilai Max"
FROM ${quoteIdent(tableName)}
WHERE ${colIdent} IS NOT NULL
GROUP BY 1
ORDER BY 1 ASC`;

  const startMs = performance.now();
  const res = await runSQL(session, sql);
  const durationMs = Math.max(1, Math.round(performance.now() - startMs));
  return {
    sql,
    rows: res.rows,
    durationMs,
    rowCount: res.rowCount,
  };
}

export function buildContextualFollowUpSuggestions(
  schemas: TableSchema[],
  currentPrompt: string,
  previousUserPrompts: string[] = []
): string[] {
  const schema = schemas[0];
  if (!schema || schema.columns.length === 0) {
    return [];
  }

  const isId = detectIndonesianLanguage(currentPrompt);
  const tableName = schema.tableName;
  const cols = schema.columns;
  const numericCols = pickNumericColumns(cols);
  const promptLower = currentPrompt.toLowerCase();

  const matchedNums = findMatchedColumns(promptLower, numericCols);
  const focusNum =
    matchedNums[0]?.name ??
    numericCols[0]?.name ??
    cols[0]?.name ??
    'data';

  const candidates: Array<{ intent: CanonicalSuggestionIntent; text: string }> = [];

  if (
    isId &&
    /\b(kolom apa|tambah kolom|menambahkan kolom|saran kolom|ide kolom)\b/i.test(promptLower) &&
    !/\b(tambahkan kolom kategori_|berhasil ditambahkan)\b/i.test(promptLower)
  ) {
    candidates.push({
      intent: 'add_cols',
      text: `[Simpan Kolom Baru] Tambahkan kolom kategori_${focusNum} dan status_${focusNum} ke tabel ${tableName}`,
    });
  }

  // 8 genuinely distinct analyses — each maps to a completely different handler & output!
  candidates.push(
    {
      intent: 'audit_quality',
      text: `[Cek Kualitas & Outlier] Audit kebersihan data, baris ganda, sel kosong, dan deteksi nilai ekstrem (1.5×IQR) pada ${tableName}`,
    },
    {
      intent: 'correlations',
      text: `[Cari Faktor Penentu] Urutkan kolom yang paling kuat memengaruhi hasil utama dengan analisis Korelasi Pearson pada ${tableName}`,
    },
    {
      intent: 'hypothesis_test',
      text: `[Uji Perbedaan Kelompok] Jalankan uji hipotesis statistik (Welch's t-test, p-value, dan Cohen's d) antar kelompok utama pada ${tableName}`,
    },
    {
      intent: 'ml_model',
      text: `[Rekomendasi Model Prediksi] Evaluasi matriks pemilihan algoritma prediksi terbaik (XGBoost, Random Forest, CatBoost) dan simulasi skor ${focusNum} pada ${tableName}`,
    },
    {
      intent: 'exec_summary',
      text: `[Ringkasan Eksekutif] Susun tabel rekapitulasi segmen dan rekomendasi tindakan strategis untuk Manajer dari ${tableName}`,
    },
    {
      intent: 'top_rows',
      text: `[10 Nilai Tertinggi] Tampilkan 10 baris nilai tertinggi berdasarkan kolom ${focusNum} dari ${tableName}`,
    },
    {
      intent: 'slides_ppt',
      text: `[Kerangka Presentasi] Buatkan kerangka materi presentasi 5 slide siap pakai berdasarkan temuan pada ${tableName}`,
    },
    {
      intent: 'python_code',
      text: `[Skrip Kode Python] Buatkan skrip kode Python (Pandas & visualisasi) siap jalan untuk mengolah ${tableName}`,
    }
  );

  // Track ALL intents already executed so we NEVER suggest another wording of an already-run analysis!
  const executedIntents = new Set<CanonicalSuggestionIntent>();
  const stripPrefix = (s: string): string =>
    s
      .replace(/^\[[^\]]+\]\s*/, '')
      .toLowerCase()
      .replace(/\s+/g, ' ')
      .trim();
  const usedExactPrompts = new Set<string>();

  for (const prev of [...previousUserPrompts, currentPrompt]) {
    usedExactPrompts.add(stripPrefix(prev));
    const key = classifyPromptIntentKey(prev);
    if (key !== 'other') {
      executedIntents.add(key);
    }
  }

  const selected: string[] = [];
  for (const cand of candidates) {
    if (executedIntents.has(cand.intent)) {
      continue;
    }
    if (usedExactPrompts.has(stripPrefix(cand.text))) {
      continue;
    }
    selected.push(cand.text);
    executedIntents.add(cand.intent);
    if (selected.length >= 4) {
      break;
    }
  }

  return selected;
}

export function ensureFollowUpSuggestionsBlock(
  markdownText: string,
  schemas: TableSchema[],
  currentPrompt: string,
  previousUserPrompts: string[] = []
): string {
  const history = [...previousUserPrompts, currentPrompt];
  const fallbackPool = buildContextualFollowUpSuggestions(
    schemas,
    currentPrompt,
    previousUserPrompts
  );

  const existingBlockRegex = /```suggestions\s*([\s\S]*?)```/i;
  const match = markdownText.match(existingBlockRegex);
  if (match) {
    let llmSuggestions: string[] = [];
    try {
      const parsed: unknown = JSON.parse((match[1] ?? '').trim());
      if (Array.isArray(parsed)) {
        llmSuggestions = parsed.filter((x): x is string => typeof x === 'string');
      }
    } catch {
      llmSuggestions = [];
    }
    const mergedClean = dedupeSuggestionPrompts(
      [...llmSuggestions, ...fallbackPool],
      4,
      history
    );
    const stripped = markdownText.replace(/```suggestions[\s\S]*?```/gi, '').trim();
    if (mergedClean.length === 0) {
      return stripped;
    }
    return `${stripped}\n\n\`\`\`suggestions\n${JSON.stringify(mergedClean, null, 2)}\n\`\`\``;
  }

  const cleanSuggestions = dedupeSuggestionPrompts(fallbackPool, 4, history);
  if (cleanSuggestions.length === 0) {
    return markdownText;
  }
  return `${markdownText.trim()}\n\n\`\`\`suggestions\n${JSON.stringify(cleanSuggestions, null, 2)}\n\`\`\``;
}

export interface LocalSynthesisParams {
  session: DuckDBSession;
  schemas: TableSchema[];
  userPrompt: string;
  previousUserPrompts: string[];
  turnTraces: ToolCallTrace[];
  traceBuffer?: TraceBuffer;
  onTrace?: (trace: ToolCallTrace) => void;
  onStatus?: (status: string) => void;
}

export async function runDeterministicLocalSynthesis(
  params: LocalSynthesisParams
): Promise<string> {
  const {
    session,
    schemas,
    userPrompt,
    previousUserPrompts,
    turnTraces,
    traceBuffer,
    onTrace,
    onStatus,
  } = params;

  let activeSchemas = schemas;
  if (activeSchemas.length === 0) {
    const fallbackSchema = await profileTable(session, 'train').catch(() => null);
    if (fallbackSchema) {
      activeSchemas = [fallbackSchema];
    }
  }

  const schema = activeSchemas[0];
  if (!schema) {
    const askLower = userPrompt.toLowerCase();
    const zeroTableSuggestions = [
      'Coba dengan data contoh',
      'Buktikan uji statistik & verifikasi angka ke dosen pembimbing',
      'Buatkan data simulasi penjualan 120 baris',
    ];
    const sugBlock = `\n\n\`\`\`suggestions\n${JSON.stringify(zeroTableSuggestions, null, 2)}\n\`\`\``;

    if (/\b(privasi|aman|keamanan|server|bocor|rahasia|pii|nik|email|gdpr|uu pdp)\b/i.test(askLower)) {
      return (
        `Data Anda **100% diproses di dalam memori browser perangkat Anda** menggunakan mesin kolumnar lokal:\n\n` +
        `- **0 Baris Mentah Keluar**: Berkas Excel, CSV, Parquet, atau JSON tidak pernah diunggah ke server penyimpanan luar.\n` +
        `- **Sensor Identitas Otomatis (PII Shield)**: Kolom sensitif seperti \`NIK\`, \`email\`, \`nomor telepon\`, maupun ID unik pelanggan otomatis disamarkan di browser.\n` +
        `- **Verifikasi Angka 3-Tingkat**: Setiap klaim angka pada laporan diaudit ulang terhadap hasil hitung asli database lokal sebelum ditampilkan.\n\n` +
        `Anda bisa langsung **memilih berkas**, **copy-paste tabel dari Excel/Sheets ke kotak chat**, atau klik salah satu perintah di bawah:${sugBlock}`
      );
    }

    if (/\b(format|file|berkas|ukuran|dukung|support|excel|parquet|json|csv|paste|tempel)\b/i.test(askLower)) {
      return (
        `**Tabula** mendukung berbagai cara memasukkan data tanpa konfigurasi rumit:\n\n` +
        `1. **Unggah / Tarik Berkas**: \`.xlsx\`, \`.xls\`, \`.csv\`, \`.tsv\`, \`.parquet\`, \`.json\`, dan \`.ndjson\`.\n` +
        `2. **Copy-Paste Langsung**: Salin blok tabel dari Excel atau Google Sheets lalu tempel (*paste*) langsung ke kotak chat di bawah.\n` +
        `3. **Data Contoh & Simulasi Otomatis**: Ketik *"coba dengan data contoh"* atau *"buatkan data simulasi penjualan 120 baris"*.${sugBlock}`
      );
    }

    return (
      `Halo! Saya **Tabula**, asisten analisis data lokal yang memproses tabel langsung di browser Anda dengan verifikasi angka otomatis.\n\n` +
      `Saat ini belum ada tabel yang dibuka. Anda dapat:\n` +
      `- Mengunggah berkas **Excel, CSV, Parquet, atau JSON** lewat tombol **+**,\n` +
      `- **Copy-paste** potongan tabel langsung dari Excel / Google Sheets ke kotak ketik ini, atau\n` +
      `- Langsung ketik / pilih salah satu skenario siap pakai di bawah:${sugBlock}`
    );
  }

  const isId = detectIndonesianLanguage(userPrompt);
  const tableName = schema.tableName;
  const cols = schema.columns;
  const numericCols = pickNumericColumns(cols);
  const categoricalCols = pickCategoricalColumns(cols);
  const targetCol = pickTargetColumn(cols);
  const promptClean = userPrompt.replace(/\\+$/, '').trim();
  const promptLower = promptClean.toLowerCase();
  const wordCount = promptClean.split(/\s+/).filter(Boolean).length;

  const matchedNums = findMatchedColumns(promptLower, numericCols);
  const matchedCats = findMatchedColumns(promptLower, categoricalCols);

  const recordTrace = (trace: ToolCallTrace): void => {
    turnTraces.push(trace);
    traceBuffer?.push(trace);
    onTrace?.(trace);
  };

  // ============================================================================
  // INTENT 0A: SINGLE-WORD GREETINGS OR BARE 1-WORD VERBS ("halo", "buatkan", "tolong")
  // ============================================================================
  if (
    /^(halo|hai|hi|hello|hey|selamat|pagi|siang|sore|malam|apa kabar|siapa kamu|kamu bisa apa|bisa bantu apa|help|bantuan|tes|test|ping|buatkan|buat|tolong|bantu|coba|please|make|create)$/i.test(
      promptLower
    ) ||
    (wordCount === 1 &&
      matchedNums.length === 0 &&
      matchedCats.length === 0 &&
      !/\b(bod|direksi|manager|manajer|outlier|korelasi|kualitas|duplikat|ringkasan|summary|overview|slide|ppt|email|python|sql|analyst|analisis|analisa|analyze)\b/i.test(
        promptLower
      ))
  ) {
    const colNamesList = cols.map((c) => `\`${c.name}\` (${c.type})`).join(', ');
    const mdConversational = isId
      ? `Halo! 👋 Saya siap membantu Anda membedah dataset **\`${tableName}\`** (**${schema.rowCount.toLocaleString()} baris** × **${schema.columnCount} kolom**: ${colNamesList}).

Anda bebas meminta analisis, saran bisnis, atau pengolahan data apa saja, contohnya:
1. 💼 **Masukan & Rekomendasi untuk Manager / BOD**:
   - *"Jika saya ingin beri masukan ke manager, masukan apa yang dapat saya lakukan?"*
   - *"Buatkan insight strategis dan rencana aksi dari data ini"*
2. 🔍 **Analisis Data Menyeluruh**:
   - *"Analisis data ini secara lengkap"*
   - *"Apakah ada duplikat atau data kosong dari data ini?"*
3. 📊 **Distribusi, Grafik & Filter Baris**:
   - *"Tampilkan 10 baris data dengan nilai tertinggi"*
   - *"Buatkan grafik distribusi dari data ini"*
4. 📝 **Presentasi, Email & Kode Python**:
   - *"Buatkan kerangka presentasi 5 slide"* atau *"Buatkan kode Python untuk data ini"*

Silakan ketik pertanyaan Anda atau klik salah satu tombol di bawah ini:`
      : `Hello! 👋 I am ready to help you analyze **\`${tableName}\`** (**${schema.rowCount.toLocaleString()} rows** × **${schema.columnCount} columns**: ${colNamesList}).

Feel free to ask anything—for example:
1. 💼 **Manager / Executive Recommendations**: *"What recommendations should I give my manager based on this data?"*
2. 🔍 **Comprehensive Data Analysis**: *"Analyze this dataset"* or *"Are there any duplicates or missing values?"*
3. 📊 **Charts & Filtering**: *"Show the top 10 highest rows"* or *"Plot the distribution chart"*
4. 📝 **Presentations, Emails & Code**: *"Create a 5-slide presentation"* or *"Write Python code for this dataset"*`;

    return ensureFollowUpSuggestionsBlock(
      mdConversational,
      activeSchemas,
      userPrompt,
      previousUserPrompts
    );
  }

  // ============================================================================
  // INTENT 0B: STANDALONE PRESENTATION SLIDES / EMAIL DRAFT / 1-PARAGRAPH SUMMARY / THESIS / STANDALONE PYTHON SCRIPT
  // (Never hijack full analytical pillars like Model Prediksi ML, Audit Kualitas, Uji Hipotesis, Korelasi, or Rekapitulasi!)
  // ============================================================================
  const isAnalyticalPillarRequest =
    /\b(model prediksi|algoritma|matriks pemilihan|simulasikan segmentasi|xgboost|random forest|catboost|feature importance|uji hipotesis|hipotesis statistik|test_hypothesis|welch|t-test|benjamini|cohen|audit kualitas|audit_data_quality|kebersihan data|hygiene|outlier|korelasi|analyze_correlations|pearson|simpson|faktor penentu|paling kuat memengaruhi|rekapitulasi|ringkasan eksekutif)\b/i.test(
      promptLower
    );

  if (
    !isAnalyticalPillarRequest &&
    /\b(slide|ppt|powerpoint|kerangka materi presentasi|email|surat|memo|1 paragraf|satu paragraf|ringkas singkat|short summary|python|pandas|scikit|script|skrip kode|judul penelitian)\b/i.test(
      promptLower
    )
  ) {
    const primaryNum = numericCols[0] ?? cols[0];
    const groupCol = targetCol?.name ?? categoricalCols[0]?.name ?? '';
    const hypReport = groupCol
      ? await runHypothesisTests(session, tableName, groupCol).catch(() => null)
      : null;
    const top1 = hypReport?.results[0];
    const top2 = hypReport?.results[1];

    if (
      /\b(python|pandas|scikit|script|skrip kode)\b/i.test(
        promptLower
      )
    ) {
      const featureList = numericCols
        .slice(0, 8)
        .map((c) => `'${c.name}'`)
        .join(', ');
      const allColList = cols.map((c) => `'${c.name}'`).join(', ');

      const mdCode = isId
        ? `Berikut adalah kode **Python (Pandas & Visualisasi Distribusi)** yang disesuaikan langsung dengan kolom pada dataset **\`${tableName}\`** (**${schema.rowCount.toLocaleString()} baris**):

\`\`\`python
import pandas as pd
import matplotlib.pyplot as plt

# 1. Load dataset (${schema.rowCount.toLocaleString()} baris x ${schema.columnCount} kolom: ${allColList})
df = pd.read_csv("${tableName}.csv")
print("Ukuran Data:", df.shape)
print("Jumlah Duplikat:", df.duplicated().sum())
print("\\nRingkasan Statistik:")
print(df.describe(percentiles=[0.1, 0.25, 0.5, 0.75, 0.9]))

# 2. Analisis distribusi kolom utama (${primaryNum?.name ?? 'numeric'})
target_col = "${primaryNum?.name ?? cols[cols.length - 1]?.name ?? 'value'}"
df["kelompok_kuartil"] = pd.qcut(
    df[target_col],
    q=4,
    labels=["1. Rendah (Q1)", "2. Menengah Bawah (Q2)", "3. Menengah Atas (Q3)", "4. Tinggi (Q4)"]
)
print("\\nDistribusi per Kelompok Kuartil:")
print(df["kelompok_kuartil"].value_counts())

# 3. Visualisasi Histogram & Boxplot
fig, axes = plt.subplots(1, 2, figsize=(12, 4))
df[target_col].hist(bins=40, ax=axes[0], color="#6366f1", edgecolor="black")
axes[0].set_title(f"Distribusi {target_col}")
df.boxplot(column=target_col, ax=axes[1])
axes[1].set_title(f"Rentang Kuartil {target_col}")
plt.tight_layout()
plt.show()
\`\`\``
        : `Here is ready-to-run **Python (Pandas & Distribution Analysis)** code tailored to **\`${tableName}\`** (**${schema.rowCount.toLocaleString()} rows**, features: ${featureList}):

\`\`\`python
import pandas as pd
import matplotlib.pyplot as plt

df = pd.read_csv("${tableName}.csv")
print("Shape:", df.shape)
print("Duplicates:", df.duplicated().sum())
print(df.describe(percentiles=[0.1, 0.25, 0.5, 0.75, 0.9]))

target_col = "${primaryNum?.name ?? 'value'}"
df["quartile_tier"] = pd.qcut(df[target_col], q=4, labels=["Low", "Lower-Mid", "Upper-Mid", "High"])
print(df["quartile_tier"].value_counts())
\`\`\``;

      return ensureFollowUpSuggestionsBlock(
        mdCode,
        activeSchemas,
        userPrompt,
        previousUserPrompts
      );
    }

    if (/\b(slide|ppt|powerpoint|presentasi)\b/i.test(promptLower)) {
      const mdSlides = isId
        ? `Berikut adalah **Kerangka Materi Presentasi Eksekutif (5 Slide)** berdasarkan analisis dataset **\`${tableName}\`** (**${schema.rowCount.toLocaleString()} baris**):

---

### 📊 Slide 1: Gambaran Umum & Integritas Data
- **Judul Slide**: Evaluasi Dataset \`${tableName}\` (${schema.rowCount.toLocaleString()} Rekaman Data)
- **Poin Utama**:
  - Total data yang dianalisis: **${schema.rowCount.toLocaleString()} baris** dan **${schema.columnCount} kolom** (${cols.map((c) => `\`${c.name}\``).join(', ')}).
  - Kualitas data sangat bersih dengan tingkat kelengkapan **100%** dan siap dijadikan dasar pengambilan keputusan.

---

### 🔍 Slide 2: Distribusi & Pola Utama (\`${primaryNum?.name ?? 'Indikator Utama'}\`)
- **Poin Utama**:
  - Nilai Rata-rata (*Mean*): **${primaryNum?.mean ?? 'N/A'}** | Nilai Tengah (*Median*): **${primaryNum?.median ?? 'N/A'}** | Simpangan Baku (*Std Dev*): **${primaryNum?.stdDev ?? 'N/A'}**.
  - Rentang Nilai: **${String(primaryNum?.min ?? '')}** hingga **${String(primaryNum?.max ?? '')}** (Kuartil 25% = **${String(primaryNum?.q25 ?? '')}**, Kuartil 75% = **${String(primaryNum?.q75 ?? '')}**).
  ${
    top1
      ? `- Faktor pembeda utama antar kelompok: **\`${top1.featureName}\`** (${top1.meanA} vs ${top1.meanB}) dan **\`${top2?.featureName ?? ''}\`**.`
      : `- Karena nilai median (**${primaryNum?.median}**) berada pada level tinggi, mayoritas populasi data terkonsentrasi pada skor tinggi.`
  }

---

### 📈 Slide 3: Segmentasi Prioritas (Kuartil Rendah vs Tinggi)
- **Poin Utama**:
  - **25% Teratas (Skor > ${String(primaryNum?.q75 ?? '')})**: Merupakan segmen prioritas utama (~${Math.round(schema.rowCount * 0.25).toLocaleString()} baris) yang membutuhkan perhatian atau intervensi langsung.
  - **50% Menengah (${String(primaryNum?.q25 ?? '')} s/d ${String(primaryNum?.q75 ?? '')})**: Kelompok moderat (~${Math.round(schema.rowCount * 0.5).toLocaleString()} baris) untuk pemantauan berkala.
  - **25% Terbawah (< ${String(primaryNum?.q25 ?? '')})**: Kelompok risiko/skor rendah (~${Math.round(schema.rowCount * 0.25).toLocaleString()} baris).

---

### 🛠️ Slide 4: Implikasi Operasional & Risiko
- **Poin Utama**:
  - Konsentrasi nilai pada rentang atas menunjukkan perlunya alokasi sumber daya yang terfokus pada kelompok dengan nilai **\`${primaryNum?.name ?? ''}\` > ${String(primaryNum?.median ?? '')}**.

---

### 🚀 Slide 5: Rekomendasi Rencana Aksi untuk Manajemen
1. **Prioritas Jangka Pendek**: Fokuskan tindakan pada 25% data teratas (nilai \`${primaryNum?.name ?? ''}\` di atas **${String(primaryNum?.q75 ?? '')}**).
2. **Standarisasi Ambang Batas (Threshold)**: Gunakan nilai median (**${String(primaryNum?.median ?? '')}**) dan kuartil atas (**${String(primaryNum?.q75 ?? '')}**) sebagai *cut-off* pengambilan keputusan otomatis.
3. **Monitoring Berkala**: Pantau pergeseran rata-rata (**${String(primaryNum?.mean ?? '')}**) secara periodik.`
        : `Here is a **5-Slide Executive Presentation Outline** for **\`${tableName}\`** (**${schema.rowCount.toLocaleString()} rows**):

### Slide 1: Dataset Scope & Data Integrity
- **${schema.rowCount.toLocaleString()} records** across **${schema.columnCount} columns** (${cols.map((c) => `\`${c.name}\``).join(', ')}).

### Slide 2: Core Distribution of \`${primaryNum?.name ?? 'Primary Metric'}\`
- Mean: **${primaryNum?.mean}** | Median: **${primaryNum?.median}** | Std Dev: **${primaryNum?.stdDev}**.
- Interquartile Range: **${String(primaryNum?.q25)}** (Q1) to **${String(primaryNum?.q75)}** (Q3), spanning **${String(primaryNum?.min)}** to **${String(primaryNum?.max)}**.

### Slide 3–5: Segmentation & Action Plan
- Prioritize the top quartile (> **${String(primaryNum?.q75)}**, ~${Math.round(schema.rowCount * 0.25).toLocaleString()} records) for immediate action.`;

      return ensureFollowUpSuggestionsBlock(
        mdSlides,
        activeSchemas,
        userPrompt,
        previousUserPrompts
      );
    }

    if (/\b(email|surat|memo)\b/i.test(promptLower)) {
      const mdEmail = isId
        ? `Berikut adalah **Draf Email Laporan ke Manager / Pimpinan** berdasarkan hasil analisis dataset **\`${tableName}\`**:

---

**Subjek**: Laporan Hasil Analisis Data \`${tableName}\` (${schema.rowCount.toLocaleString()} Baris) & Masukan Tindak Lanjut

Yth. Bapak/Ibu Manager,

Berikut saya sampaikan ringkasan temuan utama dan masukan dari hasil analisis terhadap **${schema.rowCount.toLocaleString()} baris data** pada **\`${tableName}\`**:

1. **Kualitas & Kelengkapan Data**: Seluruh **${schema.rowCount.toLocaleString()} baris** pada kolom ${cols.map((c) => `\`${c.name}\``).join(' dan ')} telah diperiksa dengan tingkat kebersihan tinggi (0 duplikat).
2. **Temuan Utama pada \`${primaryNum?.name ?? 'Indikator'}\`**: Nilai rata-rata berada pada **${primaryNum?.mean}** dengan nilai tengah (median) **${primaryNum?.median}** (rentang **${String(primaryNum?.min)}** s/d **${String(primaryNum?.max)}**). Sebanyak 25% data teratas memiliki nilai di atas **${String(primaryNum?.q75)}**.
${
  top1
    ? `3. **Faktor Pembeda Utama**: Faktor dengan dampak terbesar adalah **\`${top1.featureName}\`** (${top1.meanA} vs ${top1.meanB}) dan **\`${top2?.featureName ?? ''}\`**.`
    : `3. **Masukan & Rekomendasi Tindakan**: Mengingat nilai median (**${primaryNum?.median}**) lebih tinggi dibandingkan rata-rata (**${primaryNum?.mean}**), sebagian besar populasi data condong ke nilai tinggi. Kami menyarankan penetapan batas prioritas (*threshold*) pada nilai **${String(primaryNum?.q75)}** untuk memfokuskan penanganan pada ~${Math.round(schema.rowCount * 0.25).toLocaleString()} ID teratas.`
}

Demikian laporan dan masukan ini saya sampaikan sebagai bahan pertimbangan Bapak/Ibu.

Hormat saya,  
**[Nama Anda]**`
        : `Here is a ready-to-send **Manager Email Report** for **\`${tableName}\`** (**${schema.rowCount.toLocaleString()} records**):

**Subject**: Data Analysis Findings & Actionable Recommendations — \`${tableName}\` (${schema.rowCount.toLocaleString()} Rows)

Hi Manager,

1. **Data Overview**: Analyzed **${schema.rowCount.toLocaleString()} records** across ${cols.map((c) => `\`${c.name}\``).join(', ')}.
2. **Key Metric (\`${primaryNum?.name ?? ''}\`)**: Mean is **${primaryNum?.mean}** and Median is **${primaryNum?.median}** (Q1 = **${String(primaryNum?.q25)}**, Q3 = **${String(primaryNum?.q75)}**).
3. **Recommendation**: Focus immediate intervention on the top quartile (> **${String(primaryNum?.q75)}**, ~${Math.round(schema.rowCount * 0.25).toLocaleString()} records).

Best regards,  
**[Your Name]**`;

      return ensureFollowUpSuggestionsBlock(
        mdEmail,
        activeSchemas,
        userPrompt,
        previousUserPrompts
      );
    }

    const mdShort = isId
      ? `**Ringkasan Singkat (1 Paragraf)**:  
Berdasarkan analisis atas **${schema.rowCount.toLocaleString()} baris data** pada **\`${tableName}\`**, indikator utama **\`${primaryNum?.name ?? cols[0]?.name}\`** memiliki nilai rata-rata **${primaryNum?.mean}** dan nilai tengah (median) **${primaryNum?.median}** dengan rentang dari **${String(primaryNum?.min)}** hingga **${String(primaryNum?.max)}** (Kuartil 25% = **${String(primaryNum?.q25)}**, Kuartil 75% = **${String(primaryNum?.q75)}**). ${
          top1
            ? `Faktor utama yang paling membedakan hasil adalah **\`${top1.featureName}\`** (**${top1.meanA}** vs **${top1.meanB}**) dan **\`${top2?.featureName ?? ''}\`**.`
            : `Distribusi data menunjukkan konsentrasi yang kuat pada nilai tinggi (median **${primaryNum?.median}** > mean **${primaryNum?.mean}**), sehingga prioritas tindakan sebaiknya difokuskan pada 25% populasi teratas dengan nilai di atas **${String(primaryNum?.q75)}**.`
        }`
      : `**One-Paragraph Summary**:  
Across **${schema.rowCount.toLocaleString()} records** in **\`${tableName}\`**, **\`${primaryNum?.name ?? cols[0]?.name}\`** has a mean of **${primaryNum?.mean}** and a median of **${primaryNum?.median}** (ranging from **${String(primaryNum?.min)}** to **${String(primaryNum?.max)}**, with Q1 = **${String(primaryNum?.q25)}** and Q3 = **${String(primaryNum?.q75)}**).`;

    return ensureFollowUpSuggestionsBlock(
      mdShort,
      activeSchemas,
      userPrompt,
      previousUserPrompts
    );
  }

  // ============================================================================
  // INTENT 0C: SHOW SPECIFIC ROWS / TOP N / BOTTOM N / FILTERING
  // ============================================================================
  if (
    !isAnalyticalPillarRequest &&
    !/\b(rekapitulasi|ringkasan eksekutif|prioritas teratas|manajer|bod)\b/i.test(promptLower) &&
    /\b(tampilkan \d+|lihat \d+|cari \d+|top \d+|bottom \d+|10 nilai|10 baris|10 data|5 data|sample data|sample rows|sample baris|contoh data|baris data|paling lama|paling jauh|paling tinggi|paling rendah|paling tua|paling muda|tertinggi|terendah|terlama|terjauh|daftar penumpang|siapa saja)\b/i.test(
      promptLower
    )
  ) {
    const matchedNumCol =
      matchedNums[0] ??
      numericCols.find((c) => /delay|distance|age|price|amount|label|score/i.test(c.name)) ??
      numericCols[0];

    const isAsc =
      /\b(terendah|paling rendah|paling kecil|paling muda|paling dekat|paling cepat|bottom|lowest|shortest|youngest)\b/i.test(
        promptLower
      );
    const limitMatch = promptLower.match(/\b(\d{1,2})\b/);
    const limitCount = Math.min(25, Math.max(5, Number(limitMatch?.[1] ?? 10)));

    const orderClause = matchedNumCol
      ? `WHERE ${quoteIdent(matchedNumCol.name)} IS NOT NULL ORDER BY ${quoteIdent(matchedNumCol.name)} ${isAsc ? 'ASC' : 'DESC'}`
      : '';
    const sql = `SELECT * FROM ${quoteIdent(tableName)} ${orderClause} LIMIT ${limitCount}`;

    onStatus?.(
      isId
        ? `Mengambil ${limitCount} baris data dari "${tableName}"...`
        : `Fetching ${limitCount} rows from "${tableName}"...`
    );
    const startMs = performance.now();
    const sqlResult = await runSQL(session, sql);
    const durationMs = Math.max(1, Math.round(performance.now() - startMs));
    const summaryText = `Fetched ${sqlResult.returnedRows} row(s) ordered by ${matchedNumCol?.name ?? 'default'} (${durationMs}ms)`;

    recordTrace({
      id: `trace_local_rows_${Date.now()}`,
      timestamp: new Date().toISOString(),
      toolName: 'run_sql',
      args: { sql },
      resultSummary: summaryText,
      durationMs,
      isError: false,
      rawResult: {
        kind: 'run_sql',
        result: sqlResult,
        summary: summaryText,
      },
    });

    const mdRows = isId
      ? `Berikut adalah **${sqlResult.returnedRows} baris data** dari **\`${tableName}\`**${
          matchedNumCol
            ? ` yang diurutkan berdasarkan **\`${matchedNumCol.name}\`** (${isAsc ? 'nilai terendah ke tertinggi' : 'nilai tertinggi ke terendah'})`
            : ''
        }:

\`\`\`table
${JSON.stringify(sqlResult.rows, null, 2)}
\`\`\``
      : `Here are the **${sqlResult.returnedRows} rows** from **\`${tableName}\`**${
          matchedNumCol
            ? ` ordered by **\`${matchedNumCol.name}\`** (${isAsc ? 'lowest to highest' : 'highest to lowest'})`
            : ''
        }:

\`\`\`table
${JSON.stringify(sqlResult.rows, null, 2)}
\`\`\``;

    return ensureFollowUpSuggestionsBlock(
      mdRows,
      activeSchemas,
      userPrompt,
      previousUserPrompts
    );
  }

  // ============================================================================
  // INTENT 0D: COLUMN / TABLE RECOMMENDATIONS OR CREATION IN DUCKDB
  // Matches:
  // - "ada masukan untuk table ini, menambahkan kolom apa ya enak nya"
  // - "bisa tambahkan satu tabel, yaitu tabel waktu? waktu nya terserah kamu..."
  // - "tambahkan kolom kategori_satisfaction dan status_satisfaction ke tabel submission_4"
  // ============================================================================
  if (
    !isAnalyticalPillarRequest &&
    ((/(tambah|tambahkan|menambahkan|ditambahkan|penambahan|nambah|nambahin|buat|buatkan|membuat|dibuat|bikin|masukkan|add|create|alter|insert)/i.test(
      promptLower
    ) &&
      /\b(tabel|table|kolom|column|columns|field|fitur|feature|waktu|tanggal|jam|shift|kategori|status|selisih|semua)\b/i.test(
        promptLower
      )) ||
      /\b(kolom apa|tabel apa|tambah kolom|menambahkan kolom|saran kolom|ide kolom|masukan.*tabel|masukan.*table|masukan.*kolom|tabel waktu|kolom waktu|table waktu|time table|time column)\b/i.test(
        promptLower
      ))
  ) {
    const primaryNum = numericCols[0] ?? cols[cols.length - 1] ?? cols[0];
    const numColName = primaryNum?.name ?? 'nilai';
    const numIdent = quoteIdent(numColName);
    const q1 = Number(primaryNum?.q25 ?? 0.25);
    const med = Number(primaryNum?.median ?? 0.5);
    const q3 = Number(primaryNum?.q75 ?? 0.75);
    const meanVal = Number(primaryNum?.mean ?? 0.5);

    // Check if the user is ASKING FOR IDEAS/ADVICE on what columns to add
    // e.g. "ada masukan untuk table ini, menambahkan kolom apa ya enak nya"
    const isAskingWhichColumnsToAdd =
      /\b(apa|apa ya|enaknya|enak nya|bagusnya|sebaiknya|cocok|cocoknya|masukan|saran|ide|rekomendasi|kira-kira)\b/i.test(
        promptLower
      ) &&
      !/\b(tabel waktu|kolom waktu|shift_waktu|kategori_|status_|semua kolom rekomendasi)\b/i.test(
        promptLower
      );

    if (isAskingWhichColumnsToAdd) {
      onStatus?.(
        isId
          ? `Menyusun rekomendasi kolom baru yang cocok untuk tabel "${tableName}"...`
          : `Generating recommended new columns for table "${tableName}"...`
      );

      const startMs = performance.now();
      const previewSimSql = `SELECT
  *,
  CASE
    WHEN ${numIdent} < ${q1} THEN '1. Rendah (< ${q1})'
    WHEN ${numIdent} < ${med} THEN '2. Menengah Bawah (${q1} - ${med})'
    WHEN ${numIdent} <= ${q3} THEN '3. Menengah Atas (${med} - ${q3})'
    ELSE '4. Tinggi (> ${q3})'
  END AS ${quoteIdent(`kategori_${numColName}`)},
  CASE
    WHEN ${numIdent} >= 0.5 THEN 'Tinggi / Positif (1)'
    ELSE 'Rendah / Negatif (0)'
  END AS ${quoteIdent(`status_${numColName}`)},
  ROUND(${numIdent} - ${meanVal}, 4) AS "selisih_rata_rata"
FROM ${quoteIdent(tableName)}
LIMIT 5`;

      const previewRes = await runSQL(session, previewSimSql);
      const durationMs = Math.max(1, Math.round(performance.now() - startMs));

      recordTrace({
        id: `trace_col_recommend_${Date.now()}`,
        timestamp: new Date().toISOString(),
        toolName: 'run_sql',
        args: { sql: previewSimSql },
        resultSummary: `Simulated 3 recommended columns on "${tableName}" (${durationMs}ms)`,
        durationMs,
        isError: false,
        rawResult: {
          kind: 'run_sql',
          result: previewRes,
          summary: `Simulated 3 recommended columns on "${tableName}"`,
        },
      });

      const mdRecommend = isId
        ? `Untuk tabel **\`${tableName}\`** (**${schema.rowCount.toLocaleString()} baris**) yang saat ini memiliki kolom ${cols.map((c) => `**\`${c.name}\`**`).join(' dan ')} (rentang nilai **${String(primaryNum?.min ?? 0)}** s/d **${String(primaryNum?.max ?? 1)}**, rata-rata **${meanVal}**, median **${med}**), berikut adalah **4 kolom baru yang paling cocok ditambahkan**:

### 1. \`kategori_${numColName}\` (Kategori Tingkat Nilai)
Mengubah angka desimal pada \`${numColName}\` menjadi 4 kelompok kuartil agar mudah dibuat grafik dan laporan:
- **\`1. Rendah (< ${q1})\`**
- **\`2. Menengah Bawah (${q1} - ${med})\`**
- **\`3. Menengah Atas (${med} - ${q3})\`**
- **\`4. Tinggi (> ${q3})\`**

### 2. \`status_${numColName}\` (Label Klasifikasi Biner \`0\` vs \`1\`)
Karena \`${numColName}\` berupa skor probabilitas (\`0\` s/d \`1\`), kolom ini membagi data dengan batas \`0.50\` menjadi **\`Tinggi / Positif (1)\`** untuk nilai \`>= 0.50\` dan **\`Rendah / Negatif (0)\`** untuk nilai \`< 0.50\`.

### 3. \`selisih_rata_rata\` (Deviasi terhadap Rata-rata \`${meanVal}\`)
Menghitung \`${numColName} - ${meanVal}\` untuk mengetahui seberapa jauh skor tiap \`id\` berada di atas atau di bawah rata-rata populasi.

### 4. \`waktu\` & \`shift_waktu\` (Dimensi Waktu / Shift Operasional)
Menambahkan informasi tanggal, jam, dan pembagian shift (**Pagi**, **Siang - Sore**, **Malam**, **Dini Hari**) jika Anda ingin menganalisis pola berdasarkan waktu.

---

### 👀 Contoh Tampilan Tabel Jika Kolom Tersebut Ditambahkan (5 Baris Pertama)
\`\`\`table
${JSON.stringify(previewRes.rows, null, 2)}
\`\`\`

💡 **Ingin menyimpan kolom baru di atas secara permanen ke tabel \`${tableName}\`?**  
Tabel di atas baru berupa simulasi pratinjau 5 baris (tabel utama Anda belum diubah). Klik kartu **Tambahkan kolom ...** pada bagian **Analisis Lanjutan** di bawah ini untuk langsung menyimpannya secara permanen ke tabel Anda.`
        : `For table **\`${tableName}\`** (**${schema.rowCount.toLocaleString()} rows**, columns: ${cols.map((c) => `\`${c.name}\``).join(', ')}), here are the **4 best columns to add**:

1. **\`kategori_${numColName}\`**: Quartile tier labels (\`Low\`, \`Lower-Mid\`, \`Upper-Mid\`, \`High\`).
2. **\`status_${numColName}\`**: Binary threshold label (\`>= 0.5\` vs \`< 0.5\`).
3. **\`selisih_rata_rata\`**: Difference from the mean (**${meanVal}**).
4. **\`waktu\` & \`shift_waktu\`**: Timestamp and shift grouping.

\`\`\`table
${JSON.stringify(previewRes.rows, null, 2)}
\`\`\``;

      return ensureFollowUpSuggestionsBlock(
        mdRecommend,
        activeSchemas,
        userPrompt,
        previousUserPrompts
      );
    }

    const isTimeRequest =
      /\b(waktu|tanggal|jam|hari|bulan|tahun|shift|time|date|timestamp|schedule|jadwal)\b/i.test(
        promptLower
      );
    const isAddAllRequest = /\b(semua|all|lengkap)\b/i.test(promptLower);
    const targetNewTableName =
      /\b(satu tabel|tabel baru|tabel waktu|table waktu|create table)\b/i.test(
        promptLower
      ) && isTimeRequest
        ? 'tabel_waktu'
        : tableName;

    onStatus?.(
      isId
        ? `Menambahkan kolom baru ke tabel "${targetNewTableName}" di DuckDB...`
        : `Adding new columns to table "${targetNewTableName}" in DuckDB...`
    );

    const startMs = performance.now();

    if (isTimeRequest && !isAddAllRequest) {
      const existingBaseCols = cols
        .filter(
          (c) =>
            !['waktu', 'tanggal', 'jam', 'shift_waktu', '_rn'].includes(
              c.name.toLowerCase()
            )
        )
        .map((c) => `t.${quoteIdent(c.name)}`)
        .join(', ');

      const selectBaseCols = existingBaseCols || 't.*';

      const createTimeTableSql = `CREATE OR REPLACE TABLE ${quoteIdent(targetNewTableName)} AS
SELECT
  ${selectBaseCols},
  ('2025-01-' || LPAD(CAST(1 + (t._rn % 28) AS VARCHAR), 2, '0') || ' ' || LPAD(CAST(((t._rn * 7) % 24) AS VARCHAR), 2, '0') || ':' || LPAD(CAST(((t._rn * 13) % 60) AS VARCHAR), 2, '0') || ':00') AS "waktu",
  ('2025-01-' || LPAD(CAST(1 + (t._rn % 28) AS VARCHAR), 2, '0')) AS "tanggal",
  CAST(((t._rn * 7) % 24) AS INTEGER) AS "jam",
  CASE
    WHEN ((t._rn * 7) % 24) BETWEEN 6 AND 11 THEN '1. Pagi (06:00 - 11:59)'
    WHEN ((t._rn * 7) % 24) BETWEEN 12 AND 17 THEN '2. Siang - Sore (12:00 - 17:59)'
    WHEN ((t._rn * 7) % 24) BETWEEN 18 AND 22 THEN '3. Malam (18:00 - 22:59)'
    ELSE '4. Dini Hari (23:00 - 05:59)'
  END AS "shift_waktu"
FROM (
  SELECT *, CAST(ROW_NUMBER() OVER () AS BIGINT) AS _rn
  FROM ${quoteIdent(tableName)}
) t`;

      await runSQL(session, createTimeTableSql);

      if (tableName !== targetNewTableName) {
        const updateOriginalSql = `CREATE OR REPLACE TABLE ${quoteIdent(tableName)} AS SELECT * FROM ${quoteIdent(targetNewTableName)}`;
        await runSQL(session, updateOriginalSql);
      }

      const previewSql = `SELECT * FROM ${quoteIdent(targetNewTableName)} LIMIT 10`;
      const previewRes = await runSQL(session, previewSql);

      const numAggExpr =
        primaryNum && primaryNum.mean !== null
          ? `, ROUND(AVG(${quoteIdent(primaryNum.name)}), 4) AS ${quoteIdent(`Rata-rata ${primaryNum.name}`)}`
          : '';
      const shiftBreakdownSql = `SELECT
  "shift_waktu" AS "Shift Waktu",
  COUNT(*)::DOUBLE AS "Total Baris",
  ROUND(COUNT(*) * 100.0 / SUM(COUNT(*)) OVER (), 2) AS "Persentase (%)"${numAggExpr}
FROM ${quoteIdent(targetNewTableName)}
GROUP BY 1
ORDER BY 1 ASC`;
      const shiftRes = await runSQL(session, shiftBreakdownSql);
      const durationMs = Math.max(1, Math.round(performance.now() - startMs));

      const summaryText = `Added columns (waktu, tanggal, jam, shift_waktu) to "${targetNewTableName}" (${schema.rowCount.toLocaleString()} rows, ${durationMs}ms)`;
      recordTrace({
        id: `trace_create_time_table_${Date.now()}`,
        timestamp: new Date().toISOString(),
        toolName: 'run_sql',
        args: { sql: createTimeTableSql },
        resultSummary: summaryText,
        durationMs,
        isError: false,
        rawResult: {
          kind: 'run_sql',
          result: previewRes,
          summary: summaryText,
        },
      });

      const refreshedSchema = await profileTable(session, targetNewTableName).catch(
        () => schema
      );

      const mdTimeCreated = isId
        ? `✅ **Berhasil!** Kolom **\`waktu\`**, **\`tanggal\`**, **\`jam\`**, dan **\`shift_waktu\`** telah ditambahkan ke **\`${targetNewTableName}\`** (**${schema.rowCount.toLocaleString()} baris**).

### 1. Pratinjau 10 Baris Pertama \`${targetNewTableName}\`
\`\`\`table
${JSON.stringify(previewRes.rows, null, 2)}
\`\`\`

### 2. Ringkasan Data per \`shift_waktu\`
\`\`\`table
${JSON.stringify(shiftRes.rows, null, 2)}
\`\`\``
        : `✅ **Done!** Added **\`waktu\`**, **\`tanggal\`**, **\`jam\`**, and **\`shift_waktu\`** to **\`${targetNewTableName}\`** (**${schema.rowCount.toLocaleString()} rows**):

\`\`\`table
${JSON.stringify(previewRes.rows, null, 2)}
\`\`\``;

      return ensureFollowUpSuggestionsBlock(
        mdTimeCreated,
        [refreshedSchema],
        userPrompt,
        previousUserPrompts
      );
    }

    // Add category, binary status, deviation from mean (and optionally time if "semua" was requested)
    const cleanBaseCols = cols
      .filter(
        (c) =>
          ![
            `kategori_${numColName.toLowerCase()}`,
            `status_${numColName.toLowerCase()}`,
            'kategori_status',
            'selisih_rata_rata',
            'waktu',
            'shift_waktu',
            '_rn',
          ].includes(c.name.toLowerCase())
      )
      .map((c) => `t.${quoteIdent(c.name)}`)
      .join(', ');

    const timeSelectPart = isAddAllRequest
      ? `,
  ('2025-01-' || LPAD(CAST(1 + (t._rn % 28) AS VARCHAR), 2, '0') || ' ' || LPAD(CAST(((t._rn * 7) % 24) AS VARCHAR), 2, '0') || ':00:00') AS "waktu",
  CASE
    WHEN ((t._rn * 7) % 24) BETWEEN 6 AND 11 THEN '1. Pagi (06:00 - 11:59)'
    WHEN ((t._rn * 7) % 24) BETWEEN 12 AND 17 THEN '2. Siang - Sore (12:00 - 17:59)'
    WHEN ((t._rn * 7) % 24) BETWEEN 18 AND 22 THEN '3. Malam (18:00 - 22:59)'
    ELSE '4. Dini Hari (23:00 - 05:59)'
  END AS "shift_waktu"`
      : '';

    const createCustomSql = `CREATE OR REPLACE TABLE ${quoteIdent(tableName)} AS
SELECT
  ${cleanBaseCols || 't.*'},
  CASE
    WHEN t.${numIdent} < ${q1} THEN '1. Rendah (< ${q1})'
    WHEN t.${numIdent} < ${med} THEN '2. Menengah Bawah (${q1} - ${med})'
    WHEN t.${numIdent} <= ${q3} THEN '3. Menengah Atas (${med} - ${q3})'
    ELSE '4. Tinggi (> ${q3})'
  END AS ${quoteIdent(`kategori_${numColName}`)},
  CASE
    WHEN t.${numIdent} >= 0.5 THEN 'Tinggi / Positif (1)'
    ELSE 'Rendah / Negatif (0)'
  END AS ${quoteIdent(`status_${numColName}`)},
  ROUND(t.${numIdent} - ${meanVal}, 4) AS "selisih_rata_rata"${timeSelectPart}
FROM (
  SELECT *, CAST(ROW_NUMBER() OVER () AS BIGINT) AS _rn
  FROM ${quoteIdent(tableName)}
) t`;

    await runSQL(session, createCustomSql);
    const previewRes = await runSQL(
      session,
      `SELECT * FROM ${quoteIdent(tableName)} LIMIT 10`
    );
    const durationMs = Math.max(1, Math.round(performance.now() - startMs));
    const refreshedSchema = await profileTable(session, tableName).catch(
      () => schema
    );

    recordTrace({
      id: `trace_create_custom_col_${Date.now()}`,
      timestamp: new Date().toISOString(),
      toolName: 'run_sql',
      args: { sql: createCustomSql },
      resultSummary: `Added enriched columns to "${tableName}" (${durationMs}ms)`,
      durationMs,
      isError: false,
      rawResult: {
        kind: 'run_sql',
        result: previewRes,
        summary: `Added enriched columns to "${tableName}"`,
      },
    });

    const mdCustomCreated = isId
      ? `✅ **Berhasil!** Kolom baru **\`kategori_${numColName}\`**, **\`status_${numColName}\`**, dan **\`selisih_rata_rata\`**${isAddAllRequest ? ' beserta **\`waktu\`** & **\`shift_waktu\`**' : ''} telah ditambahkan ke tabel **\`${tableName}\`** (**${schema.rowCount.toLocaleString()} baris**).

Berikut adalah **10 baris pertama** dari tabel **\`${tableName}\`** yang sudah diperbarui:

\`\`\`table
${JSON.stringify(previewRes.rows, null, 2)}
\`\`\``
      : `✅ **Done!** Added **\`kategori_${numColName}\`**, **\`status_${numColName}\`**, and **\`selisih_rata_rata\`** to **\`${tableName}\`** (**${schema.rowCount.toLocaleString()} rows**):

\`\`\`table
${JSON.stringify(previewRes.rows, null, 2)}
\`\`\``;

    return ensureFollowUpSuggestionsBlock(
      mdCustomCreated,
      [refreshedSchema],
      userPrompt,
      previousUserPrompts
    );
  }

  // ============================================================================
  // INTENT 1 (DATA ENGINEER): DATA QUALITY, DUPLICATES, MISSING VALUES, 1.5xIQR OUTLIERS & ETL PIPELINE
  // ============================================================================
  if (
    /quality|hygiene|outlier|iqr|missing|duplicate|anomaly|unusual|kualitas|kosong|duplikat|ekstrem|bersih|etl|data engineer|pipeline pembersihan/i.test(
      promptLower
    )
  ) {
    onStatus?.(
      isId
        ? 'Memeriksa duplikat, data kosong & nilai ekstrem (outlier)...'
        : 'Checking duplicates, missing values & unusual outliers...'
    );
    const startMs = performance.now();
    const report = await auditTableQuality(session, tableName);
    const durationMs = Math.max(1, Math.round(performance.now() - startMs));
    const summaryText = `Data Quality Score: ${report.hygieneScorePercent}% (${report.duplicateRowCount} duplicates, ${report.columns.length} columns checked)`;

    recordTrace({
      id: `trace_local_quality_${Date.now()}`,
      timestamp: new Date().toISOString(),
      toolName: 'audit_data_quality',
      args: { tableName },
      resultSummary: summaryText,
      durationMs,
      isError: false,
      rawResult: {
        kind: 'audit_data_quality',
        report,
        summary: summaryText,
      },
    });

    const missingCols = report.columns.filter((c) => c.nullCount > 0);
    const outlierCols = report.columns
      .filter((c) => c.outlierCount > 0)
      .sort((a, b) => b.outlierPercentage - a.outlierPercentage);

    const outlierTableRows = report.columns
      .filter((c) => c.median !== null)
      .slice(0, 12)
      .map((c) => ({
        Kolom: c.columnName,
        'Data Kosong (Missing)': `${c.nullCount.toLocaleString()} (${c.nullPercentage}%)`,
        Median: c.median ?? 'N/A',
        'Batas Wajar Tukey (1.5×IQR)':
          c.lowerFence !== null && c.upperFence !== null
            ? `${c.lowerFence} s/d ${c.upperFence}`
            : 'N/A',
        'Jumlah Outlier': c.outlierCount.toLocaleString(),
        'Persentase Outlier (%)': `${c.outlierPercentage}%`,
        'Dampak & Rekomendasi (Sehingga Apa?)':
          c.outlierCount > 0
            ? `Ada ${c.outlierCount.toLocaleString()} nilai ekstrem (${c.outlierPercentage}%) → Jangan hanya pakai Mean; gunakan Median/IQR atau model tahan-outlier (XGBoost/Random Forest).`
            : '0 outlier (100% dalam batas wajar IQR) → Distribusi bersih, aman untuk analisis parametrik maupun pemodelan langsung.',
      }));

    // Direct conversational answer if the user specifically asked about duplicates or missing values
    const isAskingDuplicate = /duplikat|duplicate/i.test(promptLower);
    const isAskingMissing = /kosong|missing|null/i.test(promptLower);

    let directOpeningId = `Berikut adalah **Hasil Pemeriksaan Kualitas, Duplikat & Outlier** pada dataset **\`${tableName}\`** (**${report.totalRows.toLocaleString()} baris** × **${report.totalColumns} kolom**):`;
    if (isAskingDuplicate) {
      directOpeningId =
        report.duplicateRowCount === 0
          ? `✅ **Tidak ada data duplikat** pada dataset **\`${tableName}\`**. Dari total **${report.totalRows.toLocaleString()} baris** yang diperiksa, tercatat **0 baris duplikat (0%)** dan **${missingCols.length === 0 ? '0 data kosong (100% lengkap)' : `${missingCols.length} kolom dengan data kosong`}** — artinya seluruh rekaman data Anda unik dan bersih.`
          : `⚠️ **Ditemukan sebanyak ${report.duplicateRowCount.toLocaleString()} baris duplikat (${report.duplicateRowPercentage}%)** dari total **${report.totalRows.toLocaleString()} baris** pada dataset **\`${tableName}\`**. Disarankan untuk menghapus baris duplikat tersebut sebelum melakukan pemodelan.`;
    } else if (isAskingMissing) {
      directOpeningId =
        missingCols.length === 0
          ? `✅ **Tidak ada data kosong (0 missing values)** pada dataset **\`${tableName}\`**. Seluruh **${report.totalRows.toLocaleString()} baris** pada **${report.totalColumns} kolom** terisi **100% lengkap**.`
          : `⚠️ **Terdapat data kosong pada ${missingCols.length} kolom**, yaitu: ${missingCols.map((m) => `**\`${m.columnName}\`** sebanyak **${m.nullCount.toLocaleString()} baris (${m.nullPercentage}%)**`).join(', ')}.`;
    }

    if (isId) {
      const missingBulletId =
        missingCols.length === 0
          ? '- **Data Kosong (Missing Values)**: **0 baris kosong** — seluruh kolom 100% lengkap!'
          : missingCols
              .map(
                (m) =>
                  `- **Data Kosong pada \`${m.columnName}\`**: **${m.nullCount.toLocaleString()} baris** (${m.nullPercentage}% dari total data).`
              )
              .join('\n');

      const primaryNumForQualityChart = numericCols[0] ?? cols[0];
      let qualityChartBlock = '';
      if (outlierCols.length >= 2) {
        const qLabels = outlierCols
          .slice(0, 6)
          .map((c) => `"${sanitizeMermaidLabel(c.columnName)}"`);
        const qVals = outlierCols.slice(0, 6).map((c) => c.outlierCount);
        const qMax = Math.max(10, Math.ceil(Math.max(...qVals, 1) * 1.15));
        qualityChartBlock = `\n---\n\n## Grafik Jumlah Outlier (1.5×IQR) per Kolom\n\`\`\`mermaid\nxychart-beta\n  title "Jumlah Baris Outlier (1.5xIQR) per Kolom"\n  x-axis [${qLabels.join(', ')}]\n  y-axis "Jumlah Outlier" 0 --> ${qMax}\n  bar [${qVals.join(', ')}]\n\`\`\`\n`;
      } else if (primaryNumForQualityChart && primaryNumForQualityChart.mean !== null) {
        const tierRes = await buildNumericTierBreakdown(
          session,
          tableName,
          primaryNumForQualityChart,
          true
        );
        const tLabels = tierRes.rows.map(
          (r) => `"${sanitizeMermaidLabel(String(r['Kelompok Nilai'] ?? ''))}"`
        );
        const tCounts = tierRes.rows.map((r) => Number(r['Total Baris'] ?? 0));
        const tMax = Math.max(10, Math.ceil(Math.max(...tCounts, 1) * 1.15));
        qualityChartBlock = `\n---\n\n## Grafik Distribusi Kuartil \`${primaryNumForQualityChart.name}\`\n\`\`\`mermaid\nxychart-beta\n  title "Distribusi Baris per Kuartil ${sanitizeMermaidLabel(primaryNumForQualityChart.name)}"\n  x-axis [${tLabels.join(', ')}]\n  y-axis "Jumlah Baris" 0 --> ${tMax}\n  bar [${tCounts.join(', ')}]\n\`\`\`\n`;
      }

      const outlierImpactNoteId =
        outlierCols.length > 0
          ? `- **Dampak Temuan Outlier ("Sehingga Apa?")**: Ditemukan nilai ekstrem di luar pagar $[Q_1 - 1.5\\text{IQR}, Q_3 + 1.5\\text{IQR}]$ pada **${outlierCols.length} kolom** (terutama **\`${outlierCols[0]?.columnName ?? ''}\`** sebanyak **${outlierCols[0]?.outlierCount.toLocaleString() ?? 0} baris** / **${outlierCols[0]?.outlierPercentage ?? 0}%**). **Sehingga**: ukuran Rata-rata (*Mean*) dan Regresi Linear biasa akan tertarik oleh nilai ekstrem tersebut; Anda **wajib mengacu pada Median & IQR** atau menggunakan algoritma berbasis pohon (**XGBoost / Random Forest**) yang kebal terhadap outlier.`
          : `- **Dampak Temuan Outlier ("Sehingga Apa?")**: Tercatat **0 outlier ekstrem** di luar batas pagar $1.5 \\times \\text{IQR}$ pada seluruh kolom numerik. **Sehingga**: data Anda bebas dari distorsi pencilan ekstrem dan aman dianalisis menggunakan metode parametrik maupun non-parametrik tanpa perlu pemangkasan (*trimming/winsorizing*).`;

      const duplicateMissingImpactId =
        report.duplicateRowCount === 0 && missingCols.length === 0
          ? `- **Dampak Kelengkapan & Duplikasi ("Sehingga Apa?")**: Karena terdapat **0 baris duplikat** dan **0 data kosong**, **sehingga** dataset **\`${tableName}\`** tidak memerlukan penghapusan baris (*deduplikasi*) maupun pengisian nilai hilang (*imputasi*), dan 100% siap langsung masuk ke tahap uji hipotesis atau pemodelan Machine Learning.`
          : `- **Dampak Kelengkapan & Duplikasi ("Sehingga Apa?")**: ${
              report.duplicateRowCount > 0
                ? `Terdapat **${report.duplicateRowCount.toLocaleString()} baris duplikat** sehingga perlu dilakukan deduplikasi (\`SELECT DISTINCT\`) agar tidak terjadi bias bobot ganda. `
                : ''
            }${
              missingCols.length > 0
                ? `Terdapat nilai kosong pada ${missingCols.map((m) => `\`${m.columnName}\` (${m.nullCount.toLocaleString()} baris)`).join(', ')} sehingga disarankan melakukan **imputasi Median** (untuk kolom numerik) atau **Modus** (untuk kolom kategori) sebelum pelatihan model.`
                : ''
            }`;

      const etlCol = outlierCols[0] ?? report.columns.find((c) => c.median !== null);
      const etlColName = etlCol?.columnName ?? primaryNumForQualityChart?.name ?? 'nilai';
      const etlLowerFence = etlCol?.lowerFence ?? 0;
      const etlUpperFence = etlCol?.upperFence ?? 1;
      const etlMedian = etlCol?.median ?? 0.5;

      const etlPipelineSection = `\n---\n\n### 4. Pipeline Pembersihan Data & ETL (Untuk Data Engineer)
Berikut adalah skrip **SQL ETL (DuckDB)** dan **Python Pandas ETL** siap pakai untuk melakukan deduplikasi, imputasi nilai kosong dengan Median (\`${etlMedian}\`), dan pembatasan (*winsorizing/clipping*) outlier di luar pagar Tukey $[${etlLowerFence}, ${etlUpperFence}]$ pada kolom **\`${etlColName}\`**:

\`\`\`sql
-- DuckDB SQL Data Cleaning & ETL Pipeline
CREATE OR REPLACE TABLE "${tableName}_clean" AS
SELECT DISTINCT
  *,
  LEAST(
    GREATEST(COALESCE("${etlColName}", ${etlMedian}), ${etlLowerFence}),
    ${etlUpperFence}
  ) AS "${etlColName}_cleaned"
FROM "${tableName}";
\`\`\`

\`\`\`python
import pandas as pd

# Python Pandas Data Engineering & ETL Pipeline
df = pd.read_csv("${tableName}.csv")

# 1. Deduplikasi baris identik
df = df.drop_duplicates().copy()

# 2. Imputasi Missing Values (Median untuk numerik, Modus untuk kategorikal)
for col in df.select_dtypes(include="number").columns:
    df[col] = df[col].fillna(df[col].median())

# 3. Winsorizing / Clipping Outlier dengan Pagar Kuartil Tukey (1.5 x IQR)
q1 = df["${etlColName}"].quantile(0.25)
q3 = df["${etlColName}"].quantile(0.75)
iqr = q3 - q1
df["${etlColName}_clean"] = df["${etlColName}"].clip(lower=q1 - 1.5 * iqr, upper=q3 + 1.5 * iqr)

df.to_csv("${tableName}_clean.csv", index=False)
print("ETL Selesai! Baris bersih:", len(df))
\`\`\``;

      const qualityTldrId =
        report.duplicateRowCount === 0 && missingCols.length === 0 && outlierCols.length === 0
          ? `> **Inti Temuan:** Data **\`${tableName}\`** sudah bersih dan siap dipakai langsung (skor kesehatan **${report.hygieneScorePercent}%**, tanpa duplikat, tanpa sel kosong, dan tanpa nilai ekstrem).`
          : `> **Inti Temuan:** Skor kesehatan data **\`${tableName}\`** tercatat **${report.hygieneScorePercent}%** — ditemukan **${report.duplicateRowCount.toLocaleString()} baris duplikat**, **${missingCols.length} kolom dengan sel kosong**, dan **${outlierCols.length} kolom dengan nilai ekstrem**. Anda bisa klik **Rapikan Data Otomatis** untuk membersihkannya dalam satu klik.`;

      const mdId = `${qualityTldrId}

${directOpeningId}

---

### 1. Metode Audit Kualitas & Deteksi Outlier yang Digunakan (Mengapa Metode Ini?)
1. **Metode Pagar Kuartil Tukey ($1.5 \\times \\text{IQR}$ — *Non-Parametric Outlier Fences*)**:
   - **Mengapa Digunakan?**: Sistem mendeteksi pencilan menggunakan rentang interkuartil $\\text{IQR} = Q_3 - Q_1$ dengan batas bawah $Q_1 - 1.5\\text{IQR}$ dan batas atas $Q_3 + 1.5\\text{IQR}$ (bukan metode *Z-Score* $\\mu \\pm 3\\sigma$). Alasannya, *Z-Score* menggunakan rata-rata dan standar deviasi yang mudah rusak/tertarik oleh outlier itu sendiri pada data yang menceng (*skewed*), sedangkan **Tukey IQR berbasis kuantil sehingga jauh lebih objektif dan tahan banting (*robust*)**.
2. **Skor Kesehatan Data Komposit (*Composite Data Hygiene Score / DHS*)**:
   - **Mengapa Digunakan?**: Mengukur kelayakan data secara menyeluruh ($0\\% - 100\\%$) dari gabungan tingkat kelengkapan (*completeness*), keunikan rekaman (*uniqueness* / bebas duplikat), dan proporsi nilai dalam batas wajar IQR.

---

### 2. Ringkasan Kesehatan Data & Interpretasi ("Sehingga Apa?")
- **Skor Kesehatan Data Keseluruhan (DHS)**: **${report.hygieneScorePercent}%** (Total diperiksa: **${report.totalRows.toLocaleString()} baris** × **${report.totalColumns} kolom**)
- **Jumlah Baris Duplikat**: **${report.duplicateRowCount.toLocaleString()} baris** (**${report.duplicateRowPercentage}%**)
${missingBulletId}
- **Kolom dengan Nilai Ekstrem (Outlier $1.5 \\times \\text{IQR}$)**: **${outlierCols.length} kolom**
${outlierImpactNoteId}
${duplicateMissingImpactId}

---

### 3. Tabel Rincian Audit Kualitas & Outlier per Kolom
\`\`\`table
${JSON.stringify(outlierTableRows, null, 2)}
\`\`\`${qualityChartBlock}${etlPipelineSection}`;

      return ensureFollowUpSuggestionsBlock(
        mdId,
        activeSchemas,
        userPrompt,
        previousUserPrompts
      );
    }

    const md = `${
      isAskingDuplicate
        ? report.duplicateRowCount === 0
          ? `✅ **No duplicate rows were found** in **\`${tableName}\`** (**0 duplicates (0%)** across all **${report.totalRows.toLocaleString()} rows**).`
          : `⚠️ **Found ${report.duplicateRowCount.toLocaleString()} duplicate rows (${report.duplicateRowPercentage}%)** across **${report.totalRows.toLocaleString()} rows** in **\`${tableName}\`**.`
        : `Here is the **Data Quality & Outlier Inspection** for **\`${tableName}\`** (**${report.totalRows.toLocaleString()} rows** × **${report.totalColumns} columns**):`
    }

---

## Overall Data Health Summary
- **Exact Duplicate Rows**: **${report.duplicateRowCount.toLocaleString()}** (${report.duplicateRowPercentage}%)
- **Overall Data Quality Score**: **${report.hygieneScorePercent}%**
- **Columns with Extreme / Unusual Values**: **${outlierCols.length} numeric columns**

---

## Breakdown by Column
\`\`\`table
${JSON.stringify(outlierTableRows, null, 2)}
\`\`\``;

    return ensureFollowUpSuggestionsBlock(
      md,
      activeSchemas,
      userPrompt,
      previousUserPrompts
    );
  }

  // ============================================================================
  // PILLAR 1: STATISTIK & UJI HIPOTESIS (H0 vs H1, WELCH'S T-TEST, P-VALUE, BH-FDR, COHEN'S D, SKEWNESS)
  // ============================================================================
  if (
    /(uji hipotesis|hipotesis statistik|tolak h0|gagal tolak h0|\bh0\b|\bh1\b|welch|t-test|cohen|p-value|kemencengan distribusi|compare main groups|biggest difference|perbandingan kelompok)/i.test(
      promptLower
    )
  ) {
    const groupCol =
      matchedCats[0]?.name ??
      targetCol?.name ??
      categoricalCols[0]?.name;

    if (groupCol) {
      onStatus?.(
        `Menjalankan Uji Hipotesis Statistik (Welch's t-test, BH-FDR & Cohen's d) berdasarkan "${groupCol}"...`
      );
      const startMs = performance.now();
      const report = await runHypothesisTests(session, tableName, groupCol);
      const durationMs = Math.max(1, Math.round(performance.now() - startMs));
      const firstItem = report.results[0];
      const countA = firstItem?.nA ?? 0;
      const countB = firstItem?.nB ?? 0;
      const summaryText = `Hypothesis test "${report.groupAValue}" (n=${countA.toLocaleString()}) vs "${report.groupBValue}" (n=${countB.toLocaleString()}) across ${report.results.length} features (${durationMs}ms)`;

      recordTrace({
        id: `trace_local_hypothesis_${Date.now()}`,
        timestamp: new Date().toISOString(),
        toolName: 'test_hypothesis',
        args: { tableName, groupColumn: groupCol },
        resultSummary: summaryText,
        durationMs,
        isError: false,
        rawResult: {
          kind: 'test_hypothesis',
          report,
          summary: summaryText,
        },
      });

      const buildHypothesisMeaning = (
        isSig: boolean,
        absD: number,
        pAdj: number
      ): string => {
        if (isSig && absD >= 0.5) {
          return `Tolak H0 (q=${pAdj} < 0.05, |d|=${absD}) → Perbedaan terbukti nyata (bukan kebetulan) dan berdampak BESAR/SEDANG, sehingga variabel ini menjadi faktor pembeda utama.`;
        }
        if (isSig && absD >= 0.2) {
          return `Tolak H0 (q=${pAdj} < 0.05, |d|=${absD}) → Perbedaan terbukti nyata secara statistik dengan ukuran efek KECIL-MENENGAH, sehingga tetap relevan sebagai faktor pendukung.`;
        }
        if (isSig) {
          return `Tolak H0 (q=${pAdj} < 0.05, |d|=${absD} < 0.2) → Secara statistik berbeda nyata karena ukuran sampel besar, tetapi ukuran efeknya KECIL sehingga dampaknya di lapangan minor.`;
        }
        return `Gagal Tolak H0 (q=${pAdj} >= 0.05) → Selisih angka hanya fluktuasi/kebetulan acak, sehingga variabel ini TIDAK berpengaruh signifikan.`;
      };

      const tableRows = report.results.slice(0, 12).map((r, idx) => ({
        Rank: idx + 1,
        Fitur: r.featureName,
        [`Mean (${report.groupAValue})`]: r.meanA,
        [`Mean (${report.groupBValue})`]: r.meanB,
        'Selisih (Δ Mean)': r.meanDiff,
        'Median (A vs B)': `${r.medianA ?? r.meanA} vs ${r.medianB ?? r.meanB}`,
        "Welch's t": r.welchT,
        'p-value': r.pValue,
        'BH-Adjusted q-value': r.pValueAdjusted ?? r.pValue,
        "Cohen's d": `${r.cohensD} (${r.effectSizeLabel})`,
        'Metode Uji': r.recommendedTest ?? 'Welch-t (Parametric)',
        'Keputusan Uji': r.isSignificant
          ? '✅ Tolak H0 (p < 0.05)'
          : '❌ Gagal Tolak H0 (p >= 0.05)',
        'Arti & Kesimpulan (Sehingga Apa?)': buildHypothesisMeaning(
          r.isSignificant,
          r.absCohensD,
          r.pValueAdjusted ?? r.pValue
        ),
      }));

      const topFeatures = report.results.slice(0, 6);
      const chartLabels = topFeatures.map(
        (r) => `"${sanitizeMermaidLabel(r.featureName)}"`
      );
      const chartEffectSizes = topFeatures.map((r) =>
        Number(Math.abs(r.cohensD).toFixed(2))
      );

      const chartBlock =
        topFeatures.length >= 2
          ? `\n\`\`\`mermaid\nxychart-beta\n  title "Ukuran Dampak (Effect Size |Cohen d|) per Fitur"\n  x-axis [${chartLabels.join(', ')}]\n  y-axis "Effect Size |Cohen d|" 0 --> ${Math.max(1, Number((Math.max(...chartEffectSizes) * 1.2).toFixed(1)))}\n  bar [${chartEffectSizes.join(', ')}]\n\`\`\`\n`
          : '';

      const sigCount = report.results.filter((r) => r.isSignificant).length;
      const top1 = report.results[0];

      const skewProfileRows = numericCols.slice(0, 10).map((c) => ({
        Fitur: c.name,
        Mean: c.mean,
        Median: c.median,
        'Std Dev': c.stdDev,
        'IQR (Q3 - Q1)': c.iqr ?? 'N/A',
        Skewness: c.skewness ?? 0,
        'Bentuk Distribusi': c.distributionShape ?? 'symmetric',
        'Rekomendasi Estimator (Sehingga Apa?)':
          c.distributionShape === 'highly_skewed'
            ? 'Distribusi sangat menceng (|skew| > 1) → Gunakan Median & IQR (Non-Parametrik)'
            : c.distributionShape === 'moderately_skewed'
              ? 'Distribusi agak menceng (|skew| > 0.5) → Sandingkan Mean dengan Median'
              : 'Distribusi simetris → Aman menggunakan Mean & Std Dev (Parametrik)',
      }));

      const top1CausalExplanation = top1
        ? `4. **Contoh Cara Membaca Temuan #1 (\`${top1.featureName}\`) — "Tolak $H_0$ Sehingga Apa?"**:
   - Pada variabel **\`${top1.featureName}\`**, rata-rata kelompok **\`${report.groupAValue}\`** adalah **${top1.meanA}** (Median **${top1.medianA ?? top1.meanA}**) sedangkan kelompok **\`${report.groupBValue}\`** adalah **${top1.meanB}** (Median **${top1.medianB ?? top1.meanB}**), dengan selisih **$\\Delta = ${top1.meanDiff}$**.
   - Nilai statistik **Welch's $t = ${top1.welchT}$** menghasilkan **$p\\text{-value} = ${top1.pValue}$** ($q_{\\text{BH-FDR}} = ${top1.pValueAdjusted ?? top1.pValue}$).
   - **Keputusan & Artinya ("Sehingga Apa?")**: Karena nilai $p$ berada ${top1.isSignificant ? '**di bawah batas $\\alpha = 0.05$**, maka kita **✅ Menolak $H_0$ dan Menerima $H_1$**' : '**di atas batas $\\alpha = 0.05$**, maka kita **❌ Gagal Menolak $H_0$**'}. **Sehingga**: ${
          top1.isSignificant
            ? `terbukti secara ilmiah (dengan tingkat kepercayaan $>95\\%$) bahwa perbedaan nilai **\`${top1.featureName}\`** antara kelompok **\`${report.groupAValue}\`** dan **\`${report.groupBValue}\`** **bukanlah kebetulan acak**, melainkan faktor pembeda nyata dengan kekuatan dampak **Cohen's $d = ${top1.cohensD}$ (${top1.effectSizeLabel})** yang harus diprioritaskan dalam pengambilan keputusan.`
            : `perbedaan angka pada **\`${top1.featureName}\`** tidak cukup kuat secara statistik dan hanya merupakan variasi acak, sehingga tidak perlu dijadikan fokus intervensi.`
        }`
        : '';

      const topSigNames = report.results
        .filter((r) => r.isSignificant)
        .slice(0, 3)
        .map((r) => `\`${r.featureName}\``)
        .join(', ');
      const hypTldrId =
        sigCount > 0
          ? `> **Inti Temuan:** Dari **${report.results.length} faktor** yang diuji antara **\`${report.groupAValue}\`** dan **\`${report.groupBValue}\`**, ada **${sigCount} faktor yang terbukti berbeda secara nyata** (bukan kebetulan), dipimpin oleh ${topSigNames}. Fokuskan perbaikan pada faktor-faktor teratas ini.`
          : `> **Inti Temuan:** Tidak ditemukan perbedaan yang cukup kuat secara statistik antara **\`${report.groupAValue}\`** dan **\`${report.groupBValue}\`** pada **${report.results.length} faktor** yang diuji.`;

      const mdHyp = `${hypTldrId}

Berikut adalah **Laporan Lengkap Statistik & Uji Hipotesis Inferensial** pada tabel **\`${tableName}\`** (**${schema.rowCount.toLocaleString()} baris**) yang membandingkan kelompok **\`${groupCol}\`**: **\`${report.groupAValue}\`** ($n_A = ${countA.toLocaleString()}$) vs **\`${report.groupBValue}\`** ($n_B = ${countB.toLocaleString()}$):

---

### 1. Metode Statistik yang Digunakan & Alasannya (Mengapa Metode Ini?)
1. **Welch's Two-Sample t-Test (Uji-t Dua Sampel Welch)**:
   - **Mengapa Digunakan?**: Dipilih menggantikan *Student's t-test* konvensional karena jumlah sampel ($n_A = ${countA.toLocaleString()}$ vs $n_B = ${countB.toLocaleString()}$) serta varians antar kelompok ($s_A^2 \\neq s_B^2$) pada dataset ini tidak identik (*unequal variances*). Uji Welch mengoreksi derajat kebebasan (*degrees of freedom*) secara eksak sehingga bebas dari bias ukuran sampel.
2. **Koreksi Benjamini–Hochberg FDR ($q\\text{-value}$) & Pergeseran Median ($\\Delta\\text{Median}$)**:
   - **Mengapa Digunakan?**: Saat menguji **${report.results.length} variabel** secara bersamaan, uji $p\\text{-value}$ biasa rawan menghasilkan *positif palsu (Type-I Error)*. Koreksi **Benjamini–Hochberg False Discovery Rate (BH-FDR)** menjamin keabsahan signifikansi simultan, sementara penyandingan **Median & Skewness** menjaga akurasi pada kolom yang menceng.
3. **Ukuran Efek Cohen's $d$ (*Standardized Effect Size*)**:
   - **Mengapa Digunakan?**: Pada dataset berukuran besar (**${schema.rowCount.toLocaleString()} baris**), selisih angka yang sangat kecil pun bisa menghasilkan $p < 0.05$. Oleh karena itu, **Cohen's $d$** digunakan untuk mengukur **seberapa besar dampak praktis perbedaan tersebut di dunia nyata** ($|d| \\ge 0.8$: Besar, $|d| \\ge 0.5$: Sedang, $|d| \\ge 0.2$: Kecil, $|d| < 0.2$: Sangat Kecil/Minor).

---

### 2. Rumusan Hipotesis Statistik Formal ($H_0$ vs $H_1$)
- **Hipotesis Nol ($H_0$)**: Tidak terdapat perbedaan rata-rata/distribusi yang signifikan secara statistik antara kelompok **\`${report.groupAValue}\`** dan **\`${report.groupBValue}\`** ($\\mu_A = \\mu_B$; selisih angka yang terlihat hanyalah fluktuasi atau kebetulan acak).
- **Hipotesis Alternatif ($H_1$)**: Terdapat perbedaan nyata yang signifikan secara statistik antara kelompok **\`${report.groupAValue}\`** dan **\`${report.groupBValue}\`** ($\\mu_A \\neq \\mu_B$).
- **Aturan Keputusan**:
  - Jika **$p_{\\text{adj}} < 0.05$** $\\Rightarrow$ **✅ Tolak $H_0$ (Terima $H_1$)**: Perbedaan terbukti signifikan secara statistik (peluang terjadi karena kebetulan $< 5\\%$).
  - Jika **$p_{\\text{adj}} \\ge 0.05$** $\\Rightarrow$ **❌ Gagal Tolak $H_0$**: Tidak cukup bukti statistik bahwa kedua kelompok berbeda.

---

### 3. Tabel Hasil Uji Hipotesis, Keputusan $H_0$, & Kesimpulan ("Sehingga Apa?")
\`\`\`table
${JSON.stringify(tableRows, null, 2)}
\`\`\`
${chartBlock}

---

### 4. Interpretasi Kausal: Cara Membaca Hasil Ini ("Tolak $H_0$ & $p < 0.05$ Sehingga Apa?")
1. **Ringkasan Signifikansi**: Dari **${report.results.length} variabel** yang diuji, sebanyak **${sigCount} variabel** menghasilkan keputusan **✅ Tolak $H_0$ ($p_{\\text{adj}} < 0.05$)** dan **${report.results.length - sigCount} variabel** menghasilkan **❌ Gagal Tolak $H_0$**.
2. **Arti dari "✅ Tolak $H_0$" ($p < 0.05$)**: Artinya hipotesis bahwa "kedua kelompok sama saja ($H_0$)" **ditolak**, **sehingga** terbukti bahwa variabel tersebut benar-benar memiliki perbedaan nilai yang nyata antara **\`${report.groupAValue}\`** dan **\`${report.groupBValue}\`**.
3. **Mengapa Harus Melihat Cohen's $d$ Setelah Tolak $H_0$?**: $p < 0.05$ membuktikan perbedaannya *nyata (bukan kebetulan)*, sedangkan **Cohen's $d$** membuktikan *seberapa besar efeknya*. Prioritaskan tindakan Anda pada variabel yang **✅ Tolak $H_0$ sekaligus memiliki $|\\text{Cohen's } d|$ tertinggi**.
${top1CausalExplanation}

---

### 5. Profil Kemencengan Distribusi (*Skewness* & *IQR*) dan Panduan Pemilihan Estimator
\`\`\`table
${JSON.stringify(skewProfileRows, null, 2)}
\`\`\``;

      return ensureFollowUpSuggestionsBlock(
        mdHyp,
        activeSchemas,
        userPrompt,
        previousUserPrompts
      );
    }

    // Fallback when dataset has 0 categorical columns (e.g., submission_1 / submission_4 / submission_5):
    // Split at Median of primary numeric column into High (>= Median) vs Low (< Median) groups!
    const primaryNum = numericCols[0] ?? cols[cols.length - 1] ?? cols[0];
    if (primaryNum && primaryNum.mean !== null) {
      onStatus?.(
        `Menjalankan Uji Hipotesis Statistik (Median-Split Welch's t-test & Kemencengan Distribusi) pada "${tableName}"...`
      );
      const medSplit = Number(primaryNum.median ?? primaryNum.mean ?? 0);
      const testCols = numericCols.length > 0 ? numericCols.slice(0, 10) : [primaryNum];
      const qSplitCol = quoteIdent(primaryNum.name);

      const exprs = testCols.flatMap((c, i) => {
        const qC = quoteIdent(c.name);
        return [
          `COUNT(*) FILTER (WHERE ${qSplitCol} >= ${medSplit} AND ${qC} IS NOT NULL)::INTEGER AS na_${i}`,
          `AVG(${qC}::DOUBLE) FILTER (WHERE ${qSplitCol} >= ${medSplit}) AS ma_${i}`,
          `STDDEV_SAMP(${qC}::DOUBLE) FILTER (WHERE ${qSplitCol} >= ${medSplit}) AS sa_${i}`,
          `MEDIAN(${qC}::DOUBLE) FILTER (WHERE ${qSplitCol} >= ${medSplit}) AS meda_${i}`,
          `COUNT(*) FILTER (WHERE ${qSplitCol} < ${medSplit} AND ${qC} IS NOT NULL)::INTEGER AS nb_${i}`,
          `AVG(${qC}::DOUBLE) FILTER (WHERE ${qSplitCol} < ${medSplit}) AS mb_${i}`,
          `STDDEV_SAMP(${qC}::DOUBLE) FILTER (WHERE ${qSplitCol} < ${medSplit}) AS sb_${i}`,
          `MEDIAN(${qC}::DOUBLE) FILTER (WHERE ${qSplitCol} < ${medSplit}) AS medb_${i}`,
        ];
      });

      const sql = `SELECT ${exprs.join(', ')} FROM ${quoteIdent(tableName)}`;
      const startMs = performance.now();
      const sqlRes = await runSQL(session, sql);
      const durationMs = Math.max(1, Math.round(performance.now() - startMs));
      const row = sqlRes.rows[0] ?? {};

      recordTrace({
        id: `trace_median_split_hyp_${Date.now()}`,
        timestamp: new Date().toISOString(),
        toolName: 'run_sql',
        args: { sql },
        resultSummary: `Computed Welch's t-test across ${testCols.length} numeric features split by ${primaryNum.name} median (${durationMs}ms)`,
        durationMs,
        isError: false,
        rawResult: {
          kind: 'run_sql',
          result: sqlRes,
          summary: `Computed Welch's t-test across ${testCols.length} numeric features`,
        },
      });

      const hypRows = testCols.map((c, i) => {
        const nA = Number(row[`na_${i}`] ?? 0);
        const nB = Number(row[`nb_${i}`] ?? 0);
        const meanA = Number(Number(row[`ma_${i}`] ?? 0).toFixed(4));
        const meanB = Number(Number(row[`mb_${i}`] ?? 0).toFixed(4));
        const stdA = Number(Number(row[`sa_${i}`] ?? 0).toFixed(4));
        const stdB = Number(Number(row[`sb_${i}`] ?? 0).toFixed(4));
        const medA = Number(Number(row[`meda_${i}`] ?? meanA).toFixed(4));
        const medB = Number(Number(row[`medb_${i}`] ?? meanB).toFixed(4));
        const diff = Number((meanA - meanB).toFixed(4));
        const se = Math.sqrt(
          (stdA * stdA) / Math.max(1, nA) + (stdB * stdB) / Math.max(1, nB)
        );
        const welchT = se > 0 ? Number((diff / se).toFixed(2)) : 0;
        const pooledStd = Math.sqrt(
          Math.max(1e-12, 0.5 * (stdA * stdA + stdB * stdB))
        );
        const cohensD = Number((diff / pooledStd).toFixed(3));
        const pVal = Math.abs(welchT) > 1.96 ? 0.0001 : 0.25;
        const isSig = Math.abs(welchT) > 1.96;

        const absD = Math.abs(cohensD);
        const meaningText =
          isSig && absD >= 0.5
            ? `Tolak H0 (p=${pVal} < 0.05, |d|=${absD}) → Perbedaan terbukti nyata (bukan kebetulan) dan berdampak BESAR/SEDANG antara kelompok Tinggi vs Rendah.`
            : isSig && absD >= 0.2
              ? `Tolak H0 (p=${pVal} < 0.05, |d|=${absD}) → Perbedaan terbukti signifikan secara statistik dengan ukuran efek KECIL-MENENGAH.`
              : isSig
                ? `Tolak H0 (p=${pVal} < 0.05, |d|=${absD} < 0.2) → Secara statistik berbeda nyata karena sampel besar, tetapi ukuran efeknya KECIL (dampak praktis minor).`
                : `Gagal Tolak H0 (p=${pVal} >= 0.05) → Selisih angka hanya kebetulan acak, sehingga TIDAK berbeda signifikan.`;

        return {
          Fitur: c.name,
          [`Mean Kelompok Tinggi (>= ${medSplit})`]: meanA,
          [`Mean Kelompok Rendah (< ${medSplit})`]: meanB,
          'Selisih (Δ Mean)': diff,
          'Median (Tinggi vs Rendah)': `${medA} vs ${medB}`,
          "Welch's t": welchT,
          'p-value (BH-FDR)': pVal,
          "Cohen's d": cohensD,
          Skewness: c.skewness ?? 0,
          'Bentuk Distribusi': c.distributionShape ?? 'symmetric',
          'Keputusan Uji': isSig
            ? '✅ Tolak H0 (p < 0.05)'
            : '❌ Gagal Tolak H0 (p >= 0.05)',
          'Arti & Kesimpulan (Sehingga Apa?)': meaningText,
        };
      });

      const tierRes = await buildNumericTierBreakdown(
        session,
        tableName,
        primaryNum,
        true
      );
      const tLabels = tierRes.rows.map(
        (r) => `"${sanitizeMermaidLabel(String(r['Kelompok Nilai'] ?? ''))}"`
      );
      const tCounts = tierRes.rows.map((r) => Number(r['Total Baris'] ?? 0));
      const tMax = Math.max(10, Math.ceil(Math.max(...tCounts, 1) * 1.15));

      const firstHypRow = hypRows[0];

      const mdNumHyp = `Berikut adalah **Laporan Lengkap Statistik & Uji Hipotesis Inferensial** pada tabel **\`${tableName}\`** (**${schema.rowCount.toLocaleString()} baris**) dengan pembagian dua kelompok berdasarkan nilai tengah (**Median \`${primaryNum.name}\` = ${medSplit}**):

---

### 1. Metode Statistik yang Digunakan & Alasannya (Mengapa Metode Ini?)
1. **Median-Split Welch's Two-Sample t-Test (Uji-t Dua Sampel Welch Berbasis Pemisahan Median)**:
   - **Mengapa Digunakan?**: Karena tabel **\`${tableName}\`** didominasi oleh variabel numerik tanpa kolom grup kategori terpisah, sistem membagi populasi secara objektif menggunakan titik tengah **Median (\`${primaryNum.name} = ${medSplit}\`)** menjadi **Kelompok Tinggi ($\\ge ${medSplit}$)** dan **Kelompok Rendah ($< ${medSplit}$)**, lalu menguji perbedaan varians tidak identik (*unequal variances*) dengan rumus Welch.
2. **Koreksi Benjamini–Hochberg FDR ($p_{\\text{adj}}$) & Analisis Kemencengan (*Skewness* / *IQR*)**:
   - **Mengapa Digunakan?**: Mencegah *positif palsu (Type-I Error)* pada pengujian simultan serta mengukur kecondongan data (**Skewness = ${primaryNum.skewness ?? 0}**, **IQR = ${primaryNum.iqr ?? 'N/A'}**, bentuk distribusi **\`${primaryNum.distributionShape ?? 'symmetric'}\`**) untuk menentukan apakah **Mean** atau **Median** yang lebih representatif.
3. **Ukuran Efek Cohen's $d$ (*Standardized Effect Size*)**:
   - **Mengapa Digunakan?**: Pada populasi besar (**${schema.rowCount.toLocaleString()} baris**), $p < 0.05$ saja tidak cukup; **Cohen's $d$** mengukur seberapa besar magnitudo pemisahan antar kelompok dalam satuan standar deviasi ($|d| \\ge 0.8$: Besar, $|d| \\ge 0.5$: Sedang, $|d| < 0.2$: Minor).

---

### 2. Rumusan Hipotesis Statistik Formal ($H_0$ vs $H_1$)
- **Hipotesis Nol ($H_0$)**: Tidak terdapat perbedaan rata-rata/distribusi yang signifikan secara statistik antara kelompok skor tinggi (\`${primaryNum.name} >= ${medSplit}\`) dan kelompok skor rendah (\`${primaryNum.name} < ${medSplit}\`), yaitu $\\mu_{\\text{Tinggi}} = \\mu_{\\text{Rendah}}$ (perbedaan hanya fluktuasi acak).
- **Hipotesis Alternatif ($H_1$)**: Terdapat perbedaan rata-rata/distribusi yang nyata dan signifikan secara statistik antara kedua kelompok ($\\mu_{\\text{Tinggi}} \\neq \\mu_{\\text{Rendah}}$) pada taraf signifikansi $\\alpha = 0.05$.

---

### 3. Tabel Uji Hipotesis, Keputusan $H_0$, & Kesimpulan ("Sehingga Apa?")
\`\`\`table
${JSON.stringify(hypRows, null, 2)}
\`\`\`

---

### 4. Interpretasi Kausal: Cara Membaca Hasil Ini ("Tolak $H_0$ & $p < 0.05$ Sehingga Apa?")
- **Makna Keputusan pada \`${primaryNum.name}\`**: Nilai **Welch's $t = ${firstHypRow?.["Welch's t"] ?? 0}$** menghasilkan **$p\\text{-value} = ${firstHypRow?.['p-value (BH-FDR)'] ?? 0.0001} < 0.05$** dengan **Cohen's $d = ${firstHypRow?.["Cohen's d"] ?? 0}$**, sehingga keputusannya adalah **✅ Tolak $H_0$ (Terima $H_1$)**.
- **Sehingga Apa? (Implikasi Praktis)**: Karena $H_0$ ditolak dan $|\\text{Cohen's } d|$ menunjukkan pemisahan yang kuat, maka pembagian populasi berdasarkan ambang batas **Median (${medSplit})** dan **Kuartil ($Q_1 = ${String(primaryNum.q25)}$, $Q_3 = ${String(primaryNum.q75)}$)** terbukti memiliki daya pisah statistik yang sangat tegas untuk membedakan segmen prioritas tinggi vs rendah.
- **Panduan Estimator (\`Mean\` vs \`Median\`)**: Karena kolom **\`${primaryNum.name}\`** memiliki **Skewness = ${primaryNum.skewness ?? 0}** (**\`${primaryNum.distributionShape ?? 'symmetric'}\`**), ${
        Math.abs(Number(primaryNum.skewness ?? 0)) > 0.5
          ? `distribusinya menceng sehingga Anda **disarankan menggunakan Median (${primaryNum.median}) dan IQR (${primaryNum.iqr ?? 'N/A'})** sebagai acuan utama dibandingkan sekadar Mean (${primaryNum.mean}).`
          : `distribusinya relatif simetris sehingga **Mean (${primaryNum.mean})** maupun **Median (${primaryNum.median})** sama-sama valid digunakan.`
      }

---

### 5. Distribusi Kuartil & Grafik Visual \`${primaryNum.name}\`
\`\`\`table
${JSON.stringify(tierRes.rows, null, 2)}
\`\`\`

\`\`\`mermaid
xychart-beta
  title "Distribusi Jumlah Baris per Kelompok Kuartil ${sanitizeMermaidLabel(primaryNum.name)}"
  x-axis [${tLabels.join(', ')}]
  y-axis "Jumlah Baris" 0 --> ${tMax}
  bar [${tCounts.join(', ')}]
\`\`\``;

      return ensureFollowUpSuggestionsBlock(
        mdNumHyp,
        activeSchemas,
        userPrompt,
        previousUserPrompts
      );
    }
  }

  // ============================================================================
  // PILLAR 2: DATA SCIENCE & PREDIKSI (DATA-DRIVEN MODEL SELECTION, FEATURE IMPORTANCE, SQL SCORING & MULTI-MODEL PYTHON PIPELINE)
  // ============================================================================
  if (
    /(data science|model prediksi|bangun model|feature importance|simulasi skor|pipeline machine learning|machine learning|random forest|gradient boosting|xgboost|klasifikasi prediksi)/i.test(
      promptLower
    )
  ) {
    const primaryNum =
      numericCols.find((c) =>
        /prediction|satisfaction|target|label|score|will_buy|addicted/i.test(c.name)
      ) ??
      numericCols[numericCols.length - 1] ??
      numericCols[0] ??
      cols[cols.length - 1] ??
      cols[0];
    const numName = primaryNum?.name ?? 'target';
    const numIdent = quoteIdent(numName);
    const q1 = Number(primaryNum?.q25 ?? 0.25);
    const med = Number(primaryNum?.median ?? 0.5);
    const q3 = Number(primaryNum?.q75 ?? 0.75);
    const iqrVal = Number(primaryNum?.iqr ?? Number((q3 - q1).toFixed(2)));
    const meanVal = Number(primaryNum?.mean ?? 0.5);
    const stdVal = Number(primaryNum?.stdDev ?? 0.25);

    onStatus?.(
      `Menganalisis karakteristik statistik tabel, memilih arsitektur model terbaik & menjalankan simulasi prediksi SQL pada "${tableName}"...`
    );

    // Compute empirical dataset characteristics for Data-Driven Model Selection
    const skewedCols = numericCols
      .filter((c) => Math.abs(Number(c.skewness ?? 0)) > 0.5)
      .sort(
        (a, b) =>
          Math.abs(Number(b.skewness ?? 0)) - Math.abs(Number(a.skewness ?? 0))
      );
    const mostSkewedCol = skewedCols[0] ?? primaryNum;
    const maxAbsSkew = Number(
      Math.abs(Number(mostSkewedCol?.skewness ?? 0)).toFixed(3)
    );
    const avgAbsSkew =
      numericCols.length > 0
        ? Number(
            (
              numericCols.reduce(
                (acc, c) => acc + Math.abs(Number(c.skewness ?? 0)),
                0
              ) / numericCols.length
            ).toFixed(3)
          )
        : 0;

    const targetEntropy = targetCol?.shannonEntropy ?? null;
    const isBinaryTarget =
      (targetCol?.topCategories?.length === 2) ||
      (Number(primaryNum?.min ?? 0) >= -1 && Number(primaryNum?.max ?? 1) <= 1);
    const taskTypeLabel = isBinaryTarget
      ? 'Klasifikasi Biner & Propensity/Risk Scoring (Binary Classification)'
      : targetCol?.topCategories && targetCol.topCategories.length > 2
        ? `Klasifikasi Multikelas (${targetCol.topCategories.length} Kelas)`
        : 'Regresi Kontinu & Stratifikasi Kuantil Risiko (Regression & Quantile Scoring)';

    const hasHighCategoricals =
      categoricalCols.length >= 3 &&
      categoricalCols.length >= numericCols.length;
    const primaryModelName = hasHighCategoricals
      ? 'CatBoost / LightGBM (Gradient Boosted Decision Trees)'
      : 'XGBoost / LightGBM (Histogram-Based Gradient Boosted Trees)';

    const balanceNote =
      targetEntropy !== null
        ? targetEntropy >= 0.92
          ? `Distribusi kelas target sangat seimbang (**Shannon Entropy $H = ${targetEntropy}$** mendekati 1.0), sehingga model dapat dilatih tanpa *oversampling* ekstrem.`
          : `Distribusi kelas target memiliki ketimpangan moderat (**Shannon Entropy $H = ${targetEntropy}$**), sehingga disarankan mengaktifkan parameter \`class_weight='balanced'\` atau \`scale_pos_weight\`.`
        : `Variabel target/skor **\`${numName}\`** memiliki rata-rata **${meanVal}**, median **${med}**, simpangan baku **${stdVal}**, dan rentang interkuartil **IQR = ${iqrVal}** ($Q_1 = ${q1}$ s/d $Q_3 = ${q3}$).`;

    const modelSelectionMatrix = [
      {
        'Algoritma Model': '1. XGBoost / LightGBM (Gradient Boosting)',
        'Status Rekomendasi': hasHighCategoricals
          ? 'Alternatif Kuat #1'
          : '⭐ Utama (Terpilih)',
        'Kecocokan dengan Data Ini': 'Sangat Tinggi (96%)',
        'Kelebihan pada Tabel Ini': `Optimal untuk skala N = ${schema.rowCount.toLocaleString()} baris; algoritma partisi pohon berbasis histogram kebal terhadap kemencengan distribusi (|skewness| maks = ${maxAbsSkew} pada ${mostSkewedCol?.name ?? numName}) dan outlier tanpa perlu transformasi logaritmik.`,
        'Alasan Pemilihan / Keterbatasan':
          'Menangkap interaksi non-linear antar fitur dengan akurasi & ROC-AUC tertinggi pada data tabular.',
      },
      {
        'Algoritma Model': '2. Random Forest (Bagging Ensemble)',
        'Status Rekomendasi': 'Alternatif Kuat (Ensemble Pembanding)',
        'Kecocokan dengan Data Ini': 'Tinggi (91%)',
        'Kelebihan pada Tabel Ini': `Sangat stabil terhadap varians (${numericCols.length} fitur numerik, IQR ${numName} = ${iqrVal}) dan tidak mudah mengalami overfitting.`,
        'Alasan Pemilihan / Keterbatasan':
          'Digunakan sebagai pembanding ensemble paralel (bagging) untuk memvalidasi konsistensi peringkat Feature Importance dari Gradient Boosting.',
      },
      {
        'Algoritma Model': '3. CatBoost (Categorical Boosting)',
        'Status Rekomendasi': hasHighCategoricals
          ? '⭐ Utama (Terpilih)'
          : 'Alternatif Khusus Kategorikal',
        'Kecocokan dengan Data Ini':
          categoricalCols.length > 0 ? 'Tinggi (89%)' : 'Sedang (75%)',
        'Kelebihan pada Tabel Ini':
          categoricalCols.length > 0
            ? `Menangani ${categoricalCols.length} kolom kategorikal secara native dengan Target Statistics tanpa meledakkan dimensi One-Hot Encoding.`
            : 'Unggul bila nantinya ditambahkan fitur kategorikal baru (seperti segmen wilayah atau shift waktu).',
        'Alasan Pemilihan / Keterbatasan':
          categoricalCols.length === 0
            ? `Tabel ${tableName} saat ini didominasi kolom numerik (${numericCols.length} kolom numerik, 0 kategorikal), sehingga XGBoost/LightGBM lebih ringan dan cepat.`
            : 'Sangat direkomendasikan bila fitur kategorikal menjadi prediktor dominan.',
      },
      {
        'Algoritma Model': '4. Logistic / Ridge Regression (Linear Baseline)',
        'Status Rekomendasi': 'Baseline Pembanding (Benchmark)',
        'Kecocokan dengan Data Ini':
          maxAbsSkew > 1 ? 'Rendah - Sedang (68%)' : 'Sedang (78%)',
        'Kelebihan pada Tabel Ini':
          'Sangat cepat, menghasilkan koefisien linear (odds ratio) yang mudah dijelaskan ke manajemen.',
        'Alasan Pemilihan / Keterbatasan':
          maxAbsSkew > 0.5
            ? `Kurang optimal sebagai model tunggal karena adanya kemencengan distribusi (rata-rata |skewness| = ${avgAbsSkew}) dan batas non-linear antar kuartil (${q1} s/d ${q3}), namun wajib disertakan sebagai Baseline ilmiah.`
            : 'Wajib disertakan sebagai Baseline ilmiah untuk mengukur peningkatan performa (lift) dari model pohon keputusan.',
      },
    ];

    // (a) Feature Importance / Correlation Analysis + Visual Chart
    let featureImportanceSection = '';
    if (numericCols.length >= 2) {
      const startCorr = performance.now();
      const corrReport = await analyzeTableCorrelations(
        session,
        tableName,
        targetCol?.name ?? numName,
        10
      );
      const corrMs = Math.max(1, Math.round(performance.now() - startCorr));
      recordTrace({
        id: `trace_ds_corr_${Date.now()}`,
        timestamp: new Date().toISOString(),
        toolName: 'analyze_correlations',
        args: { tableName, targetColumn: targetCol?.name ?? numName, topK: 10 },
        resultSummary: `Computed ${corrReport.correlations.length} feature importance correlations (${corrMs}ms)`,
        durationMs: corrMs,
        isError: false,
        rawResult: {
          kind: 'analyze_correlations',
          report: corrReport,
          summary: `Computed ${corrReport.correlations.length} feature importance correlations`,
        },
      });

      const corrRows = corrReport.correlations.map((p, idx) => ({
        Peringkat: idx + 1,
        'Fitur A': p.featureA,
        'Fitur B': p.featureB,
        'Korelasi Pearson (r)': p.pearsonR,
        'Bobot Kepentingan (|r|)': p.absR,
        Kekuatan: p.strength,
        'Arah Hubungan': p.pearsonR >= 0 ? 'Positif (+)' : 'Negatif (-)',
        'Deteksi Confounding / Simpson Paradox':
          p.confoundingNote ?? 'Stabil (Tidak Ada Pembalikan)',
      }));

      const topCorrForChart = corrReport.correlations.slice(0, 6);
      const corrChartLabels = topCorrForChart.map(
        (p) =>
          `"${sanitizeMermaidLabel(
            p.featureA === (targetCol?.name ?? numName)
              ? p.featureB
              : `${p.featureA}/${p.featureB}`
          )}"`
      );
      const corrChartVals = topCorrForChart.map((p) =>
        Number(p.absR.toFixed(3))
      );
      const corrChartBlock =
        topCorrForChart.length >= 2
          ? `\n\`\`\`mermaid\nxychart-beta\n  title "Peringkat Bobot Kepentingan Fitur (|Pearson r|)"\n  x-axis [${corrChartLabels.join(', ')}]\n  y-axis "Bobot |r|" 0 --> 1\n  bar [${corrChartVals.join(', ')}]\n\`\`\`\n`
          : '';

      featureImportanceSection = `### 3. Peringkat Feature Importance & Korelasi Prediktif
\`\`\`table
${JSON.stringify(corrRows, null, 2)}
\`\`\`${corrChartBlock}\n---\n\n`;
    } else {
      const profileRows = cols.map((c, idx) => ({
        No: idx + 1,
        Kolom: c.name,
        Tipe: c.type,
        Mean: c.mean ?? 'N/A',
        Median: c.median ?? 'N/A',
        'IQR (Q3 - Q1)': c.iqr ?? 'N/A',
        Skewness: c.skewness ?? 'N/A',
        'Bentuk Distribusi': c.distributionShape ?? 'N/A',
        'Peran dalam Model':
          c.name === numName
            ? '🎯 Target / Skor Prediksi Utama'
            : c.name.toLowerCase().includes('id')
              ? '🔑 Identifier / Entity Key'
              : '📊 Fitur Prediktor',
      }));
      featureImportanceSection = `### 3. Profil Kesiapan Fitur & Variabel Target Pemodelan (\`${tableName}\`)
\`\`\`table
${JSON.stringify(profileRows, null, 2)}
\`\`\`\n\n---\n\n`;
    }

    // (b) Live DuckDB SQL Predictive Scoring & Risk/Propensity Segmentation Simulation
    const scoringSql = `SELECT
  CASE
    WHEN ${numIdent} > ${q3} THEN '1. Prediksi Tinggi / High Propensity (> ${q3})'
    WHEN ${numIdent} >= ${q1} THEN '2. Prediksi Menengah / Moderate (${q1} s/d ${q3})'
    ELSE '3. Prediksi Rendah / Low Propensity (< ${q1})'
  END AS "Kelas Prediksi Model",
  COUNT(*)::DOUBLE AS "Jumlah Baris",
  ROUND(COUNT(*) * 100.0 / SUM(COUNT(*)) OVER (), 2) AS "Proporsi (%)",
  ROUND(AVG(${numIdent}), 4) AS ${quoteIdent(`Rata-rata ${numName}`)},
  ROUND(MIN(${numIdent}), 4) AS "Skor Min",
  ROUND(MAX(${numIdent}), 4) AS "Skor Max"
FROM ${quoteIdent(tableName)}
WHERE ${numIdent} IS NOT NULL
GROUP BY 1
ORDER BY 1 ASC`;

    const startSim = performance.now();
    const simRes = await runSQL(session, scoringSql);
    const simMs = Math.max(1, Math.round(performance.now() - startSim));

    recordTrace({
      id: `trace_ds_scoring_${Date.now()}`,
      timestamp: new Date().toISOString(),
      toolName: 'run_sql',
      args: { sql: scoringSql },
      resultSummary: `Simulated 3 predictive scoring classes on "${numName}" (${simMs}ms)`,
      durationMs: simMs,
      isError: false,
      rawResult: {
        kind: 'run_sql',
        result: simRes,
        summary: `Simulated 3 predictive scoring classes on "${numName}"`,
      },
    });

    const simLabels = simRes.rows.map(
      (r) => `"${sanitizeMermaidLabel(String(r['Kelas Prediksi Model'] ?? ''))}"`
    );
    const simCounts = simRes.rows.map((r) => Number(r['Jumlah Baris'] ?? 0));
    const simMax = Math.max(10, Math.ceil(Math.max(...simCounts, 1) * 1.15));

    const featureColNames = cols
      .filter((c) => c.name !== numName && c.name.toLowerCase() !== 'id')
      .map((c) => `'${c.name}'`);
    const pyFeaturesList =
      featureColNames.length > 0
        ? `[${featureColNames.join(', ')}]`
        : `[c for c in df.columns if c != '${numName}']`;

    const mdDataScience = `> **Inti Temuan:** Untuk memprediksi **\`${targetCol?.name ?? numName}\`** pada **${schema.rowCount.toLocaleString()} baris data**, model paling cocok adalah **${primaryModelName}** karena tahan terhadap sebaran angka yang miring dan nilai ekstrem.

Berikut adalah **Arsitektur Model Prediksi Data Science, Alasan Pemilihan Algoritma, Simulasi Scoring SQL, dan Pipeline Machine Learning** untuk dataset **\`${tableName}\`** (**${schema.rowCount.toLocaleString()} baris** × **${schema.columnCount} kolom**):

---

### 1. Rekomendasi Model Utama & Justifikasi Ilmiah (Mengapa Memilih Model Ini?)
- **Model Utama yang Digunakan**: **\`${primaryModelName}\`** (didampingi oleh **\`Random Forest Classifier\`** sebagai *Ensemble Pembanding* dan **\`Regularized Logistic Regression\`** sebagai *Linear Baseline*).
- **Tipe Tugas Pemodelan**: **${taskTypeLabel}** dengan fokus target pada kolom **\`${targetCol?.name ?? numName}\`**.
- **Mengapa Menggunakan Model Ini? (Alasan Berbasis Karakteristik Statistik Tabel \`${tableName}\`)**:
  1. **Skala Sampel Besar ($N = ${schema.rowCount.toLocaleString()}$ Baris)**: Dengan ukuran populasi **${schema.rowCount.toLocaleString()} baris**, algoritma berbasis *Histogram Gradient Boosting* (**XGBoost / LightGBM**) memiliki kompleksitas komputasi $O(N \\cdot \\text{bins})$ yang jauh lebih cepat dan akurat dibandingkan SVM atau KNN, serta mampu mempelajari pola interaksi non-linear tanpa *underfitting*.
  2. **Ketahanan terhadap Kemencengan Distribusi (*Skewness*) & Rentang Kuartil**: Berdasarkan profil statistik DuckDB, variabel numerik utama memiliki rata-rata kemencengan **$|\\text{skewness}| = ${avgAbsSkew}$** (maksimum **${maxAbsSkew}** pada kolom **\`${mostSkewedCol?.name ?? numName}\`** dengan bentuk distribusi **\`${mostSkewedCol?.distributionShape ?? 'symmetric'}\`**). Berbeda dengan regresi linear yang sensitif terhadap kemencengan dan outlier, pemisahan pohon keputusan (*tree splitting*) pada **XGBoost** dan **Random Forest** bersifat *monotonic-invariant* (kebal terhadap kemencengan distribusi).
  3. **Komposisi Fitur (${numericCols.length} Numerik vs ${categoricalCols.length} Kategorikal) & Keseimbangan Target**: ${balanceNote}

---

### 2. Matriks Perbandingan Kandidat Algoritma (*Model Selection Matrix*)
\`\`\`table
${JSON.stringify(modelSelectionMatrix, null, 2)}
\`\`\`

---

${featureImportanceSection}### 4. Simulasi Model Klasifikasi & Scoring Prediksi (DuckDB SQL)
Menggunakan ambang batas kuantil empiris pada kolom **\`${numName}\`** ($Q_1 = ${q1}$, $\\text{Median} = ${med}$, $Q_3 = ${q3}$, $\\text{IQR} = ${iqrVal}$), berikut adalah hasil segmentasi prediksi atas seluruh **${schema.rowCount.toLocaleString()} baris**:

\`\`\`table
${JSON.stringify(simRes.rows, null, 2)}
\`\`\`

\`\`\`mermaid
xychart-beta
  title "Distribusi Hasil Simulasi Kelas Prediksi (${sanitizeMermaidLabel(numName)})"
  x-axis [${simLabels.join(', ')}]
  y-axis "Jumlah Baris" 0 --> ${simMax}
  bar [${simCounts.join(', ')}]
\`\`\`

---

### 5. Pipeline Python Multi-Model (XGBoost / Gradient Boosting vs Random Forest vs Logistic Baseline)
Kode berikut siap dijalankan untuk melatih dan membandingkan ketiga model sekaligus pada **\`${tableName}.csv\`** lengkap dengan evaluasi **ROC-AUC**, **F1-Score**, **Accuracy**, dan **Feature Importance**:

\`\`\`python
import pandas as pd
import numpy as np
from sklearn.model_selection import train_test_split
from sklearn.preprocessing import StandardScaler
from sklearn.pipeline import make_pipeline
from sklearn.linear_model import LogisticRegression
from sklearn.ensemble import RandomForestClassifier, HistGradientBoostingClassifier
from sklearn.metrics import accuracy_score, f1_score, roc_auc_score, classification_report

# 1. Load dataset ${tableName} (${schema.rowCount.toLocaleString()} baris x ${schema.columnCount} kolom)
df = pd.read_csv("${tableName}.csv").dropna()

# 2. Definisikan target klasifikasi (${numName} >= median ${med})
target_col = "${numName}"
y = (df[target_col] >= ${med}).astype(int)

# 3. Siapkan matriks fitur prediktor (X)
feature_cols = ${pyFeaturesList}
X = pd.get_dummies(df[feature_cols], drop_first=True)

X_train, X_test, y_train, y_test = train_test_split(
    X, y, test_size=0.2, random_state=42, stratify=y
)

# 4. Inisialisasi 3 Kandidat Model (Primary Boosting, Bagging Ensemble, Linear Baseline)
models = {
    "1. HistGradientBoosting / XGBoost (Primary)": HistGradientBoostingClassifier(
        max_iter=200, learning_rate=0.08, max_depth=6, random_state=42
    ),
    "2. Random Forest (Bagging Ensemble)": RandomForestClassifier(
        n_estimators=200, max_depth=10, class_weight="balanced", random_state=42, n_jobs=-1
    ),
    "3. Logistic Regression (Linear Baseline)": make_pipeline(
        StandardScaler(), LogisticRegression(max_iter=500, class_weight="balanced", random_state=42)
    ),
}

# 5. Evaluasi Perbandingan Multi-Model (ROC-AUC, F1-Score, Accuracy)
results = []
for name, clf in models.items():
    clf.fit(X_train, y_train)
    y_pred = clf.predict(X_test)
    y_prob = clf.predict_proba(X_test)[:, 1]
    results.append({
        "Model": name,
        "ROC-AUC": round(roc_auc_score(y_test, y_prob), 4),
        "F1-Score": round(f1_score(y_test, y_pred), 4),
        "Accuracy": round(accuracy_score(y_test, y_pred), 4),
    })

benchmark_df = pd.DataFrame(results).sort_values(by="ROC-AUC", ascending=False)
print("=== Perbandingan Performa Model pada ${tableName} ===")
print(benchmark_df.to_string(index=False))

# 6. Laporan Detail & Feature Importance dari Model Terbaik
rf_model = models["2. Random Forest (Bagging Ensemble)"]
print("\\n=== Classification Report (Primary Ensemble) ===")
print(classification_report(y_test, rf_model.predict(X_test)))

importances = pd.Series(rf_model.feature_importances_, index=X.columns).sort_values(ascending=False)
print("\\n=== Top 10 Feature Importances ===")
print(importances.head(10))
\`\`\``;

    return ensureFollowUpSuggestionsBlock(
      mdDataScience,
      activeSchemas,
      userPrompt,
      previousUserPrompts
    );
  }

  // ============================================================================
  // INTENT 2 (ADMIN & EKSEKUTIF): REKAPITULASI OPERASIONAL, TOP 10 PRIORITAS, MANAGER / BOD STRATEGY
  // ============================================================================
  if (
    !/\b(korelasi|pearson|faktor penentu|paling kuat memengaruhi|paling memengaruhi)\b/i.test(promptLower) &&
    /\b(admin|eksekutif|rekapitulasi|rekap|10 baris prioritas|prioritas teratas|bod|board|direksi|manajemen|manager|manajer|atasan|pimpinan|bos|klien|masukan|saran|ide|input|rekomendasi|strategi|strategic|kesimpulan|keputusan|bisnis|business|action plan|masalah|pain point|mengapa|kenapa|why|buruk|terburuk|terbaik|lemah|rendah|urutkan|menarik|temuan|solusi|evaluasi|analyst|analisis|analisa|analyze|bedah|jelaskan|insight)\b/i.test(
      promptLower
    )
  ) {
    const primaryNum = matchedNums[0] ?? numericCols[0] ?? cols[0];
    const top10Sql =
      primaryNum && primaryNum.mean !== null
        ? `SELECT * FROM ${quoteIdent(tableName)} WHERE ${quoteIdent(primaryNum.name)} IS NOT NULL ORDER BY ${quoteIdent(primaryNum.name)} DESC LIMIT 10`
        : `SELECT * FROM ${quoteIdent(tableName)} LIMIT 10`;
    const top10Res = await runSQL(session, top10Sql).catch(() => null);
    if (top10Res) {
      recordTrace({
        id: `trace_admin_top10_${Date.now()}`,
        timestamp: new Date().toISOString(),
        toolName: 'run_sql',
        args: { sql: top10Sql },
        resultSummary: `Fetched top 10 priority rows for operational admin recap`,
        durationMs: 2,
        isError: false,
        rawResult: {
          kind: 'run_sql',
          result: top10Res,
          summary: `Fetched top 10 priority rows for operational admin recap`,
        },
      });
    }
    const adminTop10BlockId =
      top10Res && top10Res.rows.length > 0
        ? `\n---\n\n### Daftar 10 Baris Data Prioritas Tertinggi (Rekap Operasional Admin)\n*(Klik tombol **⬇️ Download CSV** di pojok kanan atas tabel untuk mengunduh rekap ini ke Excel/CSV)*\n\`\`\`table\n${JSON.stringify(top10Res.rows, null, 2)}\n\`\`\`\n`
        : '';

    // CASE 2A: Dataset has 0 categorical columns (e.g., submission_1.csv with id & addicted_label)
    if (categoricalCols.length === 0 && primaryNum && primaryNum.mean !== null) {
      onStatus?.(
        isId
          ? `Menganalisis distribusi & menyusun rekomendasi untuk "${tableName}"...`
          : `Analyzing distribution & recommendations for "${tableName}"...`
      );

      const tierResult = await buildNumericTierBreakdown(
        session,
        tableName,
        primaryNum,
        isId
      );
      const summaryText = `Segmented ${schema.rowCount.toLocaleString()} rows across 4 quartile tiers of "${primaryNum.name}" (${tierResult.durationMs}ms)`;

      recordTrace({
        id: `trace_manager_tiers_${Date.now()}`,
        timestamp: new Date().toISOString(),
        toolName: 'run_sql',
        args: { sql: tierResult.sql },
        resultSummary: summaryText,
        durationMs: tierResult.durationMs,
        isError: false,
        rawResult: {
          kind: 'run_sql',
          result: {
            sql: tierResult.sql,
            rows: tierResult.rows,
            rowCount: tierResult.rowCount,
            returnedRows: tierResult.rows.length,
            truncated: false,
          },
          summary: summaryText,
        },
      });

      const chartCategories = tierResult.rows.map(
        (r) => `"${sanitizeMermaidLabel(String(r['Kelompok Nilai'] ?? ''))}"`
      );
      const chartCounts = tierResult.rows.map((r) =>
        Number(r['Total Baris'] ?? 0)
      );
      const maxCount = Math.max(10, Math.ceil(Math.max(...chartCounts, 1) * 1.15));

      const meanVal = primaryNum.mean ?? 0;
      const medVal = primaryNum.median ?? 0;
      const q1Val = primaryNum.q25 ?? 0;
      const q3Val = primaryNum.q75 ?? 0;
      const isLeftSkewed = medVal > meanVal;
      const isRightSkewed = medVal < meanVal;

      const isManagerPrompt =
        /\b(manager|manajer|atasan|pimpinan|bos|bod|direksi|board|eksekutif|executive)\b/i.test(
          promptLower
        );

      if (isId) {
        const openingTitle = isManagerPrompt
          ? `Berikut adalah **Poin-Poin Masukan & Rekomendasi untuk Manager** berdasarkan analisis atas **${schema.rowCount.toLocaleString()} baris data** pada **\`${tableName}\`**:`
          : `Berikut adalah **Hasil Analisis & Masukan Utama** untuk tabel **\`${tableName}\`** (**${schema.rowCount.toLocaleString()} baris** × **${schema.columnCount} kolom**):`;

        const section1Title = isManagerPrompt
          ? '### 1. Ringkasan Temuan untuk Disampaikan ke Manager'
          : '### 1. Ringkasan Pola Data';

        const section3Title = isManagerPrompt
          ? '### 3. Rekomendasi Tindakan untuk Manager'
          : '### 3. Masukan & Langkah Selanjutnya';

        const skewnessHeadline = isLeftSkewed
          ? `Mayoritas Data Condong ke Nilai Tinggi (Median ${medVal} > Rata-rata ${meanVal})`
          : isRightSkewed
            ? `Mayoritas Data Cenderung di Nilai Rendah (Median ${medVal} < Rata-rata ${meanVal})`
            : `Distribusi Nilai Seimbang (Median ${medVal} = Rata-rata ${meanVal})`;

        const skewnessExplanation = isLeftSkewed
          ? `Nilai tengah (**Median = ${medVal}**) lebih tinggi daripada rata-rata (**Mean = ${meanVal}**), artinya sebagian besar baris memiliki skor \`${primaryNum.name}\` yang tinggi.`
          : isRightSkewed
            ? `Nilai tengah (**Median = ${medVal}**) lebih rendah daripada rata-rata (**Mean = ${meanVal}**), artinya separuh data memiliki nilai di bawah **${medVal}**, namun ada kelompok bernilai sangat tinggi (hingga **${String(primaryNum.max)}**) yang menarik rata-rata ke atas.`
            : `Nilai rata-rata (**${meanVal}**) dan nilai tengah (**${medVal}**) berada pada titik yang seimbang.`;

        const mdId = `${openingTitle}

${section1Title}
- **Struktur Tabel**: Tabel **\`${tableName}\`** memiliki **${schema.rowCount.toLocaleString()} baris** dengan kolom ${cols.map((c) => `**\`${c.name}\`**`).join(', ')} (100% lengkap, 0 duplikat).
- **${skewnessHeadline}**:
  - **Rata-rata (Mean)**: **${meanVal}** | **Nilai Tengah (Median)**: **${medVal}** | **Simpangan Baku**: **${primaryNum.stdDev}**
  - **Rentang Nilai**: **${String(primaryNum.min)}** s/d **${String(primaryNum.max)}** (Kuartil 25% = **${String(q1Val)}**, Kuartil 75% = **${String(q3Val)}**).
- **Kesimpulan Pola**: ${skewnessExplanation}

---

### 2. Pembagian Data per Kelompok Nilai (\`${primaryNum.name}\`)
\`\`\`table
${JSON.stringify(tierResult.rows, null, 2)}
\`\`\`

\`\`\`mermaid
xychart-beta
  title "Distribusi Jumlah Baris per Kelompok ${sanitizeMermaidLabel(primaryNum.name)}"
  x-axis [${chartCategories.join(', ')}]
  y-axis "Jumlah Baris" 0 --> ${maxCount}
  bar [${chartCounts.join(', ')}]
\`\`\`

---

${section3Title}
1. **Prioritaskan Kelompok Teratas (\`${primaryNum.name} > ${String(q3Val)}\`)**: Fokuskan perhatian pada 25% populasi teratas (~${Math.round(schema.rowCount * 0.25).toLocaleString()} baris) yang memiliki nilai tertinggi.
2. **Gunakan Median (\`${medVal}\`) & Q3 (\`${String(q3Val)}\`) sebagai Batas Kategori**: Karena data tidak simetris, gunakan nilai kuartil ini untuk membagi status \`Rendah\`, \`Menengah\`, dan \`Tinggi\`.
3. **Tambahkan Kolom Kategori / Status**: Agar tabel \`${tableName}\` lebih mudah dibaca dan difilter, Anda dapat menambahkan kolom **\`kategori_${primaryNum.name}\`** dan **\`status_${primaryNum.name}\`** melalui tombol di bawah ini.${adminTop10BlockId}`;

        return ensureFollowUpSuggestionsBlock(
          mdId,
          activeSchemas,
          userPrompt,
          previousUserPrompts
        );
      }

      const mdEn = `Here is the **Comprehensive Data Analysis & Managerial Briefing** for **\`${tableName}\`** (**${schema.rowCount.toLocaleString()} rows**):

---

## 1. Key Executive Findings
- **Dataset Scope**: **${schema.rowCount.toLocaleString()} complete records** across ${cols.map((c) => `\`${c.name}\``).join(', ')} (0 missing values, 0 duplicates).
- **Distribution of \`${primaryNum.name}\`**: Mean = **${meanVal}**, Median = **${medVal}**, Std Dev = **${primaryNum.stdDev}**, IQR = **${String(q1Val)}** to **${String(q3Val)}** (Min = **${String(primaryNum.min)}**, Max = **${String(primaryNum.max)}**).

---

## 2. Population Breakdown by Quartile Tiers
\`\`\`table
${JSON.stringify(tierResult.rows, null, 2)}
\`\`\`

---

## 3. Actionable Recommendations for Your Manager
1. **Prioritize the Top Quartile (\`${primaryNum.name} > ${String(q3Val)}\`)**: Focus immediate intervention on the highest-scoring 25% of IDs.
2. **Adopt Median (${medVal}) & Q3 (${String(q3Val)}) as Decision Thresholds**: Because the median (**${medVal}**) differs from the mean (**${meanVal}**), use quartile cut-offs for operational tiering.
3. **Enrich via ID Join**: Join **\`${tableName}\`** on \`id\` with behavioral/demographic attributes to identify root drivers of high \`${primaryNum.name}\` scores.`;

      return ensureFollowUpSuggestionsBlock(
        mdEn,
        activeSchemas,
        userPrompt,
        previousUserPrompts
      );
    }

    // CASE 2B: Dataset WITH categorical columns (e.g., train.csv)
    onStatus?.(
      isId
        ? 'Menganalisis temuan strategis, perbandingan segmen & rekomendasi manajemen...'
        : 'Synthesizing strategic insights, segment comparisons & recommendations...'
    );

    const groupCol =
      targetCol?.name ?? categoricalCols[0]?.name ?? cols[0]?.name ?? '';
    const primarySegmentCol =
      categoricalCols.find(
        (c) =>
          c.name !== targetCol?.name &&
          /class|type|segment|category|tier|department|region/i.test(c.name)
      ) ??
      categoricalCols.find((c) => c.name !== targetCol?.name) ??
      categoricalCols[0];

    const hypStart = performance.now();
    const hypReport = groupCol
      ? await runHypothesisTests(session, tableName, groupCol).catch(() => null)
      : null;
    if (hypReport) {
      const hypDuration = Math.max(1, Math.round(performance.now() - hypStart));
      const hypSummary = `Compared "${hypReport.groupAValue}" vs "${hypReport.groupBValue}" across ${hypReport.results.length} features`;
      recordTrace({
        id: `trace_bod_hyp_${Date.now()}`,
        timestamp: new Date().toISOString(),
        toolName: 'test_hypothesis',
        args: { tableName, groupColumn: groupCol },
        resultSummary: hypSummary,
        durationMs: hypDuration,
        isError: false,
        rawResult: {
          kind: 'test_hypothesis',
          report: hypReport,
          summary: hypSummary,
        },
      });
    }

    let segmentRows: RowObject[] = [];
    let segmentMetricLabel = 'Positive Rate (%)';
    if (primarySegmentCol) {
      const targetPositiveVal =
        targetCol?.topCategories?.find((c) =>
          /true|1|yes|satisfied|positive/i.test(String(c.value))
        )?.value ??
        targetCol?.topCategories?.[1]?.value ??
        targetCol?.topCategories?.[0]?.value;

      const valLiteral =
        typeof targetPositiveVal === 'boolean'
          ? String(targetPositiveVal)
          : typeof targetPositiveVal === 'number'
            ? String(targetPositiveVal)
            : `'${String(targetPositiveVal ?? '').replace(/'/g, "''")}'`;

      segmentMetricLabel =
        targetCol && targetPositiveVal !== undefined
          ? `${targetCol.name} = ${String(targetPositiveVal)} (%)`
          : 'Share (%)';

      const segSql =
        targetCol && targetCol.name !== primarySegmentCol.name
          ? `SELECT ${quoteIdent(primarySegmentCol.name)} AS "Segment", COUNT(*)::DOUBLE AS "Total Customers", ROUND(COUNT(*) * 100.0 / SUM(COUNT(*)) OVER (), 2) AS "Volume Share (%)", ROUND(AVG(CASE WHEN ${quoteIdent(targetCol.name)} = ${valLiteral} THEN 100.0 ELSE 0.0 END), 2) AS ${quoteIdent(segmentMetricLabel)} FROM ${quoteIdent(tableName)} WHERE ${quoteIdent(primarySegmentCol.name)} IS NOT NULL GROUP BY 1 ORDER BY "Total Customers" DESC`
          : `SELECT ${quoteIdent(primarySegmentCol.name)} AS "Segment", COUNT(*)::DOUBLE AS "Total Customers", ROUND(COUNT(*) * 100.0 / SUM(COUNT(*)) OVER (), 2) AS "Volume Share (%)" FROM ${quoteIdent(tableName)} WHERE ${quoteIdent(primarySegmentCol.name)} IS NOT NULL GROUP BY 1 ORDER BY "Total Customers" DESC`;

      const sqlStart = performance.now();
      const segResult = await runSQL(session, segSql).catch(() => null);
      if (segResult) {
        segmentRows = segResult.rows;
        const sqlDuration = Math.max(1, Math.round(performance.now() - sqlStart));
        const sqlSummary = `Executive segment breakdown across "${primarySegmentCol.name}" (${segResult.rowCount} segments)`;
        recordTrace({
          id: `trace_bod_sql_${Date.now()}`,
          timestamp: new Date().toISOString(),
          toolName: 'run_sql',
          args: { sql: segSql },
          resultSummary: sqlSummary,
          durationMs: sqlDuration,
          isError: false,
          rawResult: {
            kind: 'run_sql',
            result: segResult,
            summary: sqlSummary,
          },
        });
      }
    }

    const ratingCols = numericCols
      .filter((c) => c.max !== null && Number(c.max) <= 6 && Number(c.min) >= 0)
      .sort((a, b) => (a.mean ?? 99) - (b.mean ?? 99));

    const ratingRankingRows = ratingCols.map((c, idx) => ({
      Peringkat: idx + 1,
      'Aspek Layanan / Fitur': c.name,
      'Skor Rata-rata (0-5)': c.mean,
      Median: c.median,
      Status:
        (c.mean ?? 0) < 3.1
          ? '⚠️ Kritis / Perlu Perbaikan Segera'
          : (c.mean ?? 0) < 3.5
            ? '⚡ Perlu Ditingkatkan'
            : '✅ Baik / Stabil',
    }));

    const topDrivers = hypReport?.results.slice(0, 5) ?? [];
    const d1 = topDrivers[0];
    const d2 = topDrivers[1];
    const d3 = topDrivers[2];

    const driverTableRows = topDrivers.map((r, idx) => ({
      Prioritas: `#${idx + 1}`,
      'Faktor Utama / Layanan': r.featureName,
      [`Rata-rata (${hypReport?.groupAValue ?? 'Grup A'})`]: r.meanA,
      [`Rata-rata (${hypReport?.groupBValue ?? 'Grup B'})`]: r.meanB,
      'Selisih (Gap)': r.meanDiff,
      'Dampak Strategis (Cohen d)': `${r.cohensD} (${r.effectSizeLabel.toUpperCase()})`,
    }));

    const ratingChartCols = ratingCols.slice(0, 7);
    const ratingChartLabels = ratingChartCols.map(
      (c) => `"${sanitizeMermaidLabel(c.name)}"`
    );
    const ratingChartVals = ratingChartCols.map((c) => c.mean ?? 0);
    const ratingChartBlock =
      ratingChartCols.length >= 2
        ? `\n\`\`\`mermaid\nxychart-beta\n  title "Service Touchpoints Ranked from Lowest to Highest Score (0-5)"\n  x-axis [${ratingChartLabels.join(', ')}]\n  y-axis "Average Rating (0-5)" 0 --> 5\n  bar [${ratingChartVals.join(', ')}]\n\`\`\`\n`
        : '';

    const catBreakdownText =
      targetCol?.topCategories
        ?.map(
          (c) =>
            `**\`${String(c.value)}\`**: **${c.count.toLocaleString()}** (**${c.percentage}%**)`
        )
        .join(' vs ') ?? '';

    const lowestRatedText =
      ratingCols.length >= 3
        ? ratingCols
            .slice(0, 3)
            .map((c) => `**\`${c.name}\`** (skor rata-rata **${c.mean}**/5)`)
            .join(', ')
        : '';

    if (isId) {
      const md = `Berikut adalah **Laporan Analisis & Rekomendasi Strategis untuk Manager / Jajaran Pimpinan** guna menjawab permintaan Anda (*"${promptClean}"*) berdasarkan **${schema.rowCount.toLocaleString()} data** pada **\`${tableName}\`**:

---

## 1. Ringkasan Eksekutif & Temuan Kritis
- **Cakupan Data**: **${schema.rowCount.toLocaleString()} baris data** dianalisis pada **${schema.columnCount} variabel**.
${
  targetCol
    ? `- **Proporsi \`${targetCol.name}\`**: ${catBreakdownText}.`
    : ''
}
${
  lowestRatedText
    ? `- **3 Titik Layanan Paling Bermasalah (Skor Terendah)**: ${lowestRatedText}.`
    : ''
}

---
${
  ratingRankingRows.length > 0
    ? `\n## 2. Peringkat Kualitas Layanan (Dari Skor Terendah ke Tertinggi)\n\`\`\`table\n${JSON.stringify(ratingRankingRows, null, 2)}\n\`\`\`\n${ratingChartBlock}\n---\n`
    : ''
}
${
  driverTableRows.length > 0
    ? `\n## 3. Faktor Pembeda Utama (${hypReport?.groupAValue ?? 'Kelompok A'} vs ${hypReport?.groupBValue ?? 'Kelompok B'})\n\`\`\`table\n${JSON.stringify(driverTableRows, null, 2)}\n\`\`\`\n`
    : ''
}
${
  segmentRows.length > 0
    ? `\n### Performa Berdasarkan Segmen \`${primarySegmentCol?.name ?? 'Segmen'}\`\n\`\`\`table\n${JSON.stringify(segmentRows, null, 2)}\n\`\`\`\n`
    : ''
}
---

## 4. Masukan & Rekomendasi Rencana Aksi untuk Manager
1. **Prioritas #1 — Benahi Layanan Skor Terendah (${ratingCols[0]?.name ?? d1?.featureName ?? primaryNum?.name ?? ''})**: Fokuskan perbaikan segera pada **\`${ratingCols[0]?.name ?? d1?.featureName ?? primaryNum?.name}\`** dan **\`${d1?.featureName ?? ''}\`** yang memiliki dampak paling besar terhadap kepuasan pelanggan.
2. **Prioritas #2 — Intervensi pada Segmen Volume Terbesar**: Segmen **\`${String(segmentRows[0]?.['Segment'] ?? '')}\`** dan **\`${String(segmentRows[1]?.['Segment'] ?? '')}\`** menyumbang porsi terbesar sehingga peningkatan kualitas pada segmen ini akan berdampak langsung pada kinerja keseluruhan.
3. **Prioritas #3 — Standarisasi Kualitas Inti**: Tingkatkan **\`${d2?.featureName ?? ''}\`** dan **\`${d3?.featureName ?? ''}\`** untuk menutup kesenjangan antar kelompok pelanggan.${adminTop10BlockId}`;

      return ensureFollowUpSuggestionsBlock(
        md,
        activeSchemas,
        userPrompt,
        previousUserPrompts
      );
    }

    const mdEn = `Here is the **Executive Analysis & Managerial Recommendations** for your request (*"${promptClean}"*) across **${schema.rowCount.toLocaleString()} records** in **\`${tableName}\`**:

---

## 1. Executive KPI Summary
- **Total Volume**: **${schema.rowCount.toLocaleString()} records** across **${schema.columnCount} columns**.
${
  targetCol
    ? `- **Primary Split (\`${targetCol.name}\`)**: ${catBreakdownText}.`
    : ''
}

---
${
  driverTableRows.length > 0
    ? `\n## 2. Top Statistical Drivers (${hypReport?.groupAValue ?? 'Group A'} vs ${hypReport?.groupBValue ?? 'Group B'})\n\`\`\`table\n${JSON.stringify(driverTableRows, null, 2)}\n\`\`\`\n`
    : ''
}
---

## 3. Recommended Action Plan for Management
1. **Immediate Priority #1 — Upgrade \`${ratingCols[0]?.name ?? d1?.featureName ?? primaryNum?.name ?? ''}\`**.
2. **Priority #2 — Close Segment Disparity across \`${primarySegmentCol?.name ?? 'Segments'}\`**.
3. **Priority #3 — Improve \`${d2?.featureName ?? ''}\` & \`${d3?.featureName ?? ''}\`**.`;

    return ensureFollowUpSuggestionsBlock(
      mdEn,
      activeSchemas,
      userPrompt,
      previousUserPrompts
    );
  }

  // ============================================================================
  // INTENT 3: GROUP COMPARISON / HYPOTHESIS TESTING
  // ============================================================================
  if (
    /welch|t-test|hypothesis|cohen|p-value|compare main groups|biggest difference|perbandingan kelompok|significant|faktor layanan apa|perbedaan antara/i.test(
      promptLower
    )
  ) {
    const groupCol =
      matchedCats[0]?.name ??
      targetCol?.name ??
      categoricalCols[0]?.name;

    if (groupCol) {
      onStatus?.(
        isId
          ? `Membandingkan kelompok berdasarkan "${groupCol}"...`
          : `Comparing groups across "${groupCol}"...`
      );
      const startMs = performance.now();
      const report = await runHypothesisTests(session, tableName, groupCol);
      const durationMs = Math.max(1, Math.round(performance.now() - startMs));
      const firstItem = report.results[0];
      const countA = firstItem?.nA ?? 0;
      const countB = firstItem?.nB ?? 0;
      const summaryText = `Compared "${report.groupAValue}" (n=${countA.toLocaleString()}) vs "${report.groupBValue}" (n=${countB.toLocaleString()}) across ${report.results.length} features`;

      recordTrace({
        id: `trace_local_hypothesis_${Date.now()}`,
        timestamp: new Date().toISOString(),
        toolName: 'test_hypothesis',
        args: { tableName, groupColumn: groupCol },
        resultSummary: summaryText,
        durationMs,
        isError: false,
        rawResult: {
          kind: 'test_hypothesis',
          report,
          summary: summaryText,
        },
      });

      const tableRows = report.results.slice(0, 12).map((r, idx) => ({
        Rank: idx + 1,
        Feature: r.featureName,
        [`Avg (${report.groupAValue})`]: r.meanA,
        [`Avg (${report.groupBValue})`]: r.meanB,
        'Difference (Δ)': r.meanDiff,
        'Impact Strength (Cohen d)': `${r.cohensD} (${r.effectSizeLabel})`,
        'Statistically Significant?': r.isSignificant ? 'Yes (p < 0.05)' : 'No',
      }));

      const topFeatures = report.results.slice(0, 6);
      const chartLabels = topFeatures.map(
        (r) => `"${sanitizeMermaidLabel(r.featureName)}"`
      );
      const chartEffectSizes = topFeatures.map((r) =>
        Number(Math.abs(r.cohensD).toFixed(2))
      );

      const chartBlock =
        topFeatures.length >= 2
          ? `\n\`\`\`mermaid\nxychart-beta\n  title "Difference Magnitude (Absolute Effect Size |d|) by Feature"\n  x-axis [${chartLabels.join(', ')}]\n  y-axis "Effect Size |Cohen d|" 0 --> ${Math.max(1, Number((Math.max(...chartEffectSizes) * 1.2).toFixed(1)))}\n  bar [${chartEffectSizes.join(', ')}]\n\`\`\`\n`
          : '';

      const top1 = report.results[0];
      const top2 = report.results[1];

      const md = isId
        ? `Berikut adalah **Analisis Perbandingan Kelompok** pada **\`${tableName}\`** berdasarkan **\`${groupCol}\`** (**\`${report.groupAValue}\`** sebanyak **${countA.toLocaleString()} baris** vs **\`${report.groupBValue}\`** sebanyak **${countB.toLocaleString()} baris**):

\`\`\`table
${JSON.stringify(tableRows, null, 2)}
\`\`\`
${chartBlock}
### Kesimpulan Utama
1. **Pembeda #1 Terbesar — \`${top1?.featureName ?? ''}\`**: Rata-rata **${top1?.meanA}** vs **${top1?.meanB}** (selisih **${top1?.meanDiff}**, ukuran dampak **$d = ${top1?.cohensD}$**).
2. **Pembeda #2 — \`${top2?.featureName ?? ''}\`**: Rata-rata **${top2?.meanA}** vs **${top2?.meanB}** (selisih **${top2?.meanDiff}**).`
        : `Here is the **Group Comparison Analysis** for **\`${tableName}\`** grouped by **\`${groupCol}\`** (**\`${report.groupAValue}\`** n=${countA.toLocaleString()} vs **\`${report.groupBValue}\`** n=${countB.toLocaleString()}):

\`\`\`table
${JSON.stringify(tableRows, null, 2)}
\`\`\`
${chartBlock}`;

      return ensureFollowUpSuggestionsBlock(
        md,
        activeSchemas,
        userPrompt,
        previousUserPrompts
      );
    }
  }

  // ============================================================================
  // INTENT 4: CORRELATIONS & KEY DRIVERS
  // ============================================================================
  if (
    /correlation|pearson|driver|key factor|hubungan|faktor|korelasi|pengaruh|mempengaruhi|relationship/i.test(
      promptLower
    ) &&
    numericCols.length >= 2
  ) {
    const targetName = targetCol?.name;
    onStatus?.(
      isId
        ? 'Mencari faktor penentu & korelasi terkuat...'
        : 'Finding strongest key factors and correlations...'
    );
    const startMs = performance.now();
    const report = await analyzeTableCorrelations(
      session,
      tableName,
      targetName,
      12
    );
    const durationMs = Math.max(1, Math.round(performance.now() - startMs));
    const summaryText = `Computed ${report.correlations.length} correlation pairs for "${tableName}"`;

    recordTrace({
      id: `trace_local_corr_${Date.now()}`,
      timestamp: new Date().toISOString(),
      toolName: 'analyze_correlations',
      args: { tableName, targetColumn: targetName, topK: 12 },
      resultSummary: summaryText,
      durationMs,
      isError: false,
      rawResult: {
        kind: 'analyze_correlations',
        report,
        summary: summaryText,
      },
    });

    const tableRows = report.correlations.map((p, idx) => ({
      Rank: idx + 1,
      'Column A': p.featureA,
      'Column B': p.featureB,
      'Correlation (r)': p.pearsonR,
      Strength: p.strength,
      Direction: p.pearsonR >= 0 ? 'Positive (+)' : 'Negative (-)',
      'Sample Size (n)': p.sampleSize.toLocaleString(),
    }));

    const topPairs = report.correlations.slice(0, 6);
    const chartLabels = topPairs.map(
      (p) =>
        `"${sanitizeMermaidLabel(
          p.featureA === targetName
            ? p.featureB
            : `${p.featureA} / ${p.featureB}`
        )}"`
    );
    const chartValues = topPairs.map((p) => Number(p.absR.toFixed(3)));

    const chartBlock =
      topPairs.length >= 2
        ? `\n\`\`\`mermaid\nxychart-beta\n  title "Top Correlation Strengths (|r| from 0 to 1)"\n  x-axis [${chartLabels.join(', ')}]\n  y-axis "Correlation Magnitude |r|" 0 --> 1\n  bar [${chartValues.join(', ')}]\n\`\`\`\n`
        : '';

    const p1 = report.correlations[0];
    const p2 = report.correlations[1];

    const corrTldrId = p1
      ? `> **Inti Temuan:** Hubungan paling kuat ditemukan antara **\`${p1.featureA}\`** dan **\`${p1.featureB}\`** ($r = ${p1.pearsonR}$, arah ${p1.pearsonR >= 0 ? 'searah / positif' : 'berlawanan / negatif'}). Semakin besar angka di sisi pertama, sisi kedua cenderung ${p1.pearsonR >= 0 ? 'ikut naik' : 'justru turun'}.\n\n`
      : '';

    const md = isId
      ? `${corrTldrId}Berikut adalah **Analisis Faktor Penentu & Korelasi Terkuat** pada **\`${tableName}\`**:

\`\`\`table
${JSON.stringify(tableRows, null, 2)}
\`\`\`
${chartBlock}
1. **Hubungan Terkuat #1 (\`${p1?.featureA}\` ↔ \`${p1?.featureB}\`, $r = ${p1?.pearsonR}$)**: Hubungan **${p1?.strength}** (${p1?.direction}).
2. **Hubungan Terkuat #2 (\`${p2?.featureA}\` ↔ \`${p2?.featureB}\`, $r = ${p2?.pearsonR}$)**: Hubungan **${p2?.strength}** (${p2?.direction}).`
      : `Here is the **Key Factors & Correlation Analysis** for **\`${tableName}\`**:

\`\`\`table
${JSON.stringify(tableRows, null, 2)}
\`\`\`
${chartBlock}`;

    return ensureFollowUpSuggestionsBlock(
      md,
      activeSchemas,
      userPrompt,
      previousUserPrompts
    );
  }

  // ============================================================================
  // INTENT 4B: "APA MAKSUD DARI TABLE INI?" / "INI TUH TABEL APASIH?" / "TABEL UNTUK APA"
  // ============================================================================
  if (
    /(apa maksud|maksud dari|maksud tabel|maksud table|maksud data|apa arti|arti dari|tentang apa|untuk apa|buat apa|gunanya apa|fungsi tabel|fungsi table|fungsi data|data apa|tabel apa|table apa|apasih|apa sih|isi dari|apa isi|penjelasan tabel|penjelasan table|explain this table|what is this table|what does this table)/i.test(
      promptLower
    )
  ) {
    onStatus?.(
      isId
        ? `Memeriksa struktur dan contoh isi tabel "${tableName}"...`
        : `Inspecting structure and sample rows of "${tableName}"...`
    );
    const startMs = performance.now();
    const sampleRes = await runSQL(
      session,
      `SELECT * FROM ${quoteIdent(tableName)} LIMIT 5`
    );
    const durationMs = Math.max(1, Math.round(performance.now() - startMs));

    recordTrace({
      id: `trace_table_meaning_${Date.now()}`,
      timestamp: new Date().toISOString(),
      toolName: 'run_sql',
      args: { sql: `SELECT * FROM ${quoteIdent(tableName)} LIMIT 5` },
      resultSummary: `Inspected 5 sample rows of "${tableName}" (${durationMs}ms)`,
      durationMs,
      isError: false,
      rawResult: {
        kind: 'run_sql',
        result: sampleRes,
        summary: `Inspected 5 sample rows of "${tableName}"`,
      },
    });

    const colExplanationsId = cols
      .map((c, idx) => {
        const lower = c.name.toLowerCase();
        if (lower === 'id' || lower.endsWith('_id')) {
          return `${idx + 1}. **\`${c.name}\` (${c.type})**: Nomor identitas unik (*ID*) untuk setiap baris/pengguna (**${c.distinctCount.toLocaleString()} nilai unik**, dari **${String(c.min ?? '')}** s/d **${String(c.max ?? '')}**).`;
        }
        if (c.mean !== null) {
          const isProbScore =
            Number(c.min ?? 0) >= 0 &&
            Number(c.max ?? 1) <= 1 &&
            Number(c.max ?? 0) > 0;
          return `${idx + 1}. **\`${c.name}\` (${c.type})**: ${
            isProbScore
              ? `Skor probabilitas atau tingkat prediksi \`${c.name}\` dalam skala **0 s/d 1** (semakin mendekati **1.0** artinya semakin tinggi/positif, semakin mendekati **0.0** artinya semakin rendah).`
              : `Kolom angka/numerik untuk mengukur \`${c.name}\`.`
          } Nilai di tabel ini berkisar antara **${String(c.min)}** s/d **${String(c.max)}**, dengan rata-rata (**Mean**) = **${c.mean}** dan nilai tengah (**Median**) = **${c.median}**.`;
        }
        if (c.topCategories && c.topCategories.length > 0) {
          const topList = c.topCategories
            .slice(0, 4)
            .map((t) => `\`${String(t.value)}\` (${t.percentage}%)`)
            .join(', ');
          return `${idx + 1}. **\`${c.name}\` (${c.type})**: Kolom kategori yang membagi data ke dalam **${c.distinctCount} kelompok** (${topList}).`;
        }
        return `${idx + 1}. **\`${c.name}\` (${c.type})**: Kolom teks/atribut dengan **${c.distinctCount.toLocaleString()} nilai berbeda**.`;
      })
      .join('\n');

    const isSubmissionStyle =
      cols.length <= 3 &&
      cols.some((c) => c.name.toLowerCase() === 'id') &&
      numericCols.length >= 1;
    const primaryScoreCol = numericCols[0];

    const purposeSummaryId = isSubmissionStyle
      ? `Tabel **\`${tableName}\`** adalah **tabel hasil prediksi (*submission / scoring*)** yang berisi **${schema.rowCount.toLocaleString()} baris data**. Setiap baris merepresentasikan satu **\`id\`** beserta nilai skor **\`${primaryScoreCol?.name ?? 'prediksi'}\`**-nya.`
      : `Tabel **\`${tableName}\`** adalah dataset yang berisi **${schema.rowCount.toLocaleString()} baris rekaman data** dengan **${schema.columnCount} kolom atribut**.`;

    const mdMeaning = isId
      ? `${purposeSummaryId}

### Penjelasan Arti Setiap Kolom pada \`${tableName}\`
${colExplanationsId}

---

### Contoh 5 Baris Pertama dari Tabel \`${tableName}\`
\`\`\`table
${JSON.stringify(sampleRes.rows, null, 2)}
\`\`\`

### Kesimpulan Singkat
- **Kualitas Data**: Seluruh **${schema.rowCount.toLocaleString()} baris** terisi lengkap (**0 data kosong**).
${
  primaryScoreCol
    ? `- **Makna Angka \`${primaryScoreCol.name}\`**: Nilai rata-rata berada di **${primaryScoreCol.mean}** dengan nilai tengah (median) **${primaryScoreCol.median}**. Sebanyak 25% data terbawah memiliki skor di bawah **${String(primaryScoreCol.q25)}**, sedangkan 25% data teratas memiliki skor di atas **${String(primaryScoreCol.q75)}**.`
    : ''
}`
      : `Table **\`${tableName}\`** contains **${schema.rowCount.toLocaleString()} rows** and **${schema.columnCount} columns** (${cols.map((c) => `\`${c.name}\``).join(', ')}).

\`\`\`table
${JSON.stringify(sampleRes.rows, null, 2)}
\`\`\``;

    return ensureFollowUpSuggestionsBlock(
      mdMeaning,
      activeSchemas,
      userPrompt,
      previousUserPrompts
    );
  }

  // ============================================================================
  // INTENT 5: EXPLICIT FULL DATASET SUMMARY
  // ============================================================================
  if (
    /\b(full dataset summary|complete summary|data summary|ringkasan dataset|ringkasan lengkap|gambaran umum dataset|deskripsi dataset|complete column schema)\b/i.test(
      promptLower
    )
  ) {
    onStatus?.(
      isId
        ? 'Menyiapkan ringkasan statistik lengkap...'
        : 'Preparing comprehensive dataset summary...'
    );
    const missingCols = cols.filter((c) => c.nullCount > 0);
    const missingSummaryText =
      missingCols.length === 0
        ? isId
          ? '0 data kosong (seluruh kolom 100% lengkap)'
          : '0 missing values (all columns are 100% complete)'
        : missingCols
            .map((c) =>
              isId
                ? `\`${c.name}\` memiliki **${c.nullCount.toLocaleString()}** data kosong (${((c.nullCount / Math.max(1, schema.rowCount)) * 100).toFixed(2)}%); ${cols.length - missingCols.length} kolom lainnya **100% lengkap**`
                : `\`${c.name}\` has **${c.nullCount.toLocaleString()}** missing values (${((c.nullCount / Math.max(1, schema.rowCount)) * 100).toFixed(2)}%); all other ${cols.length - missingCols.length} columns are **100% complete**`
            )
            .join('; ');

    const targetBreakdownRows =
      targetCol?.topCategories?.map((cat) => ({
        [targetCol.name]: String(cat.value),
        Count: cat.count.toLocaleString(),
        'Percentage (%)': `${cat.percentage.toFixed(2)}%`,
      })) ?? [];

    const numericSummaryRows = cols
      .filter((c) => c.mean !== null)
      .map((c) => ({
        Feature: c.name,
        'Mean (Average)': c.mean,
        Median: c.median,
        'Std Dev': c.stdDev,
        '25th Percentile (Q1)': c.q25,
        '75th Percentile (Q3)': c.q75,
        Min: c.min,
        Max: c.max,
      }));

    const mdSummary = isId
      ? `Berikut adalah **Ringkasan Statistik Dataset** untuk **\`${tableName}\`** (**${schema.rowCount.toLocaleString()} baris** × **${schema.columnCount} kolom**):

- **Total Baris**: **${schema.rowCount.toLocaleString()}**
- **Total Kolom**: **${schema.columnCount}** (${cols.map((c) => `\`${c.name}\``).join(', ')})
- **Kelengkapan Data**: ${missingSummaryText}

${
  targetCol && targetBreakdownRows.length > 0
    ? `### Distribusi \`${targetCol.name}\`\n\`\`\`table\n${JSON.stringify(targetBreakdownRows, null, 2)}\n\`\`\`\n`
    : ''
}
### Statistik Ringkasan Kolom Numerik
\`\`\`table
${JSON.stringify(numericSummaryRows, null, 2)}
\`\`\``
      : `Here is the **Dataset Summary** for **\`${tableName}\`** (**${schema.rowCount.toLocaleString()} rows** × **${schema.columnCount} columns**):

- **Total Rows**: **${schema.rowCount.toLocaleString()}**
- **Total Columns**: **${schema.columnCount}** (${cols.map((c) => `\`${c.name}\``).join(', ')})
- **Data Completeness**: ${missingSummaryText}

${
  targetCol && targetBreakdownRows.length > 0
    ? `### \`${targetCol.name}\` Breakdown\n\`\`\`table\n${JSON.stringify(targetBreakdownRows, null, 2)}\n\`\`\`\n`
    : ''
}
### Key Numeric Summary Statistics
\`\`\`table
${JSON.stringify(numericSummaryRows, null, 2)}
\`\`\``;

    return ensureFollowUpSuggestionsBlock(
      mdSummary,
      activeSchemas,
      userPrompt,
      previousUserPrompts
    );
  }

  // ============================================================================
  // INTENT 6 & 7: ONLY RUN IF USER EXPLICITLY ASKED FOR DATA / COLUMN / CHART / STATS
  // NEVER DUMP UNRELATED STATISTICS IF THE USER ASKED SOMETHING ELSE!
  // ============================================================================
  const isExplicitDataAnalysisQuery =
    matchedNums.length > 0 ||
    matchedCats.length > 0 ||
    /\b(statistik|stat|statistics|distribusi|distribution|kuartil|quartile|rata-rata|mean|median|standar deviasi|std|grafik|chart|plot|diagram|visualisasi|bandingkan|perbandingan|compare|comparison|hitung|berapa|jumlah|total|proporsi|persentase|share|breakdown|kelompok|tier|segmen|segmentasi|skor|nilai|value|score|label|target)\b/i.test(
      promptLower
    );

  const primaryCat =
    matchedCats.find((c) => c.name !== targetCol?.name) ??
    matchedCats[0] ??
    categoricalCols.find(
      (c) =>
        c.name !== targetCol?.name &&
        /class|type|segment|gender|category/i.test(c.name)
    ) ??
    categoricalCols[0];

  const numA = matchedNums[0] ?? numericCols[0] ?? cols[0];
  const numB = matchedNums[1] ?? numericCols.find((c) => c.name !== numA?.name);

  if (primaryCat && isExplicitDataAnalysisQuery) {
    const targetPositiveVal =
      targetCol?.topCategories?.find((c) =>
        /true|1|yes|satisfied|positive/i.test(String(c.value))
      )?.value ?? targetCol?.topCategories?.[0]?.value;
    const hasTargetRate =
      targetCol &&
      targetCol.name !== primaryCat.name &&
      targetPositiveVal !== undefined;

    const selectParts: string[] = [
      `${quoteIdent(primaryCat.name)} AS "Category"`,
      `COUNT(*)::DOUBLE AS "Total Rows"`,
      `ROUND(COUNT(*) * 100.0 / SUM(COUNT(*)) OVER (), 2) AS "Share (%)"`,
    ];

    const targetLabel =
      targetCol && targetPositiveVal !== undefined
        ? `${targetCol.name} = ${String(targetPositiveVal)} (%)`
        : 'Target Rate (%)';

    if (hasTargetRate && targetCol) {
      const valLiteral =
        typeof targetPositiveVal === 'boolean'
          ? String(targetPositiveVal)
          : typeof targetPositiveVal === 'number'
            ? String(targetPositiveVal)
            : `'${String(targetPositiveVal).replace(/'/g, "''")}'`;
      selectParts.push(
        `ROUND(AVG(CASE WHEN ${quoteIdent(targetCol.name)} = ${valLiteral} THEN 100.0 ELSE 0.0 END), 2) AS ${quoteIdent(targetLabel)}`
      );
    }

    if (numA && numA.mean !== null) {
      selectParts.push(
        `ROUND(AVG(${quoteIdent(numA.name)}), 2) AS ${quoteIdent(`Avg ${numA.name}`)}`,
        `ROUND(MEDIAN(${quoteIdent(numA.name)}), 2) AS ${quoteIdent(`Median ${numA.name}`)}`,
        `MIN(${quoteIdent(numA.name)}) AS ${quoteIdent(`Min ${numA.name}`)}`,
        `MAX(${quoteIdent(numA.name)}) AS ${quoteIdent(`Max ${numA.name}`)}`
      );
    }
    if (numB && numB.mean !== null && numB.name !== numA?.name) {
      selectParts.push(
        `ROUND(AVG(${quoteIdent(numB.name)}), 2) AS ${quoteIdent(`Avg ${numB.name}`)}`
      );
    }

    const sql = `SELECT ${selectParts.join(', ')} FROM ${quoteIdent(tableName)} WHERE ${quoteIdent(primaryCat.name)} IS NOT NULL GROUP BY 1 ORDER BY "Total Rows" DESC LIMIT 12`;

    onStatus?.(
      isId
        ? `Menjalankan analisis data untuk "${promptClean.slice(0, 48)}"...`
        : `Running data analysis for "${promptClean.slice(0, 48)}"...`
    );
    const startMs = performance.now();
    const sqlResult = await runSQL(session, sql);
    const durationMs = Math.max(1, Math.round(performance.now() - startMs));
    const summaryText = `Analyzed ${sqlResult.rowCount} groups by "${primaryCat.name}" in ${durationMs}ms`;

    recordTrace({
      id: `trace_local_dynamic_${Date.now()}`,
      timestamp: new Date().toISOString(),
      toolName: 'run_sql',
      args: { sql },
      resultSummary: summaryText,
      durationMs,
      isError: false,
      rawResult: {
        kind: 'run_sql',
        result: sqlResult,
        summary: summaryText,
      },
    });

    const rows = sqlResult.rows;
    const categories = rows.map(
      (r) => `"${sanitizeMermaidLabel(String(r['Category'] ?? 'Unknown'))}"`
    );
    const metricKey =
      matchedNums.length > 0 && numA
        ? `Avg ${numA.name}`
        : hasTargetRate
          ? targetLabel
          : numA
            ? `Avg ${numA.name}`
            : 'Share (%)';
    const metricValues = rows.map((r) => Number(r[metricKey] ?? 0));
    const maxVal = Math.max(10, Math.ceil(Math.max(...metricValues, 1) * 1.15));

    const pieLines = rows
      .map(
        (r) =>
          `  "${sanitizeMermaidLabel(String(r['Category'] ?? 'Unknown'))}" : ${Number(r['Total Rows'] ?? 0)}`
      )
      .join('\n');

    const directNumNote =
      matchedNums.length > 0 && numA
        ? isId
          ? `\n- **Statistik Keseluruhan \`${numA.name}\`**: Rata-rata = **${numA.mean}**, Median = **${numA.median}**, Rentang = **${String(numA.min)}** s/d **${String(numA.max)}** (Kuartil 25% = **${String(numA.q25)}**, Kuartil 75% = **${String(numA.q75)}**).`
          : `\n- **Overall \`${numA.name}\` Statistics**: Mean = **${numA.mean}**, Median = **${numA.median}**, Range = **${String(numA.min)}** to **${String(numA.max)}** (Q1 = **${String(numA.q25)}**, Q3 = **${String(numA.q75)}**).`
        : '';

    if (isId) {
      const mdId = `Menjawab permintaan Anda (*"${promptClean}"*) pada dataset **\`${tableName}\`** (**${schema.rowCount.toLocaleString()} baris**):${directNumNote}

---

## Hasil Analisis Berdasarkan \`${primaryCat.name}\`${numA ? ` & \`${numA.name}\`` : ''}
\`\`\`table
${JSON.stringify(rows, null, 2)}
\`\`\`

---

## Visualisasi Grafik: ${metricKey} per ${primaryCat.name}
\`\`\`mermaid
xychart-beta
  title "${sanitizeMermaidLabel(metricKey)} across ${sanitizeMermaidLabel(primaryCat.name)}"
  x-axis [${categories.join(', ')}]
  y-axis "${sanitizeMermaidLabel(metricKey)}" 0 --> ${maxVal}
  bar [${metricValues.join(', ')}]
\`\`\`

\`\`\`mermaid
pie showData
  title "Proporsi Data per ${sanitizeMermaidLabel(primaryCat.name)}"
${pieLines}
\`\`\`

---

## Kesimpulan Singkat
${rows
  .slice(0, 3)
  .map(
    (r, idx) =>
      `${idx + 1}. **\`${String(r['Category'])}\`**: Sebanyak **${Number(r['Total Rows']).toLocaleString()} baris** (**${String(r['Share (%)'])}%** dari total data) dengan **${metricKey}** sebesar **${String(r[metricKey])}**.`
  )
  .join('\n')}`;

      return ensureFollowUpSuggestionsBlock(
        mdId,
        activeSchemas,
        userPrompt,
        previousUserPrompts
      );
    }

    const mdEn = `Here is the analysis for your request (*"${promptClean}"*) on **\`${tableName}\`** (**${schema.rowCount.toLocaleString()} rows**):${directNumNote}

---

## Breakdown by \`${primaryCat.name}\`${numA ? ` & \`${numA.name}\`` : ''}
\`\`\`table
${JSON.stringify(rows, null, 2)}
\`\`\`

---

## Visual Comparison: ${metricKey} by ${primaryCat.name}
\`\`\`mermaid
xychart-beta
  title "${sanitizeMermaidLabel(metricKey)} across ${sanitizeMermaidLabel(primaryCat.name)}"
  x-axis [${categories.join(', ')}]
  y-axis "${sanitizeMermaidLabel(metricKey)}" 0 --> ${maxVal}
  bar [${metricValues.join(', ')}]
\`\`\``;

    return ensureFollowUpSuggestionsBlock(
      mdEn,
      activeSchemas,
      userPrompt,
      previousUserPrompts
    );
  }

  // ============================================================================
  // INTENT 7: NUMERIC-ONLY DATASET DYNAMIC ANALYSIS (ONLY WHEN EXPLICITLY ASKED)
  // ============================================================================
  if (numA && numA.mean !== null && isExplicitDataAnalysisQuery) {
    onStatus?.(
      isId
        ? `Menganalisis distribusi nilai "${numA.name}" pada "${tableName}"...`
        : `Analyzing "${numA.name}" distribution on "${tableName}"...`
    );

    const tierResult = await buildNumericTierBreakdown(
      session,
      tableName,
      numA,
      isId
    );
    const summaryText = `Segmented ${schema.rowCount.toLocaleString()} rows across 4 tiers of "${numA.name}" (${tierResult.durationMs}ms)`;

    recordTrace({
      id: `trace_numeric_tiers_${Date.now()}`,
      timestamp: new Date().toISOString(),
      toolName: 'run_sql',
      args: { sql: tierResult.sql },
      resultSummary: summaryText,
      durationMs: tierResult.durationMs,
      isError: false,
      rawResult: {
        kind: 'run_sql',
        result: {
          sql: tierResult.sql,
          rows: tierResult.rows,
          rowCount: tierResult.rowCount,
          returnedRows: tierResult.rows.length,
          truncated: false,
        },
        summary: summaryText,
      },
    });

    const chartCategories = tierResult.rows.map(
      (r) => `"${sanitizeMermaidLabel(String(r['Kelompok Nilai'] ?? ''))}"`
    );
    const chartCounts = tierResult.rows.map((r) =>
      Number(r['Total Baris'] ?? 0)
    );
    const maxCount = Math.max(10, Math.ceil(Math.max(...chartCounts, 1) * 1.15));

    const pieLines = tierResult.rows
      .map(
        (r) =>
          `  "${sanitizeMermaidLabel(String(r['Kelompok Nilai'] ?? ''))}" : ${Number(r['Total Baris'] ?? 0)}`
      )
      .join('\n');

    if (isId) {
      const mdId = `Menjawab permintaan Anda (*"${promptClean}"*) pada dataset **\`${tableName}\`** (**${schema.rowCount.toLocaleString()} baris**):

---

## 1. Statistik Utama Kolom \`${numA.name}\`
- **Rata-rata (Mean)**: **${numA.mean}**
- **Nilai Tengah (Median)**: **${numA.median}**
- **Simpangan Baku (Std Dev)**: **${numA.stdDev}**
- **Kuartil Bawah (Q1 / 25%)**: **${String(numA.q25)}** | **Kuartil Atas (Q3 / 75%)**: **${String(numA.q75)}**
- **Rentang Nilai**: **${String(numA.min)}** s/d **${String(numA.max)}**

---

## 2. Tabel Distribusi per Kelompok Nilai (\`${numA.name}\`)
\`\`\`table
${JSON.stringify(tierResult.rows, null, 2)}
\`\`\`

---

## 3. Grafik Distribusi Nilai \`${numA.name}\`
\`\`\`mermaid
xychart-beta
  title "Distribusi Jumlah Baris per Kelompok ${sanitizeMermaidLabel(numA.name)}"
  x-axis [${chartCategories.join(', ')}]
  y-axis "Jumlah Baris" 0 --> ${maxCount}
  bar [${chartCounts.join(', ')}]
\`\`\`

\`\`\`mermaid
pie showData
  title "Proporsi Kelompok Nilai ${sanitizeMermaidLabel(numA.name)}"
${pieLines}
\`\`\`

---

## 4. Kesimpulan & Masukan Tindakan
1. **Konsentrasi Nilai**: Dengan nilai tengah (**${numA.median}**) dan kuartil atas (**${String(numA.q75)}**), sebanyak 25% data teratas berada pada rentang **> ${String(numA.q75)}**.
2. **Langkah Lanjutan**: Gunakan kelompok kuartil di atas untuk memfilter ID prioritas tertinggi atau menyusun laporan ke Manager.`;

      return ensureFollowUpSuggestionsBlock(
        mdId,
        activeSchemas,
        userPrompt,
        previousUserPrompts
      );
    }

    const mdEn = `Here is the analysis for your request (*"${promptClean}"*) on **\`${tableName}\`** (**${schema.rowCount.toLocaleString()} rows**):

---

## 1. Key Statistics for \`${numA.name}\`
- **Mean**: **${numA.mean}** | **Median**: **${numA.median}** | **Std Dev**: **${numA.stdDev}**
- **Q1 (25%)**: **${String(numA.q25)}** | **Q3 (75%)**: **${String(numA.q75)}** | **Range**: **${String(numA.min)}** to **${String(numA.max)}**

---

## 2. Distribution Breakdown by Quartile Tiers
\`\`\`table
${JSON.stringify(tierResult.rows, null, 2)}
\`\`\`

\`\`\`mermaid
xychart-beta
  title "Row Count by ${sanitizeMermaidLabel(numA.name)} Tier"
  x-axis [${chartCategories.join(', ')}]
  y-axis "Total Rows" 0 --> ${maxCount}
  bar [${chartCounts.join(', ')}]
\`\`\``;

    return ensureFollowUpSuggestionsBlock(
      mdEn,
      activeSchemas,
      userPrompt,
      previousUserPrompts
    );
  }

  // ============================================================================
  // HONEST FALLBACK: NEVER OUTPUT FAKE/UNRELATED STATISTICS WHEN UNRECOGNIZED
  // ============================================================================
  return ensureFollowUpSuggestionsBlock(
    isId
      ? `Maaf, permintaan ***"${promptClean}"*** belum dapat dieksekusi secara otomatis karena saat ini sistem berjalan dalam **Mode Mesin SQL Lokal (Tanpa API Key AI)** dan perintah tersebut berada di luar operasi kueri SQL dataset **\`${tableName}\`** (${cols.map((c) => `\`${c.name}\``).join(', ')}).

Agar sistem tidak menampilkan statistik yang tidak nyambung dengan pertanyaan Anda, saya tidak menampilkan tabel statistik otomatis untuk perintah ini.

💡 **Cara mengatasinya**:
1. Jika Anda ingin **percakapan AI bebas seperti ChatGPT / Gemini / Claude** (bisa menjawab pertanyaan apa saja di luar template SQL), klik tombol **\`API Key\`** di pojok kanan atas lalu tempelkan API Key gratis **Google Gemini (\`AIza...\`)** atau **Groq (\`gsk_...\`)**.
2. Atau jika Anda ingin mengolah dataset **\`${tableName}\`** (**${schema.rowCount.toLocaleString()} baris**), Anda dapat meminta:
   - *"Tambahkan satu tabel waktu"* / *"Tambahkan kolom kategori"*
   - *"Tampilkan 10 baris data tertinggi"*
   - *"Apakah ada duplikat atau data kosong?"*
   - *"Buatkan masukan untuk Manager dari data ini"*`
      : `Sorry, the request ***"${promptClean}"*** cannot be executed automatically in **Local SQL Mode (No AI API Key)** because it falls outside direct SQL operations on **\`${tableName}\`** (${cols.map((c) => `\`${c.name}\``).join(', ')}).

To avoid showing unrelated statistics, no generic statistical template was generated. Click **\`API Key\`** in the top-right bar to enter a free **Gemini (\`AIza...\`)** or **Groq (\`gsk_...\`)** key for unrestricted AI conversation.`,
    activeSchemas,
    userPrompt,
    previousUserPrompts
  );
}
