import React, { useState } from 'react';
import type {
  ExplainQueryPlanArgs,
  RunSqlArgs,
  ToolCallTrace,
} from '../../core/types';

export interface TraceEntryProps {
  trace: ToolCallTrace;
  index: number;
}

export function TraceEntry({ trace, index }: TraceEntryProps): React.ReactElement {
  const [showRawJson, setShowRawJson] = useState<boolean>(false);
  const isSql =
    trace.toolName === 'run_sql' || trace.toolName === 'explain_query_plan';
  const sqlQuery =
    trace.toolName === 'run_sql'
      ? (trace.args as RunSqlArgs).sql
      : trace.toolName === 'explain_query_plan'
        ? (trace.args as ExplainQueryPlanArgs).sql
        : undefined;

  return (
    <div
      style={{
        border: `1px solid ${trace.isError ? 'var(--badge-red-border)' : 'var(--border-light)'}`,
        borderRadius: '6px',
        backgroundColor: 'var(--bg-card)',
        marginBottom: '8px',
        overflow: 'hidden',
      }}
    >
      <div
        style={{
          padding: '6px 10px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          backgroundColor: 'var(--bg-muted)',
          fontSize: '11.5px',
          gap: '8px',
          flexWrap: 'wrap',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <span
            style={{
              padding: '1.5px 6px',
              borderRadius: '4px',
              backgroundColor: trace.isError
                ? 'var(--badge-red-bg)'
                : isSql
                  ? 'var(--badge-blue-bg)'
                  : 'var(--bg-subtle)',
              color: trace.isError ? 'var(--badge-red-text)' : isSql ? 'var(--badge-blue-text)' : 'var(--text-secondary)',
              fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
              fontSize: '10.5px',
              fontWeight: 600,
            }}
          >
            Langkah {index + 1}: {trace.toolName}
          </span>
          <span style={{ color: 'var(--text-secondary)' }}>{trace.resultSummary}</span>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <span style={{ color: 'var(--text-muted)', fontSize: '11px' }}>
            {trace.durationMs} ms
          </span>
          <button
            type="button"
            onClick={() => setShowRawJson((prev) => !prev)}
            style={{
              border: '1px solid var(--border-strong)',
              backgroundColor: 'var(--bg-card)',
              color: 'var(--text-secondary)',
              fontSize: '10.5px',
              padding: '1.5px 7px',
              borderRadius: '4px',
              cursor: 'pointer',
            }}
          >
            {showRawJson ? 'Sembunyikan JSON' : 'JSON'}
          </button>
        </div>
      </div>

      {sqlQuery && (
        <pre
          style={{
            margin: 0,
            padding: '9px 12px',
            backgroundColor: 'var(--bg-card)',
            borderTop: '1px solid var(--border-light)',
            color: 'var(--text-primary)',
            fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
            fontSize: '11.5px',
            whiteSpace: 'pre-wrap',
            overflowX: 'auto',
          }}
        >
          {sqlQuery}
        </pre>
      )}

      {trace.rawResult.kind === 'inspect_schema' &&
        trace.rawResult.tables.map((tbl) => {
          const nullCols = tbl.columns.filter((c) => c.nullCount > 0);
          return (
            <pre
              key={tbl.tableName}
              style={{
                margin: 0,
                padding: '9px 12px',
                backgroundColor: 'var(--bg-muted)',
                borderTop: '1px solid var(--border-light)',
                color: 'var(--text-secondary)',
                fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
                fontSize: '11px',
                whiteSpace: 'pre-wrap',
                maxHeight: '220px',
                overflowY: 'auto',
                overflowX: 'auto',
              }}
            >
              {`Tabel: ${tbl.tableName} — Ukuran: (${tbl.rowCount.toLocaleString()} baris, ${tbl.columns.length} kolom)\nKolom: [${tbl.columns.map((c) => `'${c.name}' (${c.type})`).join(', ')}]\nNilai Kosong: ${
                nullCols.length === 0
                  ? 'Tidak ada (100% lengkap)'
                  : nullCols.map((c) => `${c.name}: ${c.nullCount}`).join(', ')
              }`}
            </pre>
          );
        })}

      {trace.rawResult.kind === 'run_sql' &&
        trace.rawResult.result.rows.length > 0 && (
          <pre
            style={{
              margin: 0,
              padding: '9px 12px',
              backgroundColor: 'var(--bg-muted)',
              borderTop: '1px solid var(--border-light)',
              color: 'var(--text-body)',
              fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
              fontSize: '11px',
              maxHeight: '180px',
              overflowY: 'auto',
              overflowX: 'auto',
            }}
          >
            {JSON.stringify(trace.rawResult.result.rows.slice(0, 15), null, 2)}
          </pre>
        )}

      {trace.rawResult.kind === 'audit_data_quality' && (
        <pre
          style={{
            margin: 0,
            padding: '9px 12px',
            backgroundColor: 'var(--bg-muted)',
            borderTop: '1px solid var(--border-light)',
            color: 'var(--text-secondary)',
            fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
            fontSize: '11px',
            whiteSpace: 'pre-wrap',
            maxHeight: '180px',
            overflowY: 'auto',
          }}
        >
          {`Tabel: ${trace.rawResult.report.tableName} • Skor Kebersihan: ${trace.rawResult.report.hygieneScorePercent}%\nTotal Baris: ${trace.rawResult.report.totalRows.toLocaleString()} | Baris Duplikat: ${trace.rawResult.report.duplicateRowCount.toLocaleString()} (${trace.rawResult.report.duplicateRowPercentage}%)\nKolom dengan Outlier (1.5×IQR): ${trace.rawResult.report.columns
            .filter((c) => c.outlierCount > 0)
            .map((c) => `${c.columnName} (${c.outlierCount.toLocaleString()} baris, ${c.outlierPercentage}%)`)
            .join(', ') || 'Tidak ada'}`}
        </pre>
      )}

      {trace.rawResult.kind === 'analyze_correlations' && (
        <pre
          style={{
            margin: 0,
            padding: '9px 12px',
            backgroundColor: 'var(--bg-muted)',
            borderTop: '1px solid var(--border-light)',
            color: 'var(--text-secondary)',
            fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
            fontSize: '11px',
            whiteSpace: 'pre-wrap',
            maxHeight: '180px',
            overflowY: 'auto',
          }}
        >
          {`Target: ${trace.rawResult.report.targetColumn ?? 'Antar Kolom Numerik'}\nKorelasi Terkuat:\n${trace.rawResult.report.correlations
            .slice(0, 10)
            .map(
              (item, idx) =>
                `  ${idx + 1}. ${item.featureB} vs ${item.featureA}: r = ${item.pearsonR} (${item.strength} ${item.direction}, n=${item.sampleSize.toLocaleString()})`
            )
            .join('\n')}`}
        </pre>
      )}

      {trace.rawResult.kind === 'test_hypothesis' && (
        <pre
          style={{
            margin: 0,
            padding: '9px 12px',
            backgroundColor: 'var(--bg-muted)',
            borderTop: '1px solid var(--border-light)',
            color: 'var(--text-secondary)',
            fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
            fontSize: '11px',
            whiteSpace: 'pre-wrap',
            maxHeight: '180px',
            overflowY: 'auto',
          }}
        >
          {`Perbandingan Kelompok: "${trace.rawResult.report.groupColumn}" (${trace.rawResult.report.groupAValue} vs ${trace.rawResult.report.groupBValue})\nHasil Uji Welch's t-Test & Cohen's d:\n${trace.rawResult.report.results
            .slice(0, 10)
            .map(
              (item, idx) =>
                `  ${idx + 1}. ${item.featureName}: rataA=${item.meanA} vs rataB=${item.meanB} | selisih=${item.meanDiff} | t=${item.welchT} (df=${item.degreesOfFreedom}), p=${item.pValue}, Cohen's d=${item.cohensD}`
            )
            .join('\n')}`}
        </pre>
      )}

      {trace.rawResult.kind === 'explain_query_plan' && (
        <pre
          style={{
            margin: 0,
            padding: '9px 12px',
            backgroundColor: 'var(--bg-muted)',
            borderTop: '1px solid var(--border-light)',
            color: 'var(--text-secondary)',
            fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
            fontSize: '11px',
            whiteSpace: 'pre-wrap',
            maxHeight: '200px',
            overflowY: 'auto',
          }}
        >
          {trace.rawResult.diagnostics.planText}
        </pre>
      )}

      {showRawJson && (
        <pre
          style={{
            margin: 0,
            padding: '9px 12px',
            backgroundColor: 'var(--bg-subtle)',
            borderTop: '1px solid var(--border-light)',
            color: 'var(--text-secondary)',
            fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
            fontSize: '11px',
            maxHeight: '240px',
            overflowY: 'auto',
            overflowX: 'auto',
          }}
        >
          {JSON.stringify(trace.rawResult, null, 2)}
        </pre>
      )}
    </div>
  );
}
