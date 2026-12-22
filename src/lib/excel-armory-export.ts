import writeXlsxFile, { type Row, type Sheet } from 'write-excel-file/universal-single-thread';
import {
  ARMORY_CATEGORIES,
  ARMORY_CATEGORY_LABELS,
  computeCategorySummaries,
  formatLoanedToList,
  getItemLoanStatus,
  groupArmoryItemsByCategory,
  type ArmorySnapshot,
} from './armory';
import type {
  ArmoryReconciliationReport,
  ReconciliationStatus,
} from './armory-reconciliation';
import { createCsvBlob, type CsvCell } from './csv-export';

export interface ArmoryExcelOptions {
  exportedAt?: Date;
  factionName?: string;
  reconciliation?: ArmoryReconciliationReport | null;
}

export interface ArmoryExcelExportResult {
  filename: string;
  sheetNames: string[];
}

const CURRENCY_FORMAT = '$#,##0;-$#,##0;$0';
const INTEGER_FORMAT = '#,##0';
const SIGNED_INTEGER_FORMAT = '+#,##0;-#,##0;0';

const HEADER_FILL = '#1C1B18';
const HEADER_TEXT = '#F5F0E4';
const SUBHEADER_FILL = '#EAE2D2';
const SUBHEADER_TEXT = '#161513';
const TOTAL_FILL = '#E2DACB';
const BORDER_COLOR = '#23211E';

/**
 * Sanitizes Excel worksheet names (max 31 chars, no `\ / ? * [ ] :`, non-empty).
 */
export function sanitizeSheetName(name: string): string {
  const cleaned = name
    .replace(/[\\/?*[\]:]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const base = cleaned || 'Sheet';
  return base.slice(0, 31).trim() || 'Sheet';
}

/**
 * Neutralizes spreadsheet formula injection prefixes (`=`, `+`, `-`, `@`, leading
 * control/whitespace + formula character, or leading tab/CR/LF) in untrusted text cells.
 */
export function sanitizeExcelText(value: string): string {
  if (!value) return value;
  const unsafe = /^[\s\u0000-\u001f\u007f]*[=+\-@＝＋－＠]/u.test(value) || /^[\t\r\n]/.test(value);
  return unsafe ? `'${value}` : value;
}

export function createArmoryExcelFilename(
  factionName?: string | null,
  exportedAt: Date = new Date(),
): string {
  const slug = (factionName ?? 'faction')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40) || 'faction';
  const dateStamp = exportedAt.toISOString().slice(0, 10);
  return `torn-armory-${slug}-${dateStamp}.xlsx`;
}

function headerCell(label: string, align: 'left' | 'right' = 'left') {
  return {
    value: label,
    type: String as StringConstructor,
    fontWeight: 'bold' as const,
    backgroundColor: HEADER_FILL,
    textColor: HEADER_TEXT,
    align,
    bottomBorderStyle: 'medium' as const,
    bottomBorderColor: BORDER_COLOR,
  };
}

function sectionBannerRow(title: string, colCount: number): Row {
  return [
    {
      value: title,
      type: String as StringConstructor,
      fontWeight: 'bold' as const,
      backgroundColor: SUBHEADER_FILL,
      textColor: SUBHEADER_TEXT,
      columnSpan: colCount,
      topBorderStyle: 'thin' as const,
      topBorderColor: BORDER_COLOR,
      bottomBorderStyle: 'thin' as const,
      bottomBorderColor: BORDER_COLOR,
    },
    ...Array.from({ length: Math.max(0, colCount - 1) }, () => null),
  ];
}

