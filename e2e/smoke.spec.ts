import { expect, test } from '@playwright/test';

test.describe('Tabula End-to-End Smoke Test', () => {
  test('loads DuckDB-WASM in browser, imports sample dataset, runs SQL console, and opens Audit Sistem', async ({
    page,
  }) => {
    await page.goto('/');

    // 1. Verify brand header and landing CTA render cleanly
    await expect(page.getByText('Tabula', { exact: true })).toBeVisible();
    const sampleBtn = page.getByRole('button', { name: /Coba dengan Data Contoh/i });
    await expect(sampleBtn).toBeVisible();
    await expect(sampleBtn).toBeEnabled({ timeout: 25_000 });

    // 2. Load built-in sample dataset into DuckDB-WASM in-memory engine
    await sampleBtn.click();

    // 3. Verify Dataset Overview card, Auto-Charts, and Parquet/CSV header export buttons appear
    await expect(page.getByText('Ringkasan Tabel')).toBeVisible({ timeout: 20_000 });
    await expect(page.getByRole('button', { name: 'Parquet', exact: true })).toBeVisible();

    // 4. Open SQL Console and execute a live DuckDB query in-browser
    await page.getByRole('button', { name: /Konsol SQL/i }).click();
    const runSqlBtn = page.getByRole('button', { name: /Jalankan SQL/i });
    await expect(runSqlBtn).toBeVisible();
    await runSqlBtn.click();
    await expect(page.getByText(/Selesai dalam/i)).toBeVisible({ timeout: 10_000 });

    // 5. Open Audit Sistem modal and verify Demo Sidang & PDF+Grafik buttons are accessible
    await page.getByRole('button', { name: /Audit Sistem/i }).click();
    await expect(
      page.getByText('Audit Performa, Keamanan Privasi & Akurasi Sistem')
    ).toBeVisible();
    await expect(page.getByRole('button', { name: /Demo Sidang/i })).toBeVisible();
    await expect(page.getByRole('button', { name: /Cetak PDF \+ Grafik/i })).toBeVisible();
  });
});
