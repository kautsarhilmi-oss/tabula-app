import { expect, test } from '@playwright/test';

test.describe('Tabula End-to-End Smoke Test', () => {
  test('supports typing directly before upload, loads CSV, runs SQL, resets, and restores session', async ({
    page,
  }) => {
    await page.goto('/');

    // 1. Verify clean landing screen AND unlocked chat input before any upload
    await expect(page.getByText('Tabula', { exact: true })).toBeVisible();
    const chooseFileBtn = page.getByRole('button', {
      name: /Pilih Excel \/ CSV \/ Parquet \/ JSON/i,
    });
    await expect(chooseFileBtn).toBeEnabled({ timeout: 25_000 });

    const chatBox = page.getByPlaceholder(/Ketik perintah atau 'coba data contoh'/i);
    await expect(chatBox).toBeVisible();
    await expect(chatBox).toBeEnabled();

    // 2. Type natural-language command directly into chat without uploading a file first
    await chatBox.fill('coba dengan data contoh');
    await page.getByRole('button', { name: 'Jalankan', exact: true }).click();

    // 3. Verify DuckDB-WASM automatically materialized the dataset & rendered Ringkasan Tabel
    await expect(page.getByText('Ringkasan Tabel')).toBeVisible({ timeout: 20_000 });
    await expect(page.getByRole('button', { name: 'Parquet', exact: true })).toBeVisible();

    // 4. Open SQL Console and execute a live DuckDB query in-browser
    await page.getByRole('button', { name: /Konsol SQL/i }).click();
    const runSqlBtn = page.getByRole('button', { name: /Jalankan SQL/i });
    await expect(runSqlBtn).toBeVisible();
    await runSqlBtn.click();
    await expect(page.getByText(/Selesai dalam/i)).toBeVisible({ timeout: 10_000 });

    // 5. Click "+ Baru" (archives session automatically) and verify History Drawer restores the saved session
    await page.getByRole('button', { name: '+ Baru', exact: true }).click();
    const restoreBtn = page.getByRole('button', {
      name: /Pulihkan Sesi Terakhir \(data_pelanggan_contoh\.csv\)/i,
    });
    await expect(restoreBtn).toBeVisible({ timeout: 15_000 });
    await expect(restoreBtn).toBeEnabled({ timeout: 25_000 });

    // Open the mobile-friendly History Drawer and click the auto-saved session to restore it
    await page.getByRole('button', { name: /Buka Riwayat Analisis/i }).click();
    const historyDialog = page.getByRole('dialog', { name: 'Riwayat Analisis' });
    await expect(historyDialog).toBeVisible();
    await historyDialog.getByRole('button', { name: /data_pelanggan_contoh\.csv/i }).first().click();
    await expect(page.getByText('Ringkasan Tabel')).toBeVisible({ timeout: 20_000 });

    // 6. Switch to Dashboard BI Studio and verify auto-generated KPIs, Smart Insight, Global Slicers, and Connectors
    await page.getByRole('button', { name: 'Dashboard BI', exact: true }).click();
    await expect(page.getByText('Total Rekaman')).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText('Filter Slicer:')).toBeVisible();
    await page.getByRole('button', { name: /Sumber Data & Auto-Refresh/i }).click();
    await expect(page.getByText(/Konektor Sumber Data Langsung/i)).toBeVisible();

    // 7. Switch to Lab & Prep (SPSS + Power Query) and execute a local Welch's t-test
    await page.getByRole('button', { name: 'Lab & Prep', exact: true }).click();
    const runStatBtn = page.getByRole('button', { name: /Jalankan Uji Statistik/i });
    await expect(runStatBtn).toBeVisible({ timeout: 15_000 });
    await runStatBtn.click();
    await expect(page.getByRole('button', { name: /Salin Narasi APA Bab 4/i })).toBeVisible({
      timeout: 15_000,
    });

    // 8. Open Audit Sistem modal and verify PDF export button is accessible
    await page.getByRole('button', { name: /Audit Sistem/i }).click();
    await expect(
      page.getByText('Audit Performa, Keamanan Privasi & Akurasi Sistem')
    ).toBeVisible();
    await expect(page.getByRole('button', { name: /Cetak PDF \+ Grafik/i })).toBeVisible();
  });
});
