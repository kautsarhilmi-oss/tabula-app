import type { DuckDBSession, QueryPlanDiagnostics } from '../types';
import { validateReadOnlySQL } from './runSQL';

const KNOWN_OPERATORS = [
  'SEQ_SCAN',
  'PROJECTION',
  'FILTER',
  'HASH_GROUP_BY',
  'PERFECT_HASH_GROUP_BY',
  'UNGROUPED_AGGREGATE',
  'ORDER_BY',
  'TOP_N',
  'HASH_JOIN',
  'NESTED_LOOP_JOIN',
  'PIECEWISE_MERGE_JOIN',
  'WINDOW',
  'DISTINCT',
  'LIMIT',
];

export async function explainSQL(
  session: DuckDBSession,
  sql: string
): Promise<QueryPlanDiagnostics> {
  const cleanedSql = sql.trim();
  validateReadOnlySQL(cleanedSql);

  const startMs = performance.now();
  const explainResult = await session.conn.query(`EXPLAIN ${cleanedSql}`);
  const explainLatencyMs = Math.max(1, Math.round(performance.now() - startMs));

  const rawRows = explainResult.toArray() as Array<Record<string, unknown>>;
  const planParts: string[] = [];

  for (const r of rawRows) {
    const key = String(r.explain_key ?? '');
    const val = String(r.explain_value ?? '');
    if (key || val) {
      planParts.push(`${key ? `[${key}]\n` : ''}${val}`);
    }
  }

  const planText = planParts.join('\n').trim();
  const detectedOperators = KNOWN_OPERATORS.filter((op) =>
    planText.toUpperCase().includes(op)
  );

  // Extract table names appearing near SEQ_SCAN
  const scanRegex = /SEQ_SCAN\s+([a-zA-Z0-9_]+)/gi;
  const scanTables = new Set<string>();
  let match: RegExpExecArray | null = scanRegex.exec(planText);
  while (match !== null) {
    if (match[1]) {
      scanTables.add(match[1]);
    }
    match = scanRegex.exec(planText);
  }

  return {
    sql: cleanedSql,
    planText,
    detectedOperators,
    estimatedScanTables: Array.from(scanTables),
    explainLatencyMs,
  };
}