function buildSummaryAndBalancesSheet(
  snapshot: ArmorySnapshot,
  factionDisplayName: string,
  exportedIso: string,
): Sheet<ArrayBuffer | Blob> {
  const categorySummaries = computeCategorySummaries(snapshot.items).filter(
    summary => summary.uniqueItems > 0,
  );

  const rows: Row[] = [
    [
      {
        value: 'The Torn Pages — Faction Armory & Balance Summary',
        type: String,
        fontWeight: 'bold',
        fontSize: 13,
        backgroundColor: HEADER_FILL,
        textColor: HEADER_TEXT,
        columnSpan: 6,
      },
      null,
      null,
      null,
      null,
      null,
    ],
    [
      { value: 'Faction', type: String, fontWeight: 'bold' },
      {
        value: sanitizeExcelText(
          snapshot.factionId ? `${factionDisplayName} [#${snapshot.factionId}]` : factionDisplayName,
        ),
        type: String,
        columnSpan: 2,
      },
      null,
      { value: 'Exported (UTC)', type: String, fontWeight: 'bold' },
      { value: exportedIso, type: String, columnSpan: 2 },
      null,
    ],
    [],
    sectionBannerRow('Armory & Vault Key Metrics', 6),
    [
      headerCell('Metric', 'left'),
      headerCell('Value', 'right'),
      headerCell('Notes', 'left'),
      headerCell('', 'left'),
      headerCell('', 'left'),
      headerCell('', 'left'),
    ],
    [
      { value: 'Total Armory Worth', type: String, fontWeight: 'bold' },
      { value: snapshot.totalArmoryWorth, type: Number, format: CURRENCY_FORMAT, align: 'right' },
      {
        value:
          snapshot.unpricedItemCount > 0
            ? `${snapshot.uniqueItems - snapshot.unpricedItemCount} of ${snapshot.uniqueItems} unique items priced`
            : `All ${snapshot.uniqueItems} unique items priced`,
        type: String,
        columnSpan: 4,
      },
      null,
      null,
      null,
    ],
    [
      { value: 'Faction Vault Balance', type: String, fontWeight: 'bold' },
      { value: snapshot.factionBalance, type: Number, format: CURRENCY_FORMAT, align: 'right' },
      {
        value: snapshot.balanceAvailable
          ? `${snapshot.factionPoints.toLocaleString('en-US')} faction points`
          : 'Vault balance permission unavailable',
        type: String,
        columnSpan: 4,
      },
      null,
      null,
      null,
    ],
    [
      { value: 'Total Member Balances', type: String, fontWeight: 'bold' },
      { value: snapshot.totalMemberBalances, type: Number, format: CURRENCY_FORMAT, align: 'right' },
      {
        value: `${snapshot.memberBalances.length} members (${snapshot.totalMemberPoints.toLocaleString('en-US')} pts)`,
        type: String,
        columnSpan: 4,
      },
      null,
      null,
      null,
    ],
    [
      { value: 'Total Armory Items (Units)', type: String, fontWeight: 'bold' },
      { value: snapshot.totalItems, type: Number, format: INTEGER_FORMAT, align: 'right' },
      {
        value: `${snapshot.uniqueItems.toLocaleString('en-US')} unique items · ${snapshot.totalAvailable.toLocaleString('en-US')} available`,
        type: String,
        columnSpan: 4,
      },
      null,
      null,
      null,
    ],
    [
      { value: 'Currently Loaned Items', type: String, fontWeight: 'bold' },
      { value: snapshot.totalLoaned, type: Number, format: INTEGER_FORMAT, align: 'right' },
      {
        value:
          snapshot.totalItems > 0
            ? `${((snapshot.totalLoaned / snapshot.totalItems) * 100).toFixed(1)}% of total stock`
            : '0.0% of total stock',
        type: String,
        columnSpan: 4,
      },
      null,
      null,
      null,
    ],
    [],
    sectionBannerRow('Inventory Breakdown by Category', 6),
    [
      headerCell('Category', 'left'),
      headerCell('Unique Items', 'right'),
      headerCell('Total Quantity', 'right'),
      headerCell('Available', 'right'),
      headerCell('Loaned', 'right'),
      headerCell('Category Worth', 'right'),
    ],
  ];

  if (categorySummaries.length === 0) {
    rows.push([
      { value: 'No armory items found.', type: String, columnSpan: 6 },
      null,
      null,
      null,
      null,
      null,
    ]);
  } else {
    for (const summary of categorySummaries) {
      rows.push([
        { value: summary.label, type: String },
        { value: summary.uniqueItems, type: Number, format: INTEGER_FORMAT, align: 'right' },
        { value: summary.totalQuantity, type: Number, format: INTEGER_FORMAT, align: 'right' },
        { value: summary.available, type: Number, format: INTEGER_FORMAT, align: 'right' },
        { value: summary.loaned, type: Number, format: INTEGER_FORMAT, align: 'right' },
        { value: summary.totalValue, type: Number, format: CURRENCY_FORMAT, align: 'right' },
      ]);
    }

    rows.push([
      {
        value: 'Total',
        type: String,
        fontWeight: 'bold',
        backgroundColor: TOTAL_FILL,
        topBorderStyle: 'thin',
        topBorderColor: BORDER_COLOR,
      },
      {
        value: snapshot.uniqueItems,
        type: Number,
        format: INTEGER_FORMAT,
        fontWeight: 'bold',
        align: 'right',
        backgroundColor: TOTAL_FILL,
        topBorderStyle: 'thin',
        topBorderColor: BORDER_COLOR,
      },
      {
        value: snapshot.totalItems,
        type: Number,
        format: INTEGER_FORMAT,
        fontWeight: 'bold',
        align: 'right',
        backgroundColor: TOTAL_FILL,
        topBorderStyle: 'thin',
        topBorderColor: BORDER_COLOR,
      },
      {
        value: snapshot.totalAvailable,
        type: Number,
        format: INTEGER_FORMAT,
        fontWeight: 'bold',
        align: 'right',
        backgroundColor: TOTAL_FILL,
        topBorderStyle: 'thin',
        topBorderColor: BORDER_COLOR,
      },
      {
        value: snapshot.totalLoaned,
        type: Number,
        format: INTEGER_FORMAT,
        fontWeight: 'bold',
        align: 'right',
        backgroundColor: TOTAL_FILL,
        topBorderStyle: 'thin',
        topBorderColor: BORDER_COLOR,
      },
      {
        value: snapshot.totalArmoryWorth,
        type: Number,
        format: CURRENCY_FORMAT,
        fontWeight: 'bold',
        align: 'right',
        backgroundColor: TOTAL_FILL,
        topBorderStyle: 'thin',
        topBorderColor: BORDER_COLOR,
      },
    ]);
  }

  rows.push([], sectionBannerRow('Member Balances', 6), [
    headerCell('Player Name', 'left'),
    headerCell('Player ID', 'right'),
    headerCell('Cash Balance', 'right'),
    headerCell('Points Balance', 'right'),
    headerCell('', 'left'),
    headerCell('', 'left'),
  ]);

  if (snapshot.memberBalances.length === 0) {
    rows.push([
      {
        value: snapshot.balanceAvailable
          ? 'No member balances recorded.'
          : 'Member balances unavailable (requires faction balance API permission).',
        type: String,
        columnSpan: 6,
      },
      null,
      null,
      null,
      null,
      null,
    ]);
  } else {
    for (const member of snapshot.memberBalances) {
      rows.push([
        { value: sanitizeExcelText(member.playerName), type: String },
        { value: member.playerId, type: Number, format: '0', align: 'right' },
        { value: member.money, type: Number, format: CURRENCY_FORMAT, align: 'right' },
        { value: member.points, type: Number, format: INTEGER_FORMAT, align: 'right' },
        null,
        null,
      ]);
    }
    rows.push([
      {
        value: 'Total Member Balances',
        type: String,
        fontWeight: 'bold',
        backgroundColor: TOTAL_FILL,
        topBorderStyle: 'thin',
        topBorderColor: BORDER_COLOR,
      },
      {
        value: snapshot.memberBalances.length,
        type: Number,
        format: INTEGER_FORMAT,
        fontWeight: 'bold',
        align: 'right',
        backgroundColor: TOTAL_FILL,
        topBorderStyle: 'thin',
        topBorderColor: BORDER_COLOR,
      },
      {
        value: snapshot.totalMemberBalances,
        type: Number,
        format: CURRENCY_FORMAT,
        fontWeight: 'bold',
        align: 'right',
        backgroundColor: TOTAL_FILL,
        topBorderStyle: 'thin',
        topBorderColor: BORDER_COLOR,
      },
      {
        value: snapshot.totalMemberPoints,
        type: Number,
        format: INTEGER_FORMAT,
        fontWeight: 'bold',
        align: 'right',
        backgroundColor: TOTAL_FILL,
        topBorderStyle: 'thin',
        topBorderColor: BORDER_COLOR,
      },
      { value: '', type: String, backgroundColor: TOTAL_FILL, topBorderStyle: 'thin', topBorderColor: BORDER_COLOR },
      { value: '', type: String, backgroundColor: TOTAL_FILL, topBorderStyle: 'thin', topBorderColor: BORDER_COLOR },
    ]);
  }

  return {
    sheet: sanitizeSheetName('Summary & Balances'),
    data: rows,
    columns: [
      { width: 28 },
      { width: 18 },
      { width: 20 },
      { width: 16 },
      { width: 14 },
      { width: 20 },
    ],
  };
}

