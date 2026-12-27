export type AppLang = 'id' | 'en';

export const LANG_STORAGE_KEY = 'tabula_lang';

export function loadStoredLanguage(): AppLang {
  try {
    const raw = localStorage.getItem(LANG_STORAGE_KEY);
    if (raw === 'en' || raw === 'id') return raw;
  } catch {
    // ignore storage errors
  }
  return 'id';
}

export function saveStoredLanguage(lang: AppLang): void {
  try {
    localStorage.setItem(LANG_STORAGE_KEY, lang);
  } catch {
    // ignore storage errors
  }
}

export interface TranslationDict {
  // Header / AppShell
  navChat: string;
  navBi: string;
  connOffline: string;
  connActive: string;
  connLocal: string;
  connChecking: string;
  connRejected: string;
  connApi: string;
  connOfflineTitle: string;
  connValidTitle: string;
  connInvalidTitle: string;
  connUnreachableTitle: string;
  connCheckingTitle: string;
  connMissingTitle: string;
  offlineBanner: string;
  swUpdateBanner: string;
  swUpdateBtn: string;
  themeToDark: string;
  themeToLight: string;
  evalBtn: string;
  loadingBi: string;

  // Chat Landing & Composer
  heroTitle: string;
  heroSubtitle: string;
  heroUploadBtn: string;
  heroUploading: string;
  heroEngineLoading: string;
  heroPasteTip: string;
  heroRestoreBtn: string;
  heroDeleteSaved: string;
  inputPlaceholderReady: string;
  inputPlaceholderNoTable: string;
  inputSend: string;
  inputStop: string;
  inputUploadTooltip: string;
  privacyLink: string;

  // BI Dashboard Studio
  biTitleDefault: string;
  biAddWidget: string;
  biConnectors: string;
  biVisualJoin: string;
  biWhiteLabel: string;
  biPresentationMode: string;
  biExitPresentation: string;
  biShareWa: string;
  biDownloadPng: string;
  biRenderingPng: string;
  biViewerLink: string;
  biSaveTemplate: string;
  biLoadTemplate: string;
  biPrintPdf: string;
  biRoleEditor: string;
  biRoleViewer: string;
  biNewWorkspace: string;
  biSharedBannerPrefix: string;
  biOpenMyWorkspace: string;
  biEmptyTitle: string;
  biEmptySubtitle: string;
  biEmptyUploadBtn: string;
  biEmptyConnectBtn: string;
  biPresetHeading: string;
  biJoinTitle: string;
  biJoinSubtitle: string;
  biJoinUploadSecond: string;
  biJoinSingleTableHint: string;
  biJoinCreateCompanionBtn: string;
  biJoinLeftTable: string;
  biJoinLeftKey: string;
  biJoinType: string;
  biJoinRightTable: string;
  biJoinRightKey: string;
  biJoinExecuteBtn: string;
  biJoinExecutingBtn: string;
  biClose: string;
  biGlobalFilters: string;
  biResetFilters: string;
  biActiveTable: string;
}

