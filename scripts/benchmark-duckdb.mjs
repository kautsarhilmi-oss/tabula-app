import { createDuckDB, NODE_RUNTIME, DuckDBDataProtocol, VoidLogger } from '@duckdb/duckdb-wasm/dist/duckdb-node-blocking.cjs';
import { readFile, stat, writeFile, mkdir } from 'node:fs/promises';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';

const wasm = fileURLToPath(new URL('../node_modules/@duckdb/duckdb-wasm/dist/duckdb-mvp.wasm', import.meta.url));
const worker = fileURLToPath(new URL('../node_modules/@duckdb/duckdb-wasm/dist/duckdb-node-mvp.worker.cjs', import.meta.url));
const bundles = { mvp: { mainModule: wasm, mainWorker: worker } };
const db = await createDuckDB(bundles, new VoidLogger(), NODE_RUNTIME);
await db.instantiate();
db.open({ path: ':memory:' });
const conn = db.connect();
const files = ['datasets/DATASET_UJI_LENGKAP_TESIS.csv', 'datasets/DATASET_UJI_LENGKAP_TESIS.xlsx'];
const report = { benchmarkDate: new Date().toISOString(), environment: { node: process.version, platform: process.platform, arch: process.arch }, cases: [] };
const query = async (sql) => conn.query(sql).toArray();
for (const path of files) {
  const fileStat = await stat(path);
  const started = performance.now();
  if (path.endsWith('.csv')) {
    const source = await readFile(path);
    db.registerFileBuffer('bench.csv', source);
    await query(`CREATE TABLE bench_csv AS SELECT * FROM read_csv_auto('bench.csv', header=true, sample_size=-1);`);
    await db.dropFile('bench.csv');
  } else {
    const { createBlobReader, SheetReader, sheetToJson } = await import('@xlsxflow/core');
    const source = await readFile(path);
    const file = new File([source], 'bench.xlsx');
    const reader = new SheetReader();
    const fileReader = createBlobReader(file);
    const workbook = await reader.readWorkbook(fileReader);
    const sheetName = workbook.sheets[0]?.name;
    if (!sheetName) throw new Error('No worksheet in benchmark XLSX');
    const rows = await sheetToJson(await reader.parse(fileReader, { sheetName }));
    db.registerFileText('bench-sheet.json', JSON.stringify(rows));
    await query(`CREATE TABLE bench_xlsx AS SELECT * FROM read_json_auto('bench-sheet.json');`);
    await db.dropFile('bench-sheet.json');
    await fileReader.close();
  }
  const table = path.endsWith('.csv') ? 'bench_csv' : 'bench_xlsx';
  const importMs = Math.round(performance.now() - started);
  const countStarted = performance.now();
  const [{ cnt }] = await query(`SELECT COUNT(*) AS cnt FROM ${table}`);
  const countMs = Math.round(performance.now() - countStarted);
  const aggStarted = performance.now();
  const [{ rows, mean_satisfaction, mean_delay }] = await query(`SELECT COUNT(*) AS rows, AVG(TRY_CAST(satisfaction_score AS DOUBLE)) AS mean_satisfaction, AVG(TRY_CAST(response_delay_minutes AS DOUBLE)) AS mean_delay FROM ${table}`);
  const aggregationMs = Math.round(performance.now() - aggStarted);
  report.cases.push({ file: path, bytes: fileStat.size, rows: Number(cnt), importMs, countMs, aggregationMs, checkedRows: Number(rows), meanSatisfaction: mean_satisfaction, meanResponseDelayMinutes: mean_delay, memoryRssAfterMB: Math.round(process.memoryUsage().rss / 1024 / 1024) });
  await query(`DROP TABLE ${table}`);
}
const csvPath = 'datasets/DATASET_UJI_LENGKAP_TESIS.csv';
const csvBytes = await readFile(csvPath);
const estimatedBytesPerRow = Math.max(1, Math.ceil(csvBytes.byteLength / report.cases[0].rows));
const targetRows = 250000;
const repetitions = Math.ceil(targetRows / report.cases[0].rows);
const synthetic = Buffer.concat(Array.from({ length: repetitions }, (_, part) => {
  const text = csvBytes.toString('utf8');
  const newline = text.indexOf('\n');
  const header = text.slice(0, newline + 1);
  const lines = text.slice(newline + 1).trimEnd().split('\n');
  return Buffer.from((part === 0 ? header : '') + lines.map((line, index) => line.replace(/^CUST-\d+/, `S${part}-${index.toString().padStart(6, '0')}`)).join('\n') + '\n');
}));
await writeFile('benchmark-synthetic.csv', synthetic);
try {
  const syntheticStarted = performance.now();
  db.registerFileBuffer('bench-synthetic.csv', new Uint8Array(synthetic));
  await query(`CREATE TABLE bench_synthetic AS SELECT * FROM read_csv_auto('bench-synthetic.csv', header=true, sample_size=-1);`);
  await db.dropFile('bench-synthetic.csv');
  const importMs = Math.round(performance.now() - syntheticStarted);
  const queryStarted = performance.now();
  const [{ cnt, mean_satisfaction }] = await query('SELECT COUNT(*) AS cnt, AVG(satisfaction_score) AS mean_satisfaction FROM bench_synthetic');
  report.cases.push({ file: 'benchmark synthetic copy (temporary local file)', bytes: synthetic.length, rows: Number(cnt), importMs, aggregationMs: Math.round(performance.now() - queryStarted), meanSatisfaction: mean_satisfaction, estimatedBytesPerRow });
} finally {
  try { db.dropFile('bench-synthetic.csv'); } catch { /* file may already be released */ }
  await import('node:fs/promises').then(({ rm }) => rm('benchmark-synthetic.csv', { force: true }));
  conn.close();
  db.reset();
}
const serialized = JSON.stringify(report, null, 2);
await mkdir('benchmark-results', { recursive: true });
await writeFile('benchmark-results/tabula-performance.json', serialized, 'utf8');
console.log(serialized);