/**
 * Builds all workbook sheets: `"Summary & Balances"` followed by one formatted sheet
 * per populated armory item category.
 */
export function buildArmoryWorkbookSheets(
  snapshot: ArmorySnapshot,
  options: ArmoryExcelOptions = {},
): Sheet<ArrayBuffer | Blob>[] {
  const exportedAt = options.exportedAt ?? new Date();
  const factionDisplayName = options.factionName ?? snapshot.factionName ?? 'Faction Armory';
  const exportedIso = exportedAt.toISOString().replace('T', ' ').slice(0, 19) + ' UTC';

  const sheets: Sheet<ArrayBuffer | Blob>[] = [
    buildSummaryAndBalancesSheet(snapshot, factionDisplayName, exportedIso),
  ];

  const grouped = groupArmoryItemsByCategory(snapshot.items);

  for (const category of ARMORY_CATEGORIES) {
    const items = grouped.get(category) ?? [];
    if (items.length === 0) continue;

    let categoryQty = 0;
    let categoryAvail = 0;
    let categoryLoaned = 0;
    let categoryValue = 0;
    let hasAnyValue = false;

    const rows: Row[] = [
      [
        headerCell('Item ID', 'right'),
        headerCell('Name', 'left'),
        headerCell('Quantity', 'right'),
        headerCell('Available', 'right'),
        headerCell('Loaned', 'right'),
        headerCell('Loan Status', 'left'),
        headerCell('Loaned To', 'left'),
        headerCell('Unit Value', 'right'),
        headerCell('Total Value', 'right'),
      ],
    ];

    for (const item of items) {
      categoryQty += item.quantity;
      categoryAvail += item.available;
      categoryLoaned += item.loaned;
      if (item.totalValue !== null) {
        categoryValue += item.totalValue;
        hasAnyValue = true;
      }

      rows.push([
        { value: item.id, type: Number, format: '0', align: 'right' },
        { value: sanitizeExcelText(item.name), type: String },
        { value: item.quantity, type: Number, format: INTEGER_FORMAT, align: 'right' },
        { value: item.available, type: Number, format: INTEGER_FORMAT, align: 'right' },
        { value: item.loaned, type: Number, format: INTEGER_FORMAT, align: 'right' },
        { value: getItemLoanStatus(item), type: String },
        { value: sanitizeExcelText(formatLoanedToList(item.loanedTo)), type: String, wrap: true },
        item.unitValue !== null
          ? { value: item.unitValue, type: Number, format: CURRENCY_FORMAT, align: 'right' }
          : { value: '—', type: String, align: 'right' },
        item.totalValue !== null
          ? { value: item.totalValue, type: Number, format: CURRENCY_FORMAT, align: 'right' }
          : { value: '—', type: String, align: 'right' },
      ]);
    }

    rows.push([
      {
        value: '',
        type: String,
        backgroundColor: TOTAL_FILL,
        topBorderStyle: 'thin',
        topBorderColor: BORDER_COLOR,
      },
      {
        value: `Total (${items.length} unique)`,
        type: String,
        fontWeight: 'bold',
        backgroundColor: TOTAL_FILL,
        topBorderStyle: 'thin',
        topBorderColor: BORDER_COLOR,
      },
      {
        value: categoryQty,
        type: Number,
        format: INTEGER_FORMAT,
        fontWeight: 'bold',
        align: 'right',
        backgroundColor: TOTAL_FILL,
        topBorderStyle: 'thin',
        topBorderColor: BORDER_COLOR,
      },
      {
        value: categoryAvail,
        type: Number,
        format: INTEGER_FORMAT,
        fontWeight: 'bold',
        align: 'right',
        backgroundColor: TOTAL_FILL,
        topBorderStyle: 'thin',
        topBorderColor: BORDER_COLOR,
      },
      {
        value: categoryLoaned,
        type: Number,
        format: INTEGER_FORMAT,
        fontWeight: 'bold',
        align: 'right',
        backgroundColor: TOTAL_FILL,
        topBorderStyle: 'thin',
        topBorderColor: BORDER_COLOR,
      },
      {
        value: '',
        type: String,
        backgroundColor: TOTAL_FILL,
        topBorderStyle: 'thin',
        topBorderColor: BORDER_COLOR,
      },
      {
        value: '',
        type: String,
        backgroundColor: TOTAL_FILL,
        topBorderStyle: 'thin',
        topBorderColor: BORDER_COLOR,
      },
      {
        value: '',
        type: String,
        backgroundColor: TOTAL_FILL,
        topBorderStyle: 'thin',
        topBorderColor: BORDER_COLOR,
      },
      hasAnyValue
        ? {
            value: categoryValue,
            type: Number,
            format: CURRENCY_FORMAT,
            fontWeight: 'bold',
            align: 'right',
            backgroundColor: TOTAL_FILL,
            topBorderStyle: 'thin',
            topBorderColor: BORDER_COLOR,
          }
        : {
            value: '—',
            type: String,
            fontWeight: 'bold',
            align: 'right',
            backgroundColor: TOTAL_FILL,
            topBorderStyle: 'thin',
            topBorderColor: BORDER_COLOR,
          },
    ]);

    sheets.push({
      sheet: sanitizeSheetName(ARMORY_CATEGORY_LABELS[category]),
      data: rows,
      stickyRowsCount: 1,
      columns: [
        { width: 10 },
        { width: 32 },
        { width: 12 },
        { width: 12 },
        { width: 12 },
        { width: 16 },
        { width: 36 },
        { width: 16 },
        { width: 18 },
      ],
    });
  }

  if (options.reconciliation && options.reconciliation.items.length > 0) {
    sheets.push(buildReconciliationSheet(options.reconciliation));
  }

  return sheets;
}

