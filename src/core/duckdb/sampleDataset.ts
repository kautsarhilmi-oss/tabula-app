/**
 * Generates a realistic, deterministic Indonesian business & customer dataset
 * (~260 rows: 245 unique rows + 15 duplicate rows, 18 missing cells, skewed outliers)
 * so everyday users and thesis examiners can test Tabula in 1 click without needing
 * to prepare an Excel/CSV file first.
 */
export function createSampleCsvFile(): File {
  const headers = [
    'id_pelanggan',
    'tanggal_daftar',
    'kota',
    'segmen',
    'metode_pembayaran',
    'waktu_respon_menit',
    'jumlah_komplain',
    'skor_kepuasan',
    'tagihan_bulanan_ribu',
    'status_langganan',
  ];

  const cities = [
    'Jakarta',
    'Surabaya',
    'Bandung',
    'Medan',
    'Semarang',
    'Makassar',
    'Yogyakarta',
  ];
  const segments = ['Retail', 'UMKM', 'Korporasi'];
  const paymentMethods = [
    'Transfer Bank',
    'Virtual Account',
    'Kartu Kredit',
    'E-Wallet',
  ];

  // Deterministic pseudo-random helper (LCG)
  let seed = 20261203;
  const nextRand = (): number => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  };

  const uniqueRows: string[][] = [];

  for (let i = 1; i <= 245; i += 1) {
    const id = `PLG-${String(1000 + i)}`;
    const month = String((i % 12) + 1).padStart(2, '0');
    const day = String(((i * 7) % 28) + 1).padStart(2, '0');
    const dateStr = `2025-${month}-${day}`;

    const city = cities[Math.floor(nextRand() * cities.length)] ?? 'Jakarta';
    const segRoll = nextRand();
    const segment =
      segRoll < 0.55 ? segments[0]! : segRoll < 0.85 ? segments[1]! : segments[2]!;
    const payment =
      paymentMethods[Math.floor(nextRand() * paymentMethods.length)] ??
      'Transfer Bank';

    const complaints =
      nextRand() < 0.55 ? 0 : nextRand() < 0.78 ? 1 : Math.floor(2 + nextRand() * 5);

    const baseResponse = 8 + complaints * 9 + Math.round(nextRand() * 18);
    // Inject realistic skewed outliers on response time & monthly billing
    const responseMinutes =
      i % 29 === 0 ? baseResponse + 145 : baseResponse;

    const rawSatisfaction = Math.max(
      1,
      Math.min(
        10,
        Number((9.1 - complaints * 1.15 - (responseMinutes > 45 ? 1.4 : 0) + (nextRand() - 0.5) * 1.6).toFixed(1))
      )
    );

    const baseBill =
      segment === 'Korporasi'
        ? 2400 + Math.round(nextRand() * 3200)
        : segment === 'UMKM'
          ? 650 + Math.round(nextRand() * 950)
          : 185 + Math.round(nextRand() * 380);
    const monthlyBill = i % 37 === 0 ? baseBill * 4 : baseBill;

    const churnRisk =
      (complaints >= 3 ? 0.48 : 0.08) +
      (rawSatisfaction <= 5.5 ? 0.32 : 0) +
      (payment === 'E-Wallet' ? 0.06 : 0);
    const status = nextRand() < churnRisk ? 'Berhenti' : 'Aktif';

    // Inject 18 intentional missing values across 3 columns so "Rapikan Data Otomatis" can be demonstrated
    const segmentCell = i % 40 === 0 ? '' : segment; // 6 missing
    const responseCell = i % 35 === 0 ? '' : String(responseMinutes); // 7 missing
    const satisfactionCell = i % 48 === 0 ? '' : String(rawSatisfaction); // 5 missing

    uniqueRows.push([
      id,
      dateStr,
      city,
      segmentCell,
      payment,
      responseCell,
      String(complaints),
      satisfactionCell,
      String(monthlyBill),
      status,
    ]);
  }

  // Append 15 exact duplicate rows from non-missing rows (total = 260 rows)
  const allRows = [...uniqueRows];
  let dupAdded = 0;
  for (let idx = 2; idx < uniqueRows.length && dupAdded < 15; idx += 11) {
    const candidate = uniqueRows[idx];
    if (candidate && candidate.every((cell) => cell !== '')) {
      allRows.push([...candidate]);
      dupAdded += 1;
    }
  }

  const csvContent = [
    headers.join(','),
    ...allRows.map((r) => r.join(',')),
  ].join('\r\n');

  return new File([csvContent], 'data_pelanggan_contoh.csv', {
    type: 'text/csv',
  });
}

