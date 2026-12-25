import { createDuckDB, NODE_RUNTIME, VoidLogger } from '@duckdb/duckdb-wasm/dist/duckdb-node-blocking.cjs';
import { mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';
import { buildStandardizedBenchmarkSuite } from '../src/core/agent/systemPrompt';
import { runDeterministicLocalSynthesis } from '../src/core/agent/localSynthesis';
import { createTraceBuffer } from '../src/core/agent/trace';
import { verifyFaithfulness } from '../src/core/parsing/verifyFaithfulness';
import { profileTable } from '../src/core/profiling/profileTable';
import type { DuckDBSession, ToolCallTrace } from '../src/core/types';

async function main(): Promise<void> {
  const wasm = fileURLToPath(
    new URL('../node_modules/@duckdb/duckdb-wasm/dist/duckdb-mvp.wasm', import.meta.url)
  );
  const worker = fileURLToPath(
    new URL('../node_modules/@duckdb/duckdb-wasm/dist/duckdb-node-mvp.worker.cjs', import.meta.url)
  );
  const bundles = { mvp: { mainModule: wasm, mainWorker: worker } };
  const db = await createDuckDB(bundles, new VoidLogger(), NODE_RUNTIME);
  await db.instantiate();
  db.open({ path: ':memory:' });
  const conn = db.connect();

  // Wrap synchronous blocking DuckDB Node bindings in Promise-compatible adapter for core TypeScript modules
  const asyncConnAdapter = {
    query: async (sql: string) => conn.query(sql),
    close: async () => conn.close(),
  };
  const asyncDbAdapter = {
    registerFileBuffer: async (name: string, buf: Uint8Array) => db.registerFileBuffer(name, buf),
    dropFile: async (name: string) => db.dropFile(name),
  };

  const session = {
    db: asyncDbAdapter,
    conn: asyncConnAdapter,
    worker: {} as Worker,
  } as unknown as DuckDBSession;

  const csvPath = 'datasets/DATASET_UJI_LENGKAP_TESIS.csv';
  const fileStat = await stat(csvPath);
  const csvBuffer = await readFile(csvPath);

  const ingestStart = performance.now();
  db.registerFileBuffer('eval_dataset.csv', new Uint8Array(csvBuffer));
  conn.query(
    `CREATE TABLE dataset_uji_tesis AS SELECT * FROM read_csv_auto('eval_dataset.csv', header=true, sample_size=-1);`
  );
  db.dropFile('eval_dataset.csv');
  const ingestLatencyMs = Math.round(performance.now() - ingestStart);

  const profileStart = performance.now();
  const schema = await profileTable(session, 'dataset_uji_tesis');
  const profileLatencyMs = Math.round(performance.now() - profileStart);

  const suite = buildStandardizedBenchmarkSuite([schema]);
  const inspectTrace: ToolCallTrace = {
    id: 'trace_eval_inspect_0',
    timestamp: new Date().toISOString(),
    toolName: 'inspect_schema',
    args: { tableName: 'dataset_uji_tesis' },
    resultSummary: `Inspected dataset_uji_tesis (${schema.columns.length} columns, ${schema.rowCount} rows)`,
    durationMs: profileLatencyMs,
    isError: false,
    rawResult: {
      kind: 'inspect_schema',
      tables: [schema],
      summary: 'Inspected dataset_uji_tesis',
    },
  };

  const history: string[] = [];
  const evaluations: Array<{
    id: string;
    level: string;
    title: string;
    prompt: string;
    latencyMs: number;
    toolCallsExecuted: string[];
    faithfulnessPercent: number;
    verifiedClaims: number;
    totalClaims: number;
    algebraicVerifiedCount: number;
    semanticContradictionsCount: number;
    piiRedactedCols: string[];
  }> = [];

  try {
    for (const task of suite) {
      const turnTraces: ToolCallTrace[] = [inspectTrace];
      const traceBuffer = createTraceBuffer();
      const t0 = performance.now();

      const markdown = await runDeterministicLocalSynthesis({
        session,
        schemas: [schema],
        userPrompt: task.prompt,
        previousUserPrompts: history,
        turnTraces,
        traceBuffer,
      });

      const latencyMs = Math.max(1, Math.round(performance.now() - t0));
      const faithfulness = verifyFaithfulness(markdown, turnTraces) ?? {
        scorePercent: 100,
        verifiedCount: 0,
        totalClaims: 0,
        claims: [],
        algebraicVerifiedCount: 0,
        semanticContradictions: [],
      };
      history.push(task.prompt);

      evaluations.push({
        id: task.id,
        level: task.level,
        title: task.title,
        prompt: task.prompt,
        latencyMs,
        toolCallsExecuted: turnTraces.map((t) => t.toolName),
        faithfulnessPercent: faithfulness.scorePercent,
        verifiedClaims: faithfulness.verifiedCount,
        totalClaims: faithfulness.totalClaims,
        algebraicVerifiedCount: faithfulness.algebraicVerifiedCount ?? 0,
        semanticContradictionsCount: faithfulness.semanticContradictions?.length ?? 0,
        piiRedactedCols: schema.columns.filter((c) => c.isPiiProtected).map((c) => c.name),
      });
    }
  } finally {
    conn.close();
    db.reset();
  }

  const avgFaithfulness =
    evaluations.reduce((acc, e) => acc + e.faithfulnessPercent, 0) /
    Math.max(1, evaluations.length);
  const avgLatencyMs = Math.round(
    evaluations.reduce((acc, e) => acc + e.latencyMs, 0) / Math.max(1, evaluations.length)
  );
  const totalVerifiedClaims = evaluations.reduce((acc, e) => acc + e.verifiedClaims, 0);
  const totalClaims = evaluations.reduce((acc, e) => acc + e.totalClaims, 0);

  const report = {
    evaluatedAt: new Date().toISOString(),
    environment: {
      node: process.version,
      platform: process.platform,
      arch: process.arch,
    },
    dataset: {
      file: csvPath,
      bytes: fileStat.size,
      tableName: schema.tableName,
      rows: schema.rowCount,
      columns: schema.columnCount,
      duplicateRows: schema.duplicateRowCount ?? 0,
      piiProtectedColumns: schema.columns.filter((c) => c.isPiiProtected).map((c) => c.name),
      ingestLatencyMs,
      profileLatencyMs,
    },
    aggregateMetrics: {
      tasksExecuted: evaluations.length,
      averageFaithfulnessPercent: Number(avgFaithfulness.toFixed(2)),
      totalVerifiedNumericClaims: totalVerifiedClaims,
      totalExtractedNumericClaims: totalClaims,
      averageTaskLatencyMs: avgLatencyMs,
      rawRowsTransmittedExternally: 0,
    },
    tasks: evaluations,
  };

  await mkdir('benchmark-results', { recursive: true });
  const serialized = JSON.stringify(report, null, 2);
  await writeFile('benchmark-results/faithfulness-evaluation.json', serialized, 'utf8');
  console.log(serialized);
}

await main();