function formatReconciliationStatusLabel(status: ReconciliationStatus): string {
  switch (status) {
    case 'reconciled':
      return 'Reconciled';
    case 'partial-history':
      return 'Partial history';
    case 'needs-review':
      return 'Needs review';
  }
}

function buildReconciliationSheet(
  reconciliation: ArmoryReconciliationReport,
): Sheet<ArrayBuffer | Blob> {
  const rows: Row[] = [
    [
      headerCell('Item', 'left'),
      headerCell('Category', 'left'),
      headerCell('Deposited', 'right'),
      headerCell('Used', 'right'),
      headerCell('Retrieved / Given', 'right'),
      headerCell('Loaned', 'right'),
      headerCell('Returned', 'right'),
      headerCell('Net Logged Change', 'right'),
      headerCell('Current Stock', 'right'),
      headerCell('Implied Starting Stock', 'right'),
      headerCell('Status', 'left'),
    ],
  ];

  let totalDeposited = 0;
  let totalUsed = 0;
  let totalRetrievedOrGiven = 0;
  let totalLoaned = 0;
  let totalReturned = 0;
  let totalNetChange = 0;
  let totalCurrentStock = 0;
  let totalImpliedStarting = 0;
  let hasCurrentStock = false;
  let hasImpliedStarting = false;

  for (const row of reconciliation.items) {
    totalDeposited += row.deposited;
    totalUsed += row.used;
    totalRetrievedOrGiven += row.retrievedOrGiven;
    totalLoaned += row.loaned;
    totalReturned += row.returned;
    totalNetChange += row.netLoggedChange;
    if (row.currentStock !== null) {
      totalCurrentStock += row.currentStock;
      hasCurrentStock = true;
    }
    if (row.impliedStartingStock !== null) {
      totalImpliedStarting += row.impliedStartingStock;
      hasImpliedStarting = true;
    }

    const categoryLabel =
      row.category === 'other' ? 'Other' : ARMORY_CATEGORY_LABELS[row.category];

    rows.push([
      { value: sanitizeExcelText(row.itemName), type: String },
      { value: sanitizeExcelText(categoryLabel), type: String },
      { value: row.deposited, type: Number, format: INTEGER_FORMAT, align: 'right' },
      { value: row.used, type: Number, format: INTEGER_FORMAT, align: 'right' },
      { value: row.retrievedOrGiven, type: Number, format: INTEGER_FORMAT, align: 'right' },
      { value: row.loaned, type: Number, format: INTEGER_FORMAT, align: 'right' },
      { value: row.returned, type: Number, format: INTEGER_FORMAT, align: 'right' },
      { value: row.netLoggedChange, type: Number, format: SIGNED_INTEGER_FORMAT, align: 'right' },
      row.currentStock !== null
        ? { value: row.currentStock, type: Number, format: INTEGER_FORMAT, align: 'right' }
        : { value: '—', type: String, align: 'right' },
      row.impliedStartingStock !== null
        ? { value: row.impliedStartingStock, type: Number, format: INTEGER_FORMAT, align: 'right' }
        : { value: '—', type: String, align: 'right' },
      { value: formatReconciliationStatusLabel(row.status), type: String },
    ]);
  }

  const itemCount = reconciliation.items.length;
  rows.push([
    {
      value: `Total (${itemCount.toLocaleString('en-US')} ${itemCount === 1 ? 'item' : 'items'})`,
      type: String,
      fontWeight: 'bold',
      backgroundColor: TOTAL_FILL,
      topBorderStyle: 'thin',
      topBorderColor: BORDER_COLOR,
    },
    {
      value: '',
      type: String,
      backgroundColor: TOTAL_FILL,
      topBorderStyle: 'thin',
      topBorderColor: BORDER_COLOR,
    },
    {
      value: totalDeposited,
      type: Number,
      format: INTEGER_FORMAT,
      fontWeight: 'bold',
      align: 'right',
      backgroundColor: TOTAL_FILL,
      topBorderStyle: 'thin',
      topBorderColor: BORDER_COLOR,
    },
    {
      value: totalUsed,
      type: Number,
      format: INTEGER_FORMAT,
      fontWeight: 'bold',
      align: 'right',
      backgroundColor: TOTAL_FILL,
      topBorderStyle: 'thin',
      topBorderColor: BORDER_COLOR,
    },
    {
      value: totalRetrievedOrGiven,
      type: Number,
      format: INTEGER_FORMAT,
      fontWeight: 'bold',
      align: 'right',
      backgroundColor: TOTAL_FILL,
      topBorderStyle: 'thin',
      topBorderColor: BORDER_COLOR,
    },
    {
      value: totalLoaned,
      type: Number,
      format: INTEGER_FORMAT,
      fontWeight: 'bold',
      align: 'right',
      backgroundColor: TOTAL_FILL,
      topBorderStyle: 'thin',
      topBorderColor: BORDER_COLOR,
    },
    {
      value: totalReturned,
      type: Number,
      format: INTEGER_FORMAT,
      fontWeight: 'bold',
      align: 'right',
      backgroundColor: TOTAL_FILL,
      topBorderStyle: 'thin',
      topBorderColor: BORDER_COLOR,
    },
    {
      value: totalNetChange,
      type: Number,
      format: SIGNED_INTEGER_FORMAT,
      fontWeight: 'bold',
      align: 'right',
      backgroundColor: TOTAL_FILL,
      topBorderStyle: 'thin',
      topBorderColor: BORDER_COLOR,
    },
    hasCurrentStock
      ? {
          value: totalCurrentStock,
          type: Number,
          format: INTEGER_FORMAT,
          fontWeight: 'bold',
          align: 'right',
          backgroundColor: TOTAL_FILL,
          topBorderStyle: 'thin',
          topBorderColor: BORDER_COLOR,
        }
      : {
          value: '—',
          type: String,
          fontWeight: 'bold',
          align: 'right',
          backgroundColor: TOTAL_FILL,
          topBorderStyle: 'thin',
          topBorderColor: BORDER_COLOR,
        },
    hasImpliedStarting
      ? {
          value: totalImpliedStarting,
          type: Number,
          format: INTEGER_FORMAT,
          fontWeight: 'bold',
          align: 'right',
          backgroundColor: TOTAL_FILL,
          topBorderStyle: 'thin',
          topBorderColor: BORDER_COLOR,
        }
      : {
          value: '—',
          type: String,
          fontWeight: 'bold',
          align: 'right',
          backgroundColor: TOTAL_FILL,
          topBorderStyle: 'thin',
          topBorderColor: BORDER_COLOR,
        },
    {
      value: reconciliation.summary.fullHistoryComplete
        ? 'Complete history'
        : 'Partial history',
      type: String,
      fontWeight: 'bold',
      backgroundColor: TOTAL_FILL,
      topBorderStyle: 'thin',
      topBorderColor: BORDER_COLOR,
    },
  ]);

  return {
    sheet: sanitizeSheetName('Reconciliation'),
    data: rows,
    stickyRowsCount: 1,
    columns: [
      { width: 32 },
      { width: 14 },
      { width: 13 },
      { width: 12 },
      { width: 18 },
      { width: 12 },
      { width: 12 },
      { width: 18 },
      { width: 15 },
      { width: 22 },
      { width: 16 },
    ],
  };
}

