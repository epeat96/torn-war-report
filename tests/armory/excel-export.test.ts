import test from 'node:test';
import assert from 'node:assert/strict';
import { unzipSync, strFromU8 } from 'fflate';
import { normalizeArmoryData } from '../../src/lib/armory';
import {
  buildArmoryWorkbookSheets,
  createArmoryExcelFilename,
  generateArmoryWorkbookArrayBuffer,
  sanitizeExcelText,
  sanitizeSheetName,
} from '../../src/lib/excel-armory-export';

function makeSampleArmorySnapshot() {
  return normalizeArmoryData({
    armoryPayload: {
      weapons: [
        {
          ID: 399,
          name: 'Armalite M-15A4',
          quantity: 3,
          available: 1,
          loaned: 2,
          loaned_to: '101,102',
        },
      ],
      drugs: [
        {
          ID: 206,
          name: 'Xanax',
          quantity: 120,
          available: 120,
          loaned: 0,
        },
      ],
      medical: [],
      caches: [
        {
          ID: 1118,
          name: '=SUM(A1:A2) Suspicious Cache',
          quantity: 1,
          available: 1,
          loaned: 0,
        },
      ],
    },
    balancePayload: {
      balance: {
        faction: { money: 850_000_000, points: 1_200 },
        members: [
          { id: 101, username: 'Vesper', money: 12_000_000, points: 50 },
          { id: 102, username: '@DangerousName', money: -2_500_000, points: 0 },
        ],
      },
    },
    marketValues: new Map([
      [399, 25_000_000],
      [206, 830_000],
      [1118, 115_000_000],
    ]),
    factionId: 91000,
    factionName: 'Noir Syndicate',
    fetchedAt: '2026-12-20T12:00:00.000Z',
  });
}

test('sanitizeSheetName, sanitizeExcelText, and createArmoryExcelFilename sanitize safely', () => {
  assert.equal(sanitizeSheetName('Weapons / Armor: [Test]*?'), 'Weapons Armor Test');
  assert.equal(sanitizeSheetName('A'.repeat(40)).length, 31);
  assert.equal(sanitizeSheetName('   '), 'Sheet');

  assert.equal(sanitizeExcelText('=HYPERLINK("http://evil")'), '\'=HYPERLINK("http://evil")');
  assert.equal(sanitizeExcelText('+1+2'), '\'+1+2');
  assert.equal(sanitizeExcelText('-100'), '\'-100');
  assert.equal(sanitizeExcelText('@SUM(A1)'), '\'@SUM(A1)');
  assert.equal(sanitizeExcelText('Normal Item Name'), 'Normal Item Name');

  assert.equal(
    createArmoryExcelFilename('Noir Syndicate #1', new Date('2026-12-20T15:30:00.000Z')),
    'torn-armory-noir-syndicate-1-2026-12-20.xlsx',
  );
});

test('buildArmoryWorkbookSheets creates Summary & Balances plus only populated category sheets', () => {
  const snapshot = makeSampleArmorySnapshot();
  const sheets = buildArmoryWorkbookSheets(snapshot, {
    exportedAt: new Date('2026-12-20T15:30:00.000Z'),
  });

  const sheetNames = sheets.map(s => s.sheet);
  assert.deepEqual(sheetNames, [
    'Summary & Balances',
    'Weapons',
    'Drugs',
    'Caches',
  ]);
  assert.equal(sheetNames.includes('Medical'), false, 'empty categories must be omitted');
  assert.equal(sheetNames.includes('Armor'), false, 'unpopulated categories must be omitted');
});

test('generateArmoryWorkbookArrayBuffer produces a valid .xlsx archive containing expected sheets, values, and neutralized formulas', async () => {
  const snapshot = makeSampleArmorySnapshot();
  const buffer = await generateArmoryWorkbookArrayBuffer(snapshot, {
    exportedAt: new Date('2026-12-20T15:30:00.000Z'),
  });

  const bytes = new Uint8Array(buffer);
  assert.ok(bytes.byteLength > 500, 'generated workbook should be non-trivial size');
  // Standard ZIP local file header signature: PK\x03\x04
  assert.equal(bytes[0], 0x50);
  assert.equal(bytes[1], 0x4b);
  assert.equal(bytes[2], 0x03);
  assert.equal(bytes[3], 0x04);

  const archive = unzipSync(bytes);
  assert.ok(archive['xl/workbook.xml'], 'workbook.xml should exist inside .xlsx');
  assert.ok(archive['xl/worksheets/sheet1.xml'], 'sheet1.xml (Summary & Balances) should exist');
  assert.ok(archive['xl/worksheets/sheet2.xml'], 'sheet2.xml (Weapons) should exist');
  assert.ok(archive['xl/worksheets/sheet3.xml'], 'sheet3.xml (Drugs) should exist');
  assert.ok(archive['xl/worksheets/sheet4.xml'], 'sheet4.xml (Caches) should exist');

  const workbookXml = strFromU8(archive['xl/workbook.xml']);
  assert.match(workbookXml, /Summary &amp; Balances/);
  assert.match(workbookXml, /name="Weapons"/);
  assert.match(workbookXml, /name="Drugs"/);
  assert.match(workbookXml, /name="Caches"/);

  const sharedStringsXml = archive['xl/sharedStrings.xml']
    ? strFromU8(archive['xl/sharedStrings.xml'])
    : '';
  const allSheetsXml = [
    sharedStringsXml,
    strFromU8(archive['xl/worksheets/sheet1.xml']),
    strFromU8(archive['xl/worksheets/sheet2.xml']),
    strFromU8(archive['xl/worksheets/sheet3.xml']),
    strFromU8(archive['xl/worksheets/sheet4.xml']),
  ].join('\n');

  assert.match(allSheetsXml, /Noir Syndicate/);
  assert.match(allSheetsXml, /Armalite M-15A4/);
  assert.match(allSheetsXml, /Vesper \[101\]/);
  assert.match(allSheetsXml, /Xanax/);
  assert.match(allSheetsXml, /Total Armory Worth/);
  assert.match(allSheetsXml, /Faction Vault Balance/);
  assert.match(allSheetsXml, /Member Balances/);
  assert.match(allSheetsXml, /850000000/);

  // Formula injection payloads must be prefixed with an apostrophe
  assert.match(allSheetsXml, /&#x27;=SUM\(A1:A2\) Suspicious Cache|'=SUM\(A1:A2\) Suspicious Cache/);
  assert.match(allSheetsXml, /&#x27;@DangerousName|'@DangerousName/);
});
