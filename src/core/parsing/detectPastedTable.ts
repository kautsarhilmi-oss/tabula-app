/**
 * Detects whether pasted or typed text contains structured tabular rows
 * (such as TSV copied directly from Microsoft Excel / Google Sheets, CSV,
 * semicolon-CSV, or Markdown pipe tables) and converts it into an in-memory File
 * ready for DuckDB-WASM ingestion.
 */

export interface DetectedPastedTable {
  file: File;
  rowCountEstimate: number;
  columnCount: number;
  delimiterLabel: 'TSV (Excel/Sheets)' | 'CSV' | 'Pipe Table';
  remainingPrompt: string;
}

function splitUnquoted(line: string, delimiter: string): string[] {
  const cells: string[] = [];
  let current = '';
  let inQuotes = false;

  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i]!;
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
      continue;
    }
    if (ch === delimiter && !inQuotes) {
      cells.push(current.trim());
      current = '';
      continue;
    }
    current += ch;
  }
  cells.push(current.trim());
  return cells;
}

function escapeCsvCell(val: string): string {
  if (/[",\r\n]/.test(val)) {
    return `"${val.replace(/"/g, '""')}"`;
  }
  return val;
}

function looksLikeHeaderRow(cells: string[]): boolean {
  if (cells.length < 2) return false;
  // Reject if any header cell is an entire prose paragraph (> 48 chars)
  if (cells.some((c) => c.length > 48)) return false;
  const nonEmpty = cells.filter((c) => c.length > 0);
  if (nonEmpty.length < 2) return false;
  // At least one header cell should contain letters (not pure numbers)
  return nonEmpty.some((c) => /[a-zA-Z]/.test(c));
}

export function extractPastedTabularFile(rawText: string): DetectedPastedTable | null {
  const normalized = rawText.replace(/\r\n/g, '\n').trim();
  if (!normalized || !normalized.includes('\n')) {
    return null;
  }

  const allLines = normalized.split('\n');

  // 1. Check for Markdown / pipe-delimited table block
  const pipeLineIndices: number[] = [];
  allLines.forEach((line, idx) => {
    const t = line.trim();
    if (t.includes('|') && t.split('|').filter((s) => s.trim().length > 0).length >= 2) {
      pipeLineIndices.push(idx);
    }
  });

  if (pipeLineIndices.length >= 3) {
    const firstIdx = pipeLineIndices[0]!;
    const lastIdx = pipeLineIndices[pipeLineIndices.length - 1]!;
    const block = allLines
      .slice(firstIdx, lastIdx + 1)
      .map((l) => l.trim())
      .filter((l) => l.length > 0 && !/^[\s|:-]+$/.test(l));

    if (block.length >= 2) {
      const parsedRows = block.map((line) =>
        line
          .replace(/^\|/, '')
          .replace(/\|$/, '')
          .split('|')
          .map((c) => c.trim())
      );
      const header = parsedRows[0] ?? [];
      if (
        looksLikeHeaderRow(header) &&
        parsedRows.slice(1).every((r) => r.length === header.length)
      ) {
        const csvText = parsedRows
          .map((row) => row.map(escapeCsvCell).join(','))
          .join('\r\n');
        const remaining = [
          ...allLines.slice(0, firstIdx),
          ...allLines.slice(lastIdx + 1),
        ]
          .join(' ')
          .trim();

        return {
          file: new File([csvText], 'data_tempel_tabel.csv', { type: 'text/csv' }),
          rowCountEstimate: parsedRows.length - 1,
          columnCount: header.length,
          delimiterLabel: 'Pipe Table',
          remainingPrompt: remaining,
        };
      }
    }
  }

  // 2. Check for TSV (Excel / Google Sheets copy-paste) or CSV / Semicolon-CSV
  const candidates: Array<{
    delim: string;
    minRows: number;
    label: 'TSV (Excel/Sheets)' | 'CSV';
    ext: string;
  }> = [
    { delim: '\t', minRows: 2, label: 'TSV (Excel/Sheets)', ext: 'tsv' },
    { delim: ';', minRows: 3, label: 'CSV', ext: 'csv' },
    { delim: ',', minRows: 3, label: 'CSV', ext: 'csv' },
  ];

  for (const cand of candidates) {
    // Find contiguous block of lines split by cand.delim with >= 2 columns
    let bestStart = -1;
    let bestRows: string[][] = [];

    for (let start = 0; start < allLines.length; start += 1) {
      const startLine = (allLines[start] ?? '').trim();
      if (!startLine || !startLine.includes(cand.delim)) continue;

      const headerCells = splitUnquoted(startLine, cand.delim);
      if (!looksLikeHeaderRow(headerCells)) continue;

      const expectedCols = headerCells.length;
      const collected: string[][] = [headerCells];

      for (let j = start + 1; j < allLines.length; j += 1) {
        const rowLine = (allLines[j] ?? '').trim();
        if (!rowLine) continue;
        const cells = splitUnquoted(rowLine, cand.delim);
        if (cells.length !== expectedCols) {
          break;
        }
        collected.push(cells);
      }

      if (collected.length >= cand.minRows && collected.length > bestRows.length) {
        bestStart = start;
        bestRows = collected;
      }
    }

    if (bestStart >= 0 && bestRows.length >= cand.minRows) {
      // Find end index in allLines matching bestRows
      let matchedCount = 0;
      let endIdx = bestStart;
      for (let j = bestStart; j < allLines.length && matchedCount < bestRows.length; j += 1) {
        if ((allLines[j] ?? '').trim().length > 0) {
          matchedCount += 1;
          endIdx = j;
        }
      }

      const csvContent = bestRows
        .map((row) => row.map(escapeCsvCell).join(','))
        .join('\r\n');

      const remaining = [
        ...allLines.slice(0, bestStart),
        ...allLines.slice(endIdx + 1),
      ]
        .join(' ')
        .trim();

      return {
        file: new File([csvContent], `data_tempel_clipboard.csv`, {
          type: 'text/csv',
        }),
        rowCountEstimate: bestRows.length - 1,
        columnCount: bestRows[0]?.length ?? 2,
        delimiterLabel: cand.label,
        remainingPrompt: remaining,
      };
    }
  }

  return null;
}
