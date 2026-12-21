import React, { useCallback, useMemo, useState } from 'react';
import type { RowObject } from '../../core/types';

export interface DataTableProps {
  rows: RowObject[];
  parseError?: string;
}

export function DataTable({ rows, parseError }: DataTableProps): React.ReactElement {
  const [sortCol, setSortCol] = useState<string | null>(null);
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');
  const [filterText, setFilterText] = useState<string>('');
  const [showBars, setShowBars] = useState<boolean>(true);
  const [copied, setCopied] = useState<boolean>(false);

  const columns = useMemo<string[]>(() => {
    const colSet = new Set<string>();
    for (const row of rows) {
      for (const key of Object.keys(row)) {
        colSet.add(key);
      }
    }
    return Array.from(colSet);
  }, [rows]);

  const numericColumns = useMemo<Set<string>>(() => {
    const set = new Set<string>();
    for (const col of columns) {
      let numCount = 0;
      let nonNullCount = 0;
      for (const row of rows) {
        const v = row[col];
        if (v !== null && v !== undefined) {
          nonNullCount += 1;
          if (typeof v === 'number' && Number.isFinite(v)) {
            numCount += 1;
          }
        }
      }
      if (nonNullCount > 0 && numCount === nonNullCount) {
        set.add(col);
      }
    }
    return set;
  }, [columns, rows]);

  const columnMaxAbs = useMemo<Record<string, number>>(() => {
    const map: Record<string, number> = {};
    for (const col of numericColumns) {
      let maxVal = 0;
      for (const row of rows) {
        const v = row[col];
        if (typeof v === 'number' && Number.isFinite(v)) {
          maxVal = Math.max(maxVal, Math.abs(v));
        }
      }
      map[col] = maxVal;
    }
    return map;
  }, [numericColumns, rows]);

  const processedRows = useMemo<RowObject[]>(() => {
    const query = filterText.trim().toLowerCase();
    const filtered = query
      ? rows.filter((r) =>
          columns.some((col) =>
            String(r[col] ?? '')
              .toLowerCase()
              .includes(query)
          )
        )
      : [...rows];

    if (!sortCol) {
      return filtered;
    }

    return filtered.sort((a, b) => {
      const va = a[sortCol];
      const vb = b[sortCol];
      if (va === vb) return 0;
      if (va === null || va === undefined) return 1;
      if (vb === null || vb === undefined) return -1;

      if (typeof va === 'number' && typeof vb === 'number') {
        return sortDir === 'asc' ? va - vb : vb - va;
      }
      const sa = String(va);
      const sb = String(vb);
      return sortDir === 'asc' ? sa.localeCompare(sb) : sb.localeCompare(sa);
    });
  }, [columns, filterText, rows, sortCol, sortDir]);

  const handleToggleSort = useCallback(
    (col: string): void => {
      if (sortCol === col) {
        setSortDir((prev) => (prev === 'asc' ? 'desc' : 'asc'));
      } else {
        setSortCol(col);
        setSortDir('desc');
      }
    },
    [sortCol]
  );

  const buildCsvString = useCallback((): string => {
    const escapeCell = (v: unknown): string => {
      const str = v === null || v === undefined ? '' : String(v);
      return str.includes(',') || str.includes('"') || str.includes('\n')
        ? `"${str.replace(/"/g, '""')}"`
        : str;
    };
    const headerLine = columns.map(escapeCell).join(',');
    const bodyLines = processedRows.map((row) =>
      columns.map((col) => escapeCell(row[col])).join(',')
    );
    return ['\uFEFF' + headerLine, ...bodyLines].join('\r\n');
  }, [columns, processedRows]);

  const handleCopyCsv = useCallback((): void => {
    if (columns.length === 0 || processedRows.length === 0) {
      return;
    }
    void navigator.clipboard.writeText(buildCsvString());
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  }, [buildCsvString, columns.length, processedRows.length]);

  const handleDownloadCsv = useCallback((): void => {
    if (columns.length === 0 || processedRows.length === 0) {
      return;
    }
    const csvContent = buildCsvString();
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `tabel-hasil-${Date.now()}.csv`;
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);
    URL.revokeObjectURL(url);
  }, [buildCsvString, columns.length, processedRows.length]);

  if (parseError) {
    return (
      <div
        style={{
          margin: '12px 0',
          padding: '10px 12px',
          borderRadius: '8px',
          backgroundColor: 'var(--badge-red-bg)',
          border: '1px solid var(--badge-red-border)',
          color: 'var(--badge-red-text)',
          fontSize: '12px',
        }}
      >
        {parseError}
      </div>
    );
  }

  if (rows.length === 0 || columns.length === 0) {
    return (
      <div
        style={{
          margin: '12px 0',
          padding: '10px 14px',
          borderRadius: '8px',
          backgroundColor: 'var(--bg-muted)',
          border: '1px solid var(--border-light)',
          color: 'var(--text-muted)',
          fontSize: '12px',
        }}
      >
        Tidak ada baris data yang ditampilkan (0 baris).
      </div>
    );
  }

  return (
    <div
      style={{
        margin: '14px 0',
        borderRadius: '8px',
        border: '1px solid var(--border-light)',
        backgroundColor: 'var(--bg-card)',
        overflow: 'hidden',
      }}
    >
      {/* Clean Spreadsheet Grid Toolbar */}
      <div
        style={{
          padding: '8px 12px',
          backgroundColor: 'var(--bg-muted)',
          borderBottom: '1px solid var(--border-light)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: '8px',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <span
            style={{
              fontSize: '11.5px',
              fontWeight: 600,
              color: 'var(--text-secondary)',
            }}
          >
            Tabel Data ({processedRows.length} baris)
          </span>
          <span style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
            Klik judul kolom untuk mengurutkan
          </span>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
          {rows.length > 4 && (
            <input
              type="text"
              value={filterText}
              onChange={(e) => setFilterText(e.target.value)}
              placeholder="Cari data..."
              style={{
                padding: '3px 8px',
                borderRadius: '5px',
                border: '1px solid var(--border-strong)',
                backgroundColor: 'var(--bg-card)',
                color: 'var(--text-primary)',
                fontSize: '11px',
                width: '130px',
                outline: 'none',
              }}
            />
          )}

          {numericColumns.size > 0 && (
            <button
              type="button"
              onClick={() => setShowBars((prev) => !prev)}
              style={{
                padding: '3px 8px',
                borderRadius: '5px',
                border: '1px solid var(--border-strong)',
                backgroundColor: showBars ? 'var(--badge-blue-bg)' : 'var(--bg-card)',
                color: showBars ? 'var(--badge-blue-text)' : 'var(--text-secondary)',
                fontSize: '11px',
                fontWeight: 500,
                cursor: 'pointer',
              }}
            >
              {showBars ? 'Bar Visual: Aktif' : 'Bar Visual: Nonaktif'}
            </button>
          )}

          <button
            type="button"
            onClick={handleCopyCsv}
            style={{
              padding: '3px 9px',
              borderRadius: '5px',
              border: '1px solid var(--border-strong)',
              backgroundColor: 'var(--bg-card)',
              color: copied ? 'var(--badge-green-text)' : 'var(--text-secondary)',
              fontSize: '11px',
              fontWeight: 500,
              cursor: 'pointer',
            }}
          >
            {copied ? 'Tersalin ✓' : 'Salin CSV'}
          </button>

          <button
            type="button"
            onClick={handleDownloadCsv}
            title="Unduh tabel ini dalam format .csv"
            style={{
              padding: '3px 10px',
              borderRadius: '5px',
              border: '1px solid var(--border-strong)',
              backgroundColor: 'var(--bg-card)',
              color: 'var(--text-primary)',
              fontSize: '11px',
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            Unduh CSV
          </button>
        </div>
      </div>

      <div style={{ overflowX: 'auto', maxHeight: '380px', overflowY: 'auto' }}>
        <table
          style={{
            width: '100%',
            borderCollapse: 'collapse',
            fontSize: '12.5px',
          }}
        >
          <thead>
            <tr style={{ backgroundColor: 'var(--bg-muted)', position: 'sticky', top: 0, zIndex: 2 }}>
              {columns.map((col) => {
                const isNum = numericColumns.has(col);
                const isSorted = sortCol === col;
                return (
                  <th
                    key={col}
                    onClick={() => handleToggleSort(col)}
                    style={{
                      padding: '8px 12px',
                      borderBottom: '1px solid var(--border-light)',
                      color: isSorted ? '#2563eb' : 'var(--text-secondary)',
                      fontWeight: 600,
                      textAlign: isNum ? 'right' : 'left',
                      whiteSpace: 'nowrap',
                      cursor: 'pointer',
                      userSelect: 'none',
                    }}
                  >
                    <span>{col}</span>
                    <span style={{ marginLeft: '5px', fontSize: '10px', opacity: isSorted ? 1 : 0.45 }}>
                      {isSorted ? (sortDir === 'asc' ? '▲' : '▼') : '⇅'}
                    </span>
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {processedRows.map((row, rowIdx) => (
              <tr
                key={rowIdx}
                style={{
                  backgroundColor: rowIdx % 2 === 0 ? 'var(--bg-card)' : 'var(--bg-muted)',
                }}
              >
                {columns.map((col) => {
                  const val = row[col];
                  const isNum = numericColumns.has(col);
                  let displayVal = '—';
                  if (typeof val === 'number') {
                    displayVal = Number.isInteger(val)
                      ? val.toLocaleString()
                      : val.toLocaleString(undefined, { maximumFractionDigits: 3 });
                  } else if (val !== null && val !== undefined) {
                    displayVal = String(val);
                  }

                  const maxAbs = columnMaxAbs[col] ?? 0;
                  const barRatio =
                    showBars && isNum && typeof val === 'number' && maxAbs > 0
                      ? Math.min(100, Math.round((Math.abs(val) / maxAbs) * 100))
                      : 0;
                  const isNegative = typeof val === 'number' && val < 0;

                  return (
                    <td
                      key={col}
                      style={{
                        position: 'relative',
                        padding: '8px 12px',
                        borderBottom: '1px solid var(--border-subtle)',
                        color:
                          val === null
                            ? 'var(--text-muted)'
                            : isNum
                              ? isNegative
                                ? 'var(--badge-red-text)'
                                : 'var(--text-primary)'
                              : 'var(--text-body)',
                        textAlign: isNum ? 'right' : 'left',
                        fontVariantNumeric: isNum ? 'tabular-nums' : 'normal',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      {barRatio > 0 && (
                        <div
                          style={{
                            position: 'absolute',
                            top: '4px',
                            bottom: '4px',
                            right: '4px',
                            width: `${barRatio * 0.72}%`,
                            borderRadius: '3px',
                            backgroundColor: isNegative
                              ? 'rgba(220, 38, 38, 0.1)'
                              : 'rgba(37, 99, 235, 0.1)',
                            pointerEvents: 'none',
                          }}
                        />
                      )}
                      <span style={{ position: 'relative', zIndex: 1 }}>{displayVal}</span>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
