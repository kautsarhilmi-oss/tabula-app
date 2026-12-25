import { expect, test } from '@playwright/test';

test.describe('Tabula End-to-End Smoke Test', () => {
  test('loads DuckDB-WASM, uploads CSV, runs SQL, resets workspace, and restores last session', async ({
    page,
  }) => {
    await page.goto('/');

    // 1. Verify clean landing screen without removed demo/+2/Shift+Enter clutter
    await expect(page.getByText('Tabula', { exact: true })).toBeVisible();
    const chooseFileBtn = page.getByRole('button', {
      name: /Pilih Excel \/ CSV \/ Parquet \/ JSON/i,
    });
    await expect(chooseFileBtn).toBeVisible();
    await expect(chooseFileBtn).toBeEnabled({ timeout: 25_000 });
    await expect(page.getByRole('button', { name: /Coba dengan Data Contoh/i })).toHaveCount(0);
    await expect(page.getByRole('button', { name: /Mode Demo Sidang/i })).toHaveCount(0);
    await expect(page.getByText(/Shift\+Enter baris baru/i)).toHaveCount(0);

    // 2. Upload real dataset into in-browser DuckDB-WASM
    const fileChooserPromise = page.waitForEvent('filechooser');
    await chooseFileBtn.click();
    const fileChooser = await fileChooserPromise;
    await fileChooser.setFiles('datasets/DATASET_UJI_LENGKAP_TESIS.csv');

    // 3. Verify Dataset Overview card and Parquet/CSV header export buttons render cleanly
    await expect(page.getByText('Ringkasan Tabel')).toBeVisible({ timeout: 20_000 });
    await expect(page.getByRole('button', { name: 'Parquet', exact: true })).toBeVisible();

    // 4. Open SQL Console and execute a live DuckDB query in-browser
    await page.getByRole('button', { name: /Konsol SQL/i }).click();
    const runSqlBtn = page.getByRole('button', { name: /Jalankan SQL/i });
    await expect(runSqlBtn).toBeVisible();
    await runSqlBtn.click();
    await expect(page.getByText(/Selesai dalam/i)).toBeVisible({ timeout: 10_000 });

    // 5. Click Reset and verify "Pulihkan Sesi Terakhir" recovers the dataset from IndexedDB
    await page.getByRole('button', { name: 'Reset', exact: true }).click();
    const restoreBtn = page.getByRole('button', {
      name: /Pulihkan Sesi Terakhir \(DATASET_UJI_LENGKAP_TESIS\.csv\)/i,
    });
    await expect(restoreBtn).toBeVisible({ timeout: 15_000 });
    await expect(restoreBtn).toBeEnabled({ timeout: 25_000 });
    await restoreBtn.click();
    await expect(page.getByText('Ringkasan Tabel')).toBeVisible({ timeout: 20_000 });

    // 6. Open Audit Sistem modal and verify PDF export button is accessible
    await page.getByRole('button', { name: /Audit Sistem/i }).click();
    await expect(
      page.getByText('Audit Performa, Keamanan Privasi & Akurasi Sistem')
    ).toBeVisible();
    await expect(page.getByRole('button', { name: /Cetak PDF \+ Grafik/i })).toBeVisible();
  });
});