export function buildArmoryReconciliationCsvExport(
  reconciliation: ArmoryReconciliationReport,
  factionName?: string | null,
  exportedAt: Date = new Date(),
): { blob: Blob; filename: string } {
  const headers: CsvCell[] = [
    'Item',
    'Category',
    'Deposited',
    'Used',
    'Retrieved / Given',
    'Loaned',
    'Returned',
    'Net Logged Change',
    'Current Available',
    'Current Loaned',
    'Current Stock',
    'Implied Starting Stock',
    'Status',
  ];

  const rows: CsvCell[][] = reconciliation.items.map(row => [
    row.itemName,
    row.category === 'other' ? 'Other' : ARMORY_CATEGORY_LABELS[row.category],
    row.deposited,
    row.used,
    row.retrievedOrGiven,
    row.loaned,
    row.returned,
    row.netLoggedChange,
    row.currentAvailable ?? '',
    row.currentLoaned ?? '',
    row.currentStock ?? '',
    row.impliedStartingStock ?? '',
    formatReconciliationStatusLabel(row.status),
  ]);

  const slug =
    (factionName ?? 'faction')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 40) || 'faction';
  const dateStamp = exportedAt.toISOString().slice(0, 10);

  return {
    blob: createCsvBlob([headers, ...rows]),
    filename: `torn-armory-reconciliation-${slug}-${dateStamp}.csv`,
  };
}

