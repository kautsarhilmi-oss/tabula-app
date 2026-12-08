import { describe, expect, it } from 'vitest';
import { createBlobReader, SheetReader } from '@xlsxflow/core';
import { createExcelWorkbookBlob, normalizeExcelSheetName } from './extractMermaidBlocks';

describe('Excel workbook export', () => {
  it('writes multiple sheets and preserves formulas for spreadsheet recalculation', async () => {
    const blob = await createExcelWorkbookBlob([
      { name: 'Data', rows: [['Amount'], [10], [20]] },
      { name: 'Summary', rows: [['Total'], [{ value: null, formula: '=SUM(Data!A2:A3)' }]] },
    ], 'test.xlsx');
    const reader = new SheetReader();
    const workbook = await reader.readWorkbook(createBlobReader(blob));
    expect(workbook.sheets.map((sheet) => sheet.name)).toEqual(['Data', 'Summary']);

    const result = await reader.parse(createBlobReader(blob), { sheetName: 'Summary', formulas: true });
    const parsedRows = [];
    for await (const row of result) parsedRows.push(row);
    expect(parsedRows[1]?.formulas?.[0]).toBe('SUM(Data!A2:A3)');
  });

  it('sanitizes invalid and duplicate worksheet names', () => {
    expect(normalizeExcelSheetName('sales/data')).toBe('sales_data');
    expect(normalizeExcelSheetName('sales_data', ['sales_data'])).toBe('sales_data_2');
  });
});
