import { createSampleCsvFile, createSimulatedCsvFile } from '../duckdb/sampleDataset';
import type { WorkspaceBranding } from './dashboardEngine';

export interface IndustryPresetSpec {
  id: 'sales' | 'finance' | 'operations' | 'academic';
  label: string;
  tagline: string;
  branding: WorkspaceBranding;
  buildFile: () => File;
}

function createFinanceCashflowFile(): File {
  const headers = [
    'id_transaksi',
    'bulan',
    'divisi',
    'pos_anggaran',
    'pemasukan_juta',
    'pengeluaran_juta',
    'saldo_bersih_juta',
    'status_budget',
  ];
  const divisions = ['Penjualan', 'Operasional', 'Teknologi_IT', 'Pemasaran', 'SDM'];
  const categories = ['Pendapatan_Produk', 'Langganan_B2B', 'Infrastruktur_Cloud', 'Gaji_Operasional', 'Kampanye_Digital'];
  let seed = 20261227;
  const rand = (): number => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  };

  const rows: string[][] = [];
  for (let i = 1; i <= 160; i += 1) {
    const month = `2025-${String((i % 12) + 1).padStart(2, '0')}-01`;
    const div = divisions[Math.floor(rand() * divisions.length)] ?? 'Penjualan';
    const cat = categories[Math.floor(rand() * categories.length)] ?? 'Pendapatan_Produk';
    const income =
      div === 'Penjualan'
        ? Number((140 + rand() * 260).toFixed(1))
        : Number((35 + rand() * 110).toFixed(1));
    const expense = Number((25 + rand() * 135).toFixed(1));
    const net = Number((income - expense).toFixed(1));
    const status = net >= 0 ? 'Surplus_Aman' : 'Over_Budget';
    rows.push([
      `FIN-${3000 + i}`,
      month,
      div,
      cat,
      String(income),
      String(expense),
      String(net),
      status,
    ]);
  }
  const csv = [headers.join(','), ...rows.map((r) => r.join(','))].join('\r\n');
  return new File([csv], 'keuangan_arus_kas_preset.csv', { type: 'text/csv' });
}

export const INDUSTRY_BI_PRESETS: IndustryPresetSpec[] = [
  {
    id: 'sales',
    label: 'Penjualan & Omzet',
    tagline: 'Pantau omzet cabang, kanal penjualan, diskon, dan pencapaian target.',
    branding: {
      companyName: 'Divisi Penjualan & Komersial',
      reportSubtitle: 'Dashboard Kinerja Omzet & Kanal',
      accentColor: '#2563eb',
      badgeText: 'Template Penjualan · 100% Lokal',
    },
    buildFile: () => createSimulatedCsvFile('buatkan data simulasi penjualan 180 baris'),
  },
  {
    id: 'finance',
    label: 'Keuangan & Arus Kas',
    tagline: 'Monitor pemasukan, pengeluaran per divisi, saldo bersih, dan status budget.',
    branding: {
      companyName: 'Divisi Keuangan & Akuntansi',
      reportSubtitle: 'Executive Cashflow & Budget Control',
      accentColor: '#0d9488',
      badgeText: 'Template Keuangan · 100% Lokal',
    },
    buildFile: () => createFinanceCashflowFile(),
  },
  {
    id: 'operations',
    label: 'Operasional & CS',
    tagline: 'Audit waktu respon, jumlah komplain, skor kepuasan, dan retensi pelanggan.',
    branding: {
      companyName: 'Divisi Operasional & Layanan',
      reportSubtitle: 'SLA, Kepuasan & Retensi Pelanggan',
      accentColor: '#4f46e5',
      badgeText: 'Template Operasional · 100% Lokal',
    },
    buildFile: () => createSampleCsvFile(),
  },
  {
    id: 'academic',
    label: 'Akademik & Kampus',
    tagline: 'Evaluasi IPK, kehadiran, jam belajar, dan status kelulusan per fakultas.',
    branding: {
      companyName: 'Pusat Data Akademik & Riset',
      reportSubtitle: 'Dashboard Evaluasi Capaian Mahasiswa',
      accentColor: '#d97706',
      badgeText: 'Template Akademik · 100% Lokal',
    },
    buildFile: () => createSimulatedCsvFile('buatkan data simulasi mahasiswa 150 baris'),
  },
];
