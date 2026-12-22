import test from 'node:test';
import assert from 'node:assert/strict';
import { renderToStaticMarkup } from 'react-dom/server';
import { unzipSync, strFromU8 } from 'fflate';
import {
  ArmoryHistoryReconciliationSection,
  fuzzyMatchArmoryItems,
  type ArmoryHistorySyncState,
} from '../../src/components/armory/ArmoryHistoryReconciliationSection';
import {
  filterAndSortArmoryItems,
  normalizeArmoryData,
  type ArmoryTabId,
} from '../../src/lib/armory';
import type { ArmoryLedgerEvent } from '../../src/lib/armory-news-parser';
import {
  buildArmoryReconciliation,
  type ArmoryReconciliationReport,
} from '../../src/lib/armory-reconciliation';
import {
  buildArmoryWorkbookSheets,
  exportArmoryWorkbook,
  generateArmoryWorkbookArrayBuffer,
} from '../../src/lib/excel-armory-export';
import type { ArmoryLedgerMeta } from '../../src/lib/local-db';
import { TornApiError } from '../../src/lib/torn-client';

const FORBIDDEN_JARGON_RE =
  /\b(IndexedDB|localStorage|sessionStorage|client-only|API v1|API v2|deflate|Base41|columnar binary|QR v40-L|WAI-ARIA|payload|codec|hydration|sanitized|semver|Local DB|Persisted)\b|\(AA\)/i;

const IDLE_SYNC_STATE: ArmoryHistorySyncState = {
  isRunning: false,
  mode: null,
  progress: null,
  error: null,
};

function makeSampleSnapshot() {
  return normalizeArmoryData({
    armoryPayload: {
      drugs: [
        { ID: 206, name: 'Xanax', quantity: 80, available: 80, loaned: 0 },
      ],
      weapons: [
        {
          ID: 399,
          name: 'Armalite M-15A4',
          quantity: 2,
          available: 1,
          loaned: 1,
          loaned_to: '101',
        },
      ],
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
        faction: { money: 500_000_000, points: 1_000 },
        members: [
          { id: 101, username: 'Vesper', money: 10_000_000, points: 25 },
        ],
      },
    },
    marketValues: new Map([
      [206, 830_000],
      [399, 25_000_000],
      [1118, 100_000_000],
    ]),
    factionId: 91000,
    factionName: 'Noir Syndicate',
    fetchedAt: '2026-12-20T12:00:00.000Z',
  });
}

