export type CsvCell = string | number | null | undefined;

function serializeCell(cell: CsvCell): string {
  // Numbers retain their spreadsheet numeric type, including negative deviations.
  if (typeof cell === 'number') return Number.isFinite(cell) ? String(cell) : '';
  if (cell == null) return '';

  // Quote every text cell. An apostrophe forces dangerous prefixes to be text;
  // also cover whitespace/control prefixes and full-width formula characters.
  const unsafe = /^[\s\u0000-\u001f\u007f]*[=+\-@＝＋－＠]/u.test(cell) || /^[\t\r\n]/.test(cell);
  const text = unsafe ? `'${cell}` : cell;
  return `"${text.replaceAll('"', '""')}"`;
}

export function serializeCsv(rows: readonly (readonly CsvCell[])[]): string {
  return rows.map(row => row.map(serializeCell).join(',')).join('\r\n');
}

export function createCsvBlob(rows: readonly (readonly CsvCell[])[]): Blob {
  // BOM makes UTF-8 names recognizable to spreadsheet applications such as Excel.
  return new Blob(['\uFEFF', serializeCsv(rows)], { type: 'text/csv;charset=utf-8' });
}

export function downloadCsv(blob: Blob, filename: string): void {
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
    // Give the browser time to start reading the URL before releasing it.
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}