export const TRANSLATIONS: Record<AppLang, TranslationDict> = {
  id: {
    navChat: 'Chat AI',
    navBi: 'Dashboard BI',
    connOffline: 'Offline · Lokal',
    connActive: 'Aktif',
    connLocal: 'Lokal',
    connChecking: 'Memeriksa...',
    connRejected: 'API Ditolak',
    connApi: 'API',
    connOfflineTitle:
      'Perangkat sedang offline. Analisis DuckDB-WASM, SQL, pembersihan data, dan ekspor tetap berjalan 100% lokal di browser.',
    connValidTitle: 'Koneksi API terverifikasi',
    connInvalidTitle:
      'Kunci API ditolak server. Analisis tetap berjalan 100% lokal. Klik untuk mengganti kunci.',
    connUnreachableTitle: 'Server API belum bisa dihubungi. Analisis tetap berjalan lokal.',
    connCheckingTitle: 'Sedang memeriksa kunci API...',
    connMissingTitle: 'Atur kunci koneksi layanan bahasa',
    offlineBanner:
      'Mode Lokal (Offline) — DuckDB-WASM, SQL, dan Dashboard BI tetap berjalan 100% di perangkat Anda tanpa internet.',
    swUpdateBanner: 'Pembaruan Tabula tersedia.',
    swUpdateBtn: 'Muat Ulang',
    themeToDark: 'Ubah ke Mode Gelap',
    themeToLight: 'Ubah ke Mode Terang',
    evalBtn: 'Evaluasi',
    loadingBi: 'Memuat Tabula BI Studio...',

    heroTitle: 'Analisis data Anda secara lokal.',
    heroSubtitle:
      'Unggah CSV, Excel, Parquet, atau langsung ketik permintaan Anda di bawah — data mentah tetap aman di browser.',
    heroUploadBtn: 'Pilih File Data',
    heroUploading: 'Memproses data...',
    heroEngineLoading: 'Menyiapkan mesin DuckDB...',
    heroPasteTip: 'Atau tempel (Ctrl+V) langsung dari Excel / Google Sheets, atau ketik: "coba dengan data contoh"',
    heroRestoreBtn: 'Pulihkan Sesi Terakhir',
    heroDeleteSaved: 'Hapus',
    inputPlaceholderReady: 'Tanyakan analisis data, tren, perbandingan, atau grafik...',
    inputPlaceholderNoTable: 'Ketik perintah (mis. "coba dengan data contoh") atau tempel tabel Excel...',
    inputSend: 'Kirim',
    inputStop: 'Hentikan',
    inputUploadTooltip: 'Unggah file data (CSV, Excel, Parquet, JSON)',
    privacyLink: 'Kebijakan Privasi',

    biTitleDefault: 'Tabula BI Dashboard Studio',
    biAddWidget: '+ Tambah Widget',
    biConnectors: 'Sumber Data & Auto-Refresh',
    biVisualJoin: 'Gabung 2 Tabel',
    biWhiteLabel: 'White-Label',
    biPresentationMode: 'Mode Presentasi',
    biExitPresentation: 'Keluar Presentasi (Esc)',
    biShareWa: 'Kirim WA',
    biDownloadPng: 'Unduh PNG',
    biRenderingPng: 'Merender PNG...',
    biViewerLink: 'Link Viewer',
    biSaveTemplate: 'Simpan Template',
    biLoadTemplate: 'Muat Template',
    biPrintPdf: 'Cetak PDF',
    biRoleEditor: 'Peran: Editor',
    biRoleViewer: 'Peran: Viewer',
    biNewWorkspace: '+ Workspace',
    biSharedBannerPrefix: 'Mode Viewer (Read-Only) — Dibagikan dari workspace',
    biOpenMyWorkspace: 'Buka Workspace Saya',
    biEmptyTitle: 'Dashboard BI Interaktif Siap Pakai',
    biEmptySubtitle:
      'Unggah file lokal, tempel tautan Google Sheets publik, atau pilih salah satu template industri di bawah ini dalam 1 klik.',
    biEmptyUploadBtn: 'Unggah CSV / Excel / Parquet',
    biEmptyConnectBtn: 'Hubungkan Google Sheets / API / DB',
    biPresetHeading: 'Pilih Template Industri (1-Klik Demo)',
    biJoinTitle: 'Gabung 2 Tabel Secara Visual (Auto-Join Tanpa SQL)',
    biJoinSubtitle:
      'Padukan 2 file (misal Penjualan + Target Cabang) lewat kolom kunci menjadi tabel gabungan baru di DuckDB lokal.',
    biJoinUploadSecond: '+ Unggah Tabel ke-2',
    biJoinSingleTableHint:
      'Saat ini baru ada 1 tabel aktif. Unggah file ke-2 atau buat tabel target pendamping otomatis untuk langsung mencoba fitur Join.',
    biJoinCreateCompanionBtn: 'Buat Tabel Target Pendamping (1-Klik)',
    biJoinLeftTable: 'Tabel Utama (Kiri)',
    biJoinLeftKey: 'Kolom Kunci Kiri',
    biJoinType: 'Jenis Gabungan',
    biJoinRightTable: 'Tabel Pendamping (Kanan)',
    biJoinRightKey: 'Kolom Kunci Kanan',
    biJoinExecuteBtn: 'Gabungkan Tabel Sekarang',
    biJoinExecutingBtn: 'Menggabungkan...',
    biClose: 'Tutup',
    biGlobalFilters: 'Filter Global',
    biResetFilters: 'Reset Filter',
    biActiveTable: 'Tabel Aktif',
  },
  en: {
    navChat: 'AI Chat',
    navBi: 'BI Dashboard',
    connOffline: 'Offline · Local',
    connActive: 'Active',
    connLocal: 'Local',
    connChecking: 'Checking...',
    connRejected: 'API Rejected',
    connApi: 'API',
    connOfflineTitle:
      'Device is offline. DuckDB-WASM analytics, SQL, data cleaning, and exports continue running 100% locally in your browser.',
    connValidTitle: 'API connection verified',
    connInvalidTitle:
      'API key rejected by server. Analytics still run 100% locally. Click to update key.',
    connUnreachableTitle: 'API server unreachable. Analytics continue running locally.',
    connCheckingTitle: 'Checking API key...',
    connMissingTitle: 'Configure LLM API key',
    offlineBanner:
      'Local Mode (Offline) — DuckDB-WASM, SQL, and BI Dashboards continue running 100% on your device.',
    swUpdateBanner: 'A new version of Tabula is available.',
    swUpdateBtn: 'Reload',
    themeToDark: 'Switch to Dark Mode',
    themeToLight: 'Switch to Light Mode',
    evalBtn: 'Evaluate',
    loadingBi: 'Loading Tabula BI Studio...',

    heroTitle: 'Analyze your data locally.',
    heroSubtitle:
      'Upload CSV, Excel, Parquet, or type your request below — raw rows never leave your browser.',
    heroUploadBtn: 'Choose Data File',
    heroUploading: 'Processing data...',
    heroEngineLoading: 'Initializing DuckDB engine...',
    heroPasteTip: 'Or paste (Ctrl+V) directly from Excel / Google Sheets, or type: "try with sample data"',
    heroRestoreBtn: 'Restore Last Session',
    heroDeleteSaved: 'Clear',
    inputPlaceholderReady: 'Ask for insights, trends, comparisons, or charts...',
    inputPlaceholderNoTable: 'Type a command (e.g. "try with sample data") or paste an Excel table...',
    inputSend: 'Send',
    inputStop: 'Stop',
    inputUploadTooltip: 'Upload data file (CSV, Excel, Parquet, JSON)',
    privacyLink: 'Privacy Policy',

    biTitleDefault: 'Tabula BI Dashboard Studio',
    biAddWidget: '+ Add Widget',
    biConnectors: 'Data Sources & Auto-Refresh',
    biVisualJoin: 'Join 2 Tables',
    biWhiteLabel: 'White-Label',
    biPresentationMode: 'Presentation Mode',
    biExitPresentation: 'Exit Presentation (Esc)',
    biShareWa: 'Share WA',
    biDownloadPng: 'Download PNG',
    biRenderingPng: 'Rendering PNG...',
    biViewerLink: 'Viewer Link',
    biSaveTemplate: 'Save Template',
    biLoadTemplate: 'Load Template',
    biPrintPdf: 'Export PDF',
    biRoleEditor: 'Role: Editor',
    biRoleViewer: 'Role: Viewer',
    biNewWorkspace: '+ Workspace',
    biSharedBannerPrefix: 'Read-Only Viewer Mode — Shared from workspace',
    biOpenMyWorkspace: 'Open My Workspace',
    biEmptyTitle: 'Interactive BI Dashboard Ready to Use',
    biEmptySubtitle:
      'Upload a local file, paste a public Google Sheets link, or launch one of the industry templates below in 1 click.',
    biEmptyUploadBtn: 'Upload CSV / Excel / Parquet',
    biEmptyConnectBtn: 'Connect Google Sheets / API / DB',
    biPresetHeading: 'Choose an Industry Template (1-Click Demo)',
    biJoinTitle: 'Visual Multi-Table Auto-Join (No SQL Required)',
    biJoinSubtitle:
      'Merge 2 datasets (e.g. Sales + Branch Targets) on a key column into a new combined table in local DuckDB.',
    biJoinUploadSecond: '+ Upload 2nd Table',
    biJoinSingleTableHint:
      'Only 1 table is loaded right now. Upload a 2nd file or auto-generate a companion target table to test Visual Join immediately.',
    biJoinCreateCompanionBtn: 'Create Companion Target Table (1-Click)',
    biJoinLeftTable: 'Primary Table (Left)',
    biJoinLeftKey: 'Left Key Column',
    biJoinType: 'Join Type',
    biJoinRightTable: 'Secondary Table (Right)',
    biJoinRightKey: 'Right Key Column',
    biJoinExecuteBtn: 'Join Tables Now',
    biJoinExecutingBtn: 'Joining...',
    biClose: 'Close',
    biGlobalFilters: 'Global Filters',
    biResetFilters: 'Reset Filters',
    biActiveTable: 'Active Table',
  },
};

export const PRESET_LABELS_EN: Record<
  'sales' | 'finance' | 'operations' | 'academic',
  { label: string; tagline: string }
> = {
  sales: {
    label: 'Sales & Revenue',
    tagline: 'Track revenue, top branches, product mix, and monthly trends.',
  },
  finance: {
    label: 'Finance & Cashflow',
    tagline: 'Monitor income, expenses, net balance, and division budgets.',
  },
  operations: {
    label: 'Operations & CS',
    tagline: 'Track ticket SLA, response times, and customer satisfaction.',
  },
  academic: {
    label: 'Academic & Research',
    tagline: 'Clean sample dataset for university research & thesis defense.',
  },
};