function makeSampleEvents(): ArmoryLedgerEvent[] {
  return [
    {
      id: 'ev-1',
      timestamp: 1_766_100_000,
      action: 'deposited',
      actorId: 101,
      actorName: 'Vesper',
      targetId: null,
      targetName: null,
      attributedMemberId: 101,
      attributedMemberName: 'Vesper',
      itemName: 'Xanax',
      itemKey: 'xanax',
      quantity: 100,
      rawText: 'Vesper deposited 100x Xanax into the faction armory',
    },
    {
      id: 'ev-2',
      timestamp: 1_766_150_000,
      action: 'used',
      actorId: 102,
      actorName: 'Marlowe',
      targetId: null,
      targetName: null,
      attributedMemberId: 102,
      attributedMemberName: 'Marlowe',
      itemName: 'Xanax',
      itemKey: 'xanax',
      quantity: 35,
      rawText: "Marlowe used 35x of the faction's Xanax items",
    },
    {
      id: 'ev-3',
      timestamp: 1_766_180_000,
      action: 'given',
      actorId: 101,
      actorName: 'Vesper',
      targetId: 103,
      targetName: 'Sable',
      attributedMemberId: 103,
      attributedMemberName: 'Sable',
      itemName: 'Xanax',
      itemKey: 'xanax',
      quantity: 15,
      rawText: 'Vesper gave 15x Xanax to Sable from the faction armory',
    },
    {
      id: 'ev-4',
      timestamp: 1_766_190_000,
      action: 'loaned',
      actorId: 101,
      actorName: 'Vesper',
      targetId: 101,
      targetName: 'Vesper',
      attributedMemberId: 101,
      attributedMemberName: 'Vesper',
      itemName: 'Armalite M-15A4',
      itemKey: 'armalite m-15a4',
      quantity: 3,
      rawText: 'Vesper loaned Armalite M-15A4 from the faction armory',
    },
    {
      id: 'ev-5',
      timestamp: 1_766_200_000,
      action: 'returned',
      actorId: 101,
      actorName: 'Vesper',
      targetId: null,
      targetName: null,
      attributedMemberId: 101,
      attributedMemberName: 'Vesper',
      itemName: 'Armalite M-15A4',
      itemKey: 'armalite m-15a4',
      quantity: 2,
      rawText: 'Vesper returned Armalite M-15A4 to the faction armory',
    },
    {
      id: 'ev-6',
      timestamp: 1_766_210_000,
      action: 'deposited',
      actorId: 101,
      actorName: 'Vesper',
      targetId: null,
      targetName: null,
      attributedMemberId: 101,
      attributedMemberName: 'Vesper',
      itemName: '=SUM(A1:A2) Suspicious Cache',
      itemKey: '=sum(a1:a2) suspicious cache',
      quantity: 5,
      rawText: 'Vesper deposited 5x =SUM(A1:A2) Suspicious Cache into the faction armory',
    },
    {
      id: 'ev-other-1',
      timestamp: 1_766_220_000,
      action: 'other',
      actorId: 102,
      actorName: 'Marlowe',
      targetId: null,
      targetName: null,
      attributedMemberId: 102,
      attributedMemberName: 'Marlowe',
      itemName: null,
      itemKey: null,
      quantity: 0,
      rawText: "Marlowe filled one of the faction's Empty Blood Bag items <script>alert(1)</script>",
    },
  ];
}

function makeMeta(overrides: Partial<ArmoryLedgerMeta> = {}): ArmoryLedgerMeta {
  return {
    factionId: 91000,
    oldestSyncedTs: 1_766_100_000,
    newestSyncedTs: 1_766_220_000,
    fullHistoryComplete: false,
    coveredRanges: [{ from: 1_766_100_000, to: 1_766_220_000 }],
    totalEvents: 7,
    updatedAt: 1_766_220_000_000,
    ...overrides,
  };
}

test('ArmoryTabId includes history and filterAndSortArmoryItems handles history safely', () => {
  const tab: ArmoryTabId = 'history';
  const snapshot = makeSampleSnapshot();
  assert.equal(tab, 'history');
  assert.deepEqual(filterAndSortArmoryItems(snapshot.items, { category: tab }), []);
});

test('persistence gate disables Load All Historical Data and shows Turn On Browser Saving when storageOptedIn is false', () => {
  const snapshot = makeSampleSnapshot();
  const emptyReport = buildArmoryReconciliation([], snapshot, null);

  const html = renderToStaticMarkup(
    <ArmoryHistoryReconciliationSection
      storageOptedIn={false}
      onEnableBrowserSaving={() => {}}
      meta={null}
      events={[]}
      reconciliation={emptyReport}
      syncState={IDLE_SYNC_STATE}
      onStartOrResumeBackfill={() => {}}
      onPauseBackfill={() => {}}
      onStopBackfill={() => {}}
      onCheckNewEntries={() => {}}
    />,
  );

  assert.match(html, /Turn On Browser Saving/);
  assert.match(
    html,
    /<button[^>]*disabled[^>]*>[\s\S]*?Load All Historical Data[\s\S]*?<\/button>/i,
    'Load All Historical Data button must be explicitly disabled when storageOptedIn is false',
  );
  assert.doesNotMatch(html, FORBIDDEN_JARGON_RE);
});

