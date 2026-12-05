import { normalizeScalarValue } from '../duckdb/runSQL';
import type { RowObject, TableBlockMatch } from '../types';

const TABLE_BLOCK_REGEX = /```table\s*\r?\n([\s\S]*?)```/gi;

export function parseTableBlockJson(rawJson: string): {
  rows: RowObject[];
  parseError?: string;
} {
  const trimmed = rawJson.trim();
  if (!trimmed) {
    return { rows: [], parseError: 'Empty table JSON block.' };
  }

  try {
    const parsed: unknown = JSON.parse(trimmed);
    const rawArray: unknown[] = Array.isArray(parsed)
      ? parsed
      : typeof parsed === 'object' &&
          parsed !== null &&
          'rows' in parsed &&
          Array.isArray((parsed as { rows: unknown }).rows)
        ? (parsed as { rows: unknown[] }).rows
        : [];

    if (!Array.isArray(parsed) && rawArray.length === 0) {
      return {
        rows: [],
        parseError: 'Expected JSON array of row objects inside ```table block.',
      };
    }

    const rows: RowObject[] = rawArray
      .filter((item): item is Record<string, unknown> => typeof item === 'object' && item !== null)
      .map((item) => {
        const row: RowObject = {};
        for (const [k, v] of Object.entries(item)) {
          row[k] = normalizeScalarValue(v);
        }
        return row;
      });

    return { rows };
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Invalid JSON in table block.';
    return { rows: [], parseError: message };
  }
}

export function extractTableBlocks(markdown: string): TableBlockMatch[] {
  const matches: TableBlockMatch[] = [];
  const regex = new RegExp(TABLE_BLOCK_REGEX.source, 'gi');
  let match: RegExpExecArray | null = regex.exec(markdown);

  while (match !== null) {
    const rawBlock = match[0] ?? '';
    const inner = (match[1] ?? '').trim();
    const { rows, parseError } = parseTableBlockJson(inner);
    matches.push({
      index: match.index,
      rows,
      rawBlock,
      parseError,
    });
    match = regex.exec(markdown);
  }

  return matches;
}