export async function generateArmoryWorkbookArrayBuffer(
  snapshot: ArmorySnapshot,
  options: ArmoryExcelOptions = {},
): Promise<ArrayBuffer> {
  const sheets = buildArmoryWorkbookSheets(snapshot, options);
  return writeXlsxFile(sheets, {
    fontFamily: 'Calibri',
    fontSize: 11,
  }).toArrayBuffer();
}

export async function generateArmoryWorkbookBlob(
  snapshot: ArmorySnapshot,
  options: ArmoryExcelOptions = {},
): Promise<Blob> {
  const sheets = buildArmoryWorkbookSheets(snapshot, options);
  return writeXlsxFile(sheets, {
    fontFamily: 'Calibri',
    fontSize: 11,
  }).toBlob();
}

export function triggerWorkbookDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  let link: HTMLAnchorElement | undefined;
  try {
    link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
  } finally {
    link?.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}

export async function exportArmoryWorkbook(
  snapshot: ArmorySnapshot,
  options: ArmoryExcelOptions = {},
): Promise<ArmoryExcelExportResult> {
  const exportedAt = options.exportedAt ?? new Date();
  const sheets = buildArmoryWorkbookSheets(snapshot, { ...options, exportedAt });
  const sheetNames = sheets.map(s => s.sheet ?? 'Sheet');
  const blob = await writeXlsxFile(sheets, {
    fontFamily: 'Calibri',
    fontSize: 11,
  }).toBlob();
  const filename = createArmoryExcelFilename(
    options.factionName ?? snapshot.factionName,
    exportedAt,
  );
  triggerWorkbookDownload(blob, filename);
  return { filename, sheetNames };
}