test('partial history shows Resume Historical Load, upfront gentle-pace note, and Partial history badge', () => {
  const snapshot = makeSampleSnapshot();
  const events = makeSampleEvents();
  const meta = makeMeta({ fullHistoryComplete: false });
  const report = buildArmoryReconciliation(events, snapshot, meta);

  const html = renderToStaticMarkup(
    <ArmoryHistoryReconciliationSection
      storageOptedIn={true}
      onEnableBrowserSaving={() => {}}
      meta={meta}
      events={events}
      reconciliation={report}
      syncState={IDLE_SYNC_STATE}
      onStartOrResumeBackfill={() => {}}
      onPauseBackfill={() => {}}
      onStopBackfill={() => {}}
      onCheckNewEntries={() => {}}
    />,
  );

  assert.match(html, /Resume Historical Load/);
  assert.match(html, /Check for New Entries/);
  assert.match(html, /Paused \(partial\)/);
  assert.match(html, /~45 requests per minute/);
  assert.match(html, /saves after every page/i);
  assert.match(html, /Partial history/);
  assert.match(html, /TCT/);
  assert.doesNotMatch(html, FORBIDDEN_JARGON_RE);
});

test('complete history shows Check for New Entries, reconciliation table, member activity, Needs review badge, and Unclassified Entries drawer', () => {
  const snapshot = makeSampleSnapshot();
  const events = makeSampleEvents();
  const meta = makeMeta({ fullHistoryComplete: true });
  const report = buildArmoryReconciliation(events, snapshot, meta);

  const html = renderToStaticMarkup(
    <ArmoryHistoryReconciliationSection
      storageOptedIn={true}
      onEnableBrowserSaving={() => {}}
      meta={meta}
      events={events}
      reconciliation={report}
      syncState={IDLE_SYNC_STATE}
      onStartOrResumeBackfill={() => {}}
      onPauseBackfill={() => {}}
      onStopBackfill={() => {}}
      onCheckNewEntries={() => {}}
      onExportReconciliationCsv={() => {}}
      onExportArmoryExcel={() => {}}
    />,
  );

  assert.match(html, /Check for New Entries/);
  assert.match(html, /Complete/);
  assert.doesNotMatch(html, /Resume Historical Load/);

  // Per-item reconciliation values & sticky first column
  assert.match(html, /sticky left-0 z-20[^"]*bg-\[var\(--theme-surface-panel\)\]/);
  assert.match(html, /Xanax/);
  assert.match(html, /\+50/);
  assert.match(html, /80/);
  assert.match(html, /30/);
  assert.match(html, /Armalite M-15A4/);
  assert.match(html, /Reconciled/);
  assert.match(html, /\+30 before logs/);
  assert.match(html, /Needs review \(-4\)/);
  assert.doesNotMatch(html, /Implied Starting Stock/);

  // Member resource activity view
  assert.match(html, /Member Resource Activity/);
  assert.match(html, /Marlowe/);
  assert.match(html, /Sable/);
  assert.match(html, /Vesper/);
  assert.match(html, /All saved/);
  assert.match(html, /Last 7 days/);
  assert.match(html, /Last 30 days/);
  assert.match(html, /Custom dates/);

  // Unclassified Entries drawer safely renders escaped plain text
  assert.match(html, /<details[^>]*>[\s\S]*?Unclassified Entries \(1\)/);
  assert.match(html, /Empty Blood Bag items/);
  assert.doesNotMatch(html, /<script>alert\(1\)<\/script>/);

  // Zero forbidden jargon
  assert.doesNotMatch(html, FORBIDDEN_JARGON_RE);
});

test('running sync state shows live progress, cooldown countdown, Pause/Stop buttons, and permission error guidance preserves data', () => {
  const snapshot = makeSampleSnapshot();
  const events = makeSampleEvents().filter(e => e.action !== 'other');
  const meta = makeMeta({ fullHistoryComplete: false, totalEvents: events.length });
  const report = buildArmoryReconciliation(events, snapshot, meta);

  const runningHtml = renderToStaticMarkup(
    <ArmoryHistoryReconciliationSection
      storageOptedIn={true}
      onEnableBrowserSaving={() => {}}
      meta={meta}
      events={events}
      reconciliation={report}
      syncState={{
        isRunning: true,
        mode: 'backfill',
        progress: {
          mode: 'backfill',
          pagesLoaded: 4,
          eventsFetched: 400,
          totalSavedEvents: 400,
          oldestTsReached: 1_766_100_000,
          newestTsReached: 1_766_220_000,
          cooldownWaitMs: 12_000,
          message: 'Loading older armory entries…',
        },
        error: null,
      }}
      onStartOrResumeBackfill={() => {}}
      onPauseBackfill={() => {}}
      onStopBackfill={() => {}}
      onCheckNewEntries={() => {}}
    />,
  );

  assert.match(runningHtml, /Pause/);
  assert.match(runningHtml, /Stop/);
  assert.match(runningHtml, /400/);
  assert.match(runningHtml, /12 seconds/);
  assert.doesNotMatch(runningHtml, /<details[^>]*>/);
  assert.doesNotMatch(runningHtml, /Unclassified Entries/);
  assert.doesNotMatch(runningHtml, FORBIDDEN_JARGON_RE);

  const permissionError = new TornApiError(
    'Your account does not have faction armory news access (error 7).',
    { kind: 'no_faction_access', code: 7 },
  );
  const errorHtml = renderToStaticMarkup(
    <ArmoryHistoryReconciliationSection
      storageOptedIn={true}
      onEnableBrowserSaving={() => {}}
      meta={meta}
      events={events}
      reconciliation={report}
      syncState={{
        isRunning: false,
        mode: null,
        progress: null,
        error: permissionError,
      }}
      onStartOrResumeBackfill={() => {}}
      onPauseBackfill={() => {}}
      onStopBackfill={() => {}}
      onCheckNewEntries={() => {}}
    />,
  );

  assert.match(errorHtml, /Create scoped API key on Torn/);
  assert.match(errorHtml, /armorynews/);
  assert.doesNotMatch(errorHtml, FORBIDDEN_JARGON_RE);
});

test('buildArmoryWorkbookSheets and generateArmoryWorkbookArrayBuffer append Reconciliation sheet when provided and omit when absent', async () => {
  const snapshot = makeSampleSnapshot();
  const events = makeSampleEvents();
  const meta = makeMeta({ fullHistoryComplete: true });
  const reconciliation: ArmoryReconciliationReport = buildArmoryReconciliation(
    events,
    snapshot,
    meta,
  );

  // Without reconciliation: existing sheets unchanged
  const sheetsWithout = buildArmoryWorkbookSheets(snapshot, {
    exportedAt: new Date('2026-12-20T15:30:00.000Z'),
  });
  const namesWithout = sheetsWithout.map(s => s.sheet);
  assert.deepEqual(namesWithout, ['Summary & Balances', 'Weapons', 'Drugs', 'Caches']);
  assert.equal(namesWithout.includes('Reconciliation'), false);

  // With empty reconciliation: still omitted
  const emptyRec = buildArmoryReconciliation([], null, null);
  const sheetsEmptyRec = buildArmoryWorkbookSheets(snapshot, {
    exportedAt: new Date('2026-12-20T15:30:00.000Z'),
    reconciliation: emptyRec,
  });
  assert.equal(sheetsEmptyRec.map(s => s.sheet).includes('Reconciliation'), false);

  // With populated reconciliation: appends Reconciliation sheet
  const sheetsWith = buildArmoryWorkbookSheets(snapshot, {
    exportedAt: new Date('2026-12-20T15:30:00.000Z'),
    reconciliation,
  });
  assert.deepEqual(sheetsWith.map(s => s.sheet), [
    'Summary & Balances',
    'Weapons',
    'Drugs',
    'Caches',
    'Reconciliation',
  ]);

  const buffer = await generateArmoryWorkbookArrayBuffer(snapshot, {
    exportedAt: new Date('2026-12-20T15:30:00.000Z'),
    reconciliation,
  });
  const archive = unzipSync(new Uint8Array(buffer));
  const workbookXml = strFromU8(archive['xl/workbook.xml']);
  assert.match(workbookXml, /name="Reconciliation"/);

  const sharedStringsXml = archive['xl/sharedStrings.xml']
    ? strFromU8(archive['xl/sharedStrings.xml'])
    : '';
  const sheet5Xml = strFromU8(archive['xl/worksheets/sheet5.xml']);
  const combined = `${sharedStringsXml}\n${sheet5Xml}`;

  assert.match(combined, /Retrieved \/ Given/);
  assert.match(combined, /Net Logged Change/);
  assert.match(combined, /Current Stock/);
  assert.match(combined, /Implied Starting Stock/);
  assert.match(combined, /Reconciled/);
  assert.match(combined, /Needs review/);
  assert.match(combined, /&#x27;=SUM\(A1:A2\) Suspicious Cache|'=SUM\(A1:A2\) Suspicious Cache/);
  assert.match(combined, /Total \(3 items\)/);

  // Verify exportArmoryWorkbook returns Reconciliation in sheetNames when DOM download is stubbed
  const origDocument = globalThis.document;
  const origCreateObjectURL = URL.createObjectURL;
  const origRevokeObjectURL = URL.revokeObjectURL;
  let clickedFilename = '';
  try {
    URL.createObjectURL = () => 'blob:test';
    URL.revokeObjectURL = () => {};
    (globalThis as unknown as { document: unknown }).document = {
      createElement: () => ({
        href: '',
        set download(val: string) {
          clickedFilename = val;
        },
        click: () => {},
        remove: () => {},
      }),
      body: {
        appendChild: () => {},
      },
    };
    const result = await exportArmoryWorkbook(snapshot, {
      exportedAt: new Date('2026-12-20T15:30:00.000Z'),
      reconciliation,
    });
    assert.ok(result.sheetNames.includes('Reconciliation'));
    assert.equal(clickedFilename, 'torn-armory-noir-syndicate-2026-12-20.xlsx');
  } finally {
    (globalThis as unknown as { document: unknown }).document = origDocument;
    URL.createObjectURL = origCreateObjectURL;
    URL.revokeObjectURL = origRevokeObjectURL;
  }
});

test('fuzzyMatchArmoryItems ranks exact, prefix, multi-token, acronym, and subsequence matches cleanly', () => {
  const options = [
    { key: 'all', label: 'All Items' },
    { key: 'blood bag : a+', label: 'Blood Bag : A+' },
    { key: 'blood bag : o+', label: 'Blood Bag : O+' },
    { key: 'first aid kit', label: 'First Aid Kit' },
    { key: 'medium arms cache', label: 'Medium Arms Cache' },
    { key: 'xanax', label: 'Xanax' },
  ];

  assert.equal(fuzzyMatchArmoryItems(options, '').length, options.length);
  assert.equal(fuzzyMatchArmoryItems(options, 'xan')[0]?.key, 'xanax');
  assert.equal(fuzzyMatchArmoryItems(options, 'xnx')[0]?.key, 'xanax');
  assert.equal(fuzzyMatchArmoryItems(options, 'fak')[0]?.key, 'first aid kit');
  assert.equal(fuzzyMatchArmoryItems(options, 'bb o+')[0]?.key, 'blood bag : o+');
  assert.equal(fuzzyMatchArmoryItems(options, 'med arm')[0]?.key, 'medium arms cache');
  assert.deepEqual(fuzzyMatchArmoryItems(options, 'zzzznotfound'), []);
});

test('reconciliation rows render clickable item buttons and fuzzy combobox for member resource activity', () => {
  const snapshot = makeSampleSnapshot();
  const events = makeSampleEvents();
  const meta = makeMeta({ fullHistoryComplete: true });
  const report = buildArmoryReconciliation(events, snapshot, meta);

  const html = renderToStaticMarkup(
    <ArmoryHistoryReconciliationSection
      storageOptedIn={true}
      onEnableBrowserSaving={() => {}}
      meta={meta}
      events={events}
      reconciliation={report}
      syncState={IDLE_SYNC_STATE}
      onStartOrResumeBackfill={() => {}}
      onPauseBackfill={() => {}}
      onStopBackfill={() => {}}
      onCheckNewEntries={() => {}}
    />,
  );

  assert.match(html, /title="View member activity for Xanax"/);
  assert.match(html, /role="combobox"/);
  assert.match(html, /Item \(type to search\)/);
  assert.match(html, /Date Range \(TCT\)/);
  assert.doesNotMatch(html, FORBIDDEN_JARGON_RE);
});