/**
 * Generates a domain-aware synthetic dataset when a user asks in natural language
 * e.g. "buatkan data simulasi penjualan 150 baris" or "buat tabel dummy mahasiswa".
 */
export function createSimulatedCsvFile(userPrompt: string): File {
  const lower = userPrompt.toLowerCase();
  const countMatch = lower.match(/\b(\d{2,4})\s*(?:baris|data|sampel|pelanggan|transaksi|mahasiswa|pasien|rows|records)?\b/);
  const rowCount = Math.min(2000, Math.max(20, Number(countMatch?.[1] ?? 120)));

  let seed = 20261226;
  const nextRand = (): number => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  };

  if (/\b(mahasiswa|kampus|nilai|ipk|akademik|sekolah|siswa)\b/i.test(lower)) {
    const headers = [
      'nim_mahasiswa',
      'fakultas',
      'jalur_masuk',
      'jam_belajar_mingguan',
      'kehadiran_persen',
      'skor_tugas',
      'ipk',
      'status_kelulusan',
    ];
    const faculties = ['Informatika', 'Sistem Informasi', 'Teknik Elektro', 'Sains Data'];
    const tracks = ['SNBP', 'SNBT', 'Mandiri'];
    const rows: string[][] = [];

    for (let i = 1; i <= rowCount; i += 1) {
      const nim = `MHS-${2024000 + i}`;
      const fac = faculties[Math.floor(nextRand() * faculties.length)] ?? 'Informatika';
      const track = tracks[Math.floor(nextRand() * tracks.length)] ?? 'SNBT';
      const studyHours = Number((4 + nextRand() * 22).toFixed(1));
      const attendance = Math.min(100, Math.round(62 + studyHours * 1.4 + nextRand() * 12));
      const taskScore = Math.min(100, Math.round(55 + studyHours * 1.6 + nextRand() * 14));
      const gpa = Number(
        Math.min(4.0, Math.max(1.8, 2.05 + studyHours * 0.065 + (attendance - 75) * 0.012 + (nextRand() - 0.5) * 0.35)).toFixed(2)
      );
      const status = gpa >= 3.0 && attendance >= 75 ? 'Tepat_Waktu' : 'Perlu_Bimbingan';
      rows.push([
        nim,
        fac,
        track,
        String(studyHours),
        String(attendance),
        String(taskScore),
        String(gpa),
        status,
      ]);
    }
    const csv = [headers.join(','), ...rows.map((r) => r.join(','))].join('\r\n');
    return new File([csv], 'simulasi_akademik_mahasiswa.csv', { type: 'text/csv' });
  }

  // Default: Business Sales & Operations Simulation
  const headers = [
    'id_transaksi',
    'tanggal',
    'cabang',
    'kategori_produk',
    'kanal_penjualan',
    'jumlah_unit',
    'diskon_persen',
    'waktu_pengiriman_jam',
    'total_penjualan_ribu',
    'status_target',
  ];
  const branches = ['Jakarta', 'Surabaya', 'Bandung', 'Medan', 'Yogyakarta'];
  const categories = ['Elektronik', 'Kebutuhan_Kantor', 'Perangkat_Lunak', 'Layanan_Cloud'];
  const channels = ['Aplikasi_Mobile', 'Website', 'B2B_Langsung'];
  const rows: string[][] = [];

  for (let i = 1; i <= rowCount; i += 1) {
    const trxId = `TRX-${10000 + i}`;
    const month = String((i % 12) + 1).padStart(2, '0');
    const day = String(((i * 5) % 28) + 1).padStart(2, '0');
    const branch = branches[Math.floor(nextRand() * branches.length)] ?? 'Jakarta';
    const cat = categories[Math.floor(nextRand() * categories.length)] ?? 'Elektronik';
    const channel = channels[Math.floor(nextRand() * channels.length)] ?? 'Aplikasi_Mobile';
    const units = 1 + Math.floor(nextRand() * 14);
    const discount = [0, 5, 10, 15, 20][Math.floor(nextRand() * 5)] ?? 0;
    const deliveryHours = Number((6 + nextRand() * 42 + (i % 25 === 0 ? 72 : 0)).toFixed(1));
    const unitPrice = cat === 'Layanan_Cloud' ? 850 : cat === 'Elektronik' ? 620 : 280;
    const revenue = Math.round(units * unitPrice * (1 - discount / 100));
    const targetHit = revenue >= 2200 && deliveryHours <= 36 ? 'Tercapai' : 'Di_Bawah_Target';
    rows.push([
      trxId,
      `2025-${month}-${day}`,
      branch,
      cat,
      channel,
      String(units),
      String(discount),
      String(deliveryHours),
      String(revenue),
      targetHit,
    ]);
  }

  const csv = [headers.join(','), ...rows.map((r) => r.join(','))].join('\r\n');
  return new File([csv], 'data_simulasi_penjualan.csv', { type: 'text/csv' });
}

