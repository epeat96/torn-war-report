import test from 'node:test';
import assert from 'node:assert/strict';
import { unzipSync, strFromU8 } from 'fflate';
import {
  calculatePayouts,
  createDefaultPayoutConfig,
  type PayoutMemberMetrics,
} from '../../src/lib/payout-engine';
import {
  buildWarPayoutWorkbookSheets,
  createWarPayoutExcelFilename,
  generateWarPayoutWorkbookArrayBuffer,
  sanitizeWarExcelText,
  sanitizeWarSheetName,
  WAR_PAYOUT_SHEET_NAMES,
} from '../../src/lib/excel-war-payout-export';

function makeSampleFixture() {
  const members: PayoutMemberMetrics[] = [
    {
      memberId: 1001,
      memberName: 'Vesper',
      warHits: 30,
      respect: 120.5,
      outsideHits: 4,
      verifiedAssists: 5,
      unverifiedAssists: 1,
      warLosses: 2,
      mugs: 3,
      hospitalizations: 22,
      friendlyRevives: 1,
      enemyRevives: 0,
      defensiveHosps: 2,
      avgFairFight: 2.65,
      lossesTaken: 2,
    },
    {
      memberId: 1002,
      memberName: '=HYPERLINK("http://evil") BadName',
      warHits: 10,
      respect: 40.0,
      outsideHits: 0,
      verifiedAssists: 2,
      unverifiedAssists: 0,
      warLosses: 3,
      mugs: 0,
      hospitalizations: 6,
      friendlyRevives: 0,
      enemyRevives: 0,
      defensiveHosps: 0,
      avgFairFight: 1.8,
      lossesTaken: 4,
    },
    {
      memberId: 1003,
      memberName: 'SlackerSam',
      warHits: 2,
      respect: 4.5,
      outsideHits: 0,
      verifiedAssists: 0,
      unverifiedAssists: 0,
      warLosses: 0,
      mugs: 0,
      hospitalizations: 1,
      friendlyRevives: 0,
      enemyRevives: 0,
      defensiveHosps: 0,
      avgFairFight: 1.2,
      lossesTaken: 0,
    },
  ];

  const config = createDefaultPayoutConfig({
    mode: 'percentage',
    grossBudget: 100_000_000,
    expenses: 10_000_000,
    weights: { warHits: 60, respect: 40 },
    minAttacksRequired: 5,
    minAttacksMetric: 'warHits',
    penaltyCap: { type: 'fixed', value: 1_500_000 },
    rules: [
      {
        id: 'ff-bonus',
        name: 'Fair Fight Bonus',
        enabled: true,
        metric: 'avgFairFight',
        operator: '>=',
        threshold: 2.5,
        effect: 'bonus',
        amountType: 'fixed',
        amount: 2_000_000,
      },
      {
        id: 'loss-pen',
        name: 'High War Losses',
        enabled: true,
        metric: 'warLosses',
        operator: '>=',
        threshold: 3,
        effect: 'penalty',
        amountType: 'fixed',
        amount: 2_000_000,
      },
    ],
    individualAdjustments: {
      1001: { bonus: 1_000_000, note: 'War caller bonus' },
      1002: { penalty: 500_000, note: '@late-chain' },
    },
  });

  const result = calculatePayouts(members, config);
  return { members, config, result };
}

test('sanitizeWarSheetName, sanitizeWarExcelText, and createWarPayoutExcelFilename sanitize safely', () => {
  assert.equal(sanitizeWarSheetName('Payout / Summary: [1]*?'), 'Payout Summary 1');
  assert.equal(sanitizeWarSheetName('X'.repeat(40)).length, 31);
  assert.equal(sanitizeWarSheetName('   '), 'Sheet');

  assert.equal(sanitizeWarExcelText('=SUM(A1:A2)'), "'=SUM(A1:A2)");
  assert.equal(sanitizeWarExcelText('+cmd'), "'+cmd");
  assert.equal(sanitizeWarExcelText('-500'), "'-500");
  assert.equal(sanitizeWarExcelText('@user'), "'@user");
  assert.equal(sanitizeWarExcelText('Normal Name'), 'Normal Name');

  assert.equal(
    createWarPayoutExcelFilename({
      opposingFactionName: 'Velvet Ledger',
      warId: 44812,
      exportedAt: new Date('2026-12-20T18:00:00.000Z'),
    }),
    'torn-war-payouts-vs-velvet-ledger-war-44812-2026-12-20.xlsx',
  );
});

test('buildWarPayoutWorkbookSheets builds exactly the 5 required formatted sheets', () => {
  const { config, result } = makeSampleFixture();
  const sheets = buildWarPayoutWorkbookSheets(result, config, {
    factionId: 91000,
    factionName: 'Noir Syndicate',
    opposingFactionName: 'Velvet Ledger',
    warId: 44812,
    payoutCutoffTct: '2026-12-20 14:00:00 TCT',
    selectedChains: [
      {
        chainId: 88123,
        label: 'Main Push Chain',
        startTct: '2026-12-19 18:00 TCT',
        endTct: '2026-12-20 14:00 TCT',
        countedHits: 42,
        fullChainHits: 55,
        countedRespect: 165,
        fullChainRespect: 210.5,
      },
    ],
    paidByMemberId: { '1001': true },
    exportedAt: new Date('2026-12-20T18:00:00.000Z'),
  });

  assert.deepEqual(
    sheets.map(s => s.sheet),
    [...WAR_PAYOUT_SHEET_NAMES],
  );
});

