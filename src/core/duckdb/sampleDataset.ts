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