export interface ZeroTableAutoLoadAction {
  kind: 'sample' | 'supervisor_proof' | 'simulation';
  file: File;
  effectivePrompt: string;
}

/**
 * Interprets natural-language prompts typed when no dataset is loaded yet,
 * e.g. "coba dengan data contoh", "coba buktikan ke dosen pembimbing",
 * or "buatkan data simulasi penjualan 100 baris".
 */
export function resolveZeroTableIntent(userPrompt: string): ZeroTableAutoLoadAction | null {
  const trimmed = userPrompt.trim();
  const lower = trimmed.toLowerCase();

  // 1. Thesis / Supervisor / Examiner Proof Intent
  if (
    /\b(dosen|pembimbing|penguji|sidang|buktikan|pembuktian|uji sistem|demo lengkap|3 skenario)\b/i.test(
      lower
    )
  ) {
    const file = createSampleCsvFile();
    return {
      kind: 'supervisor_proof',
      file,
      effectivePrompt:
        "Jalankan uji hipotesis statistik (Welch's two-sample t-test, koreksi Benjamini-Hochberg FDR q-value, selisih median, dan ukuran efek Cohen's d) berdasarkan status_langganan beserta profil kemencengan distribusi (skewness & IQR) pada data_pelanggan_contoh.",
    };
  }

  // 2. Custom Simulation / Dummy Dataset Generation Intent
  if (
    /\b(buatkan|buat|bikin|generate|simulasikan|simulasi|dummy)\b/i.test(lower) &&
    /\b(data|dataset|tabel|table|simulasi|dummy|contoh|penjualan|transaksi|pelanggan|mahasiswa|akademik)\b/i.test(
      lower
    ) &&
    !/\b(coba dengan data contoh|pakai data contoh|gunakan data contoh)\b/i.test(lower)
  ) {
    const file = createSimulatedCsvFile(trimmed);
    const baseTable = file.name.replace(/\.csv$/i, '');
    return {
      kind: 'simulation',
      file,
      effectivePrompt: `Sajikan ringkasan statistik deskriptif, distribusi kategori utama, dan temuan korelasi terkuat pada tabel ${baseTable}.`,
    };
  }

  // 3. Built-in Sample Dataset Intent ("coba dengan data contoh", "pakai data contoh", "sample data", etc.)
  if (
    /\b(data contoh|dataset contoh|contoh data|pakai contoh|coba contoh|coba data|data sampel|dataset sampel|sample data|sample dataset|try sample|muat contoh|kasih contoh)\b/i.test(
      lower
    )
  ) {
    const file = createSampleCsvFile();
    // Preserve any specific analytical request the user attached (e.g. "coba data contoh lalu cek outlier")
    const hasSpecificTask =
      /\b(outlier|duplikat|kualitas|hygiene|hipotesis|welch|t-test|korelasi|pearson|prediksi|xgboost|grafik|sql)\b/i.test(
        lower
      );
    return {
      kind: 'sample',
      file,
      effectivePrompt: hasSpecificTask
        ? trimmed
        : 'Audit kebersihan data (Data Hygiene Score, baris ganda, sel kosong, dan nilai ekstrem 1.5×IQR) beserta ringkasan distribusi pada data_pelanggan_contoh.',
    };
  }

  return null;
}