test('generateWarPayoutWorkbookArrayBuffer produces a valid 5-sheet .xlsx with expected columns, vault links, and formula neutralization', async () => {
  const { config, result } = makeSampleFixture();
  const buffer = await generateWarPayoutWorkbookArrayBuffer(result, config, {
    factionId: 91000,
    factionName: 'Noir Syndicate',
    opposingFactionName: 'Velvet Ledger',
    warId: 44812,
    payoutCutoffTct: '2026-12-20 14:00:00 TCT',
    selectedChains: [
      {
        chainId: 88123,
        label: 'Main Push Chain',
        countedHits: 42,
        fullChainHits: 55,
        countedRespect: 165,
        fullChainRespect: 210.5,
      },
    ],
    countedTotalHits: 42,
    fullChainTotalHits: 55,
    countedTotalRespect: 165,
    fullChainTotalRespect: 210.5,
    paidByMemberId: { '1001': true },
    exportedAt: new Date('2026-12-20T18:00:00.000Z'),
  });

  const bytes = new Uint8Array(buffer);
  assert.ok(bytes.byteLength > 1000);
  // ZIP signature PK\x03\x04
  assert.equal(bytes[0], 0x50);
  assert.equal(bytes[1], 0x4b);
  assert.equal(bytes[2], 0x03);
  assert.equal(bytes[3], 0x04);

  const archive = unzipSync(bytes);
  assert.ok(archive['xl/workbook.xml']);
  for (let i = 1; i <= 5; i++) {
    assert.ok(archive[`xl/worksheets/sheet${i}.xml`], `sheet${i}.xml should exist`);
  }

  const workbookXml = strFromU8(archive['xl/workbook.xml']);
  for (const sheetName of WAR_PAYOUT_SHEET_NAMES) {
    assert.ok(workbookXml.includes(`name="${sheetName}"`), `Missing sheet in workbook.xml: ${sheetName}`);
  }

  const sharedStringsXml = archive['xl/sharedStrings.xml']
    ? strFromU8(archive['xl/sharedStrings.xml'])
    : '';
  const sheetXmls = [1, 2, 3, 4, 5].map(i => strFromU8(archive[`xl/worksheets/sheet${i}.xml`]));
  const combined = [sharedStringsXml, ...sheetXmls].join('\n');

  // Sheet 1: Payout Summary values
  assert.match(combined, /Gross Budget/);
  assert.match(combined, /Net Distributable Budget/);
  assert.match(combined, /2026-12-20 14:00:00 TCT/);
  assert.match(combined, /Main Push Chain/);
  assert.match(combined, /Counted Total Hits/);
  assert.match(combined, /Full-Chain Total Hits/);
  assert.match(combined, /100000000/);

  // Sheet 2: Member Payouts required columns
  assert.match(combined, /Qualified For Payout/);
  assert.match(combined, /Minimum Attacks Required For Payout/);
  assert.match(combined, /Performance Pay/);
  assert.match(combined, /Final Payout/);
  assert.match(combined, /SlackerSam/);

  // Sheet 3: Individual Adjustments
  assert.match(combined, /War caller bonus/);
  assert.match(combined, /Individual Bonus/);
  assert.match(combined, /Individual Penalty/);

  // Sheet 4: Allocations Overview
  assert.match(combined, /Percentage Weight/);
  assert.match(combined, /Configured Metric Weights/);
  assert.match(combined, /Fair Fight Bonus/);

  // Sheet 5: Torn Vault Links (clickable HYPERLINK formula + URL + plain-language description)
  assert.match(combined, /https:\/\/www\.torn\.com\/factions\.php\?step=your#\/tab=controls&amp;option=give-to-user&amp;addMoneyTo=1001&amp;money=/);
  assert.match(combined, /HYPERLINK\(/);
  assert.match(combined, /faction vault balance \(Torn ID 1001\)/);

  // Formula injection payloads neutralized with leading apostrophe
  assert.match(combined, /(&#x27;|')=HYPERLINK\(&quot;http:\/\/evil&quot;\) BadName|(&#x27;|')=HYPERLINK\("http:\/\/evil"\) BadName/);
  assert.match(combined, /(&#x27;|')@late-chain/);
});

test('Individual Adjustments sheet renders clean empty state when no adjustments exist', () => {
  const members: PayoutMemberMetrics[] = [
    {
      memberId: 10,
      memberName: 'Solo',
      warHits: 10,
      respect: 50,
      outsideHits: 0,
      verifiedAssists: 0,
      unverifiedAssists: 0,
      warLosses: 0,
      mugs: 0,
      hospitalizations: 0,
      friendlyRevives: 0,
      enemyRevives: 0,
      defensiveHosps: 0,
      avgFairFight: 2.0,
      lossesTaken: 0,
    },
  ];
  const config = createDefaultPayoutConfig({ grossBudget: 1_000_000 });
  const result = calculatePayouts(members, config);
  const sheets = buildWarPayoutWorkbookSheets(result, config);
  const adjustmentsSheet = sheets[2];
  assert.equal(adjustmentsSheet.sheet, 'Individual Adjustments');
  assert.ok('data' in adjustmentsSheet && Array.isArray(adjustmentsSheet.data));
  const emptyRow = adjustmentsSheet.data[1]?.[0] as { value?: string };
  assert.equal(emptyRow?.value, 'No individual member adjustments configured.');
});
