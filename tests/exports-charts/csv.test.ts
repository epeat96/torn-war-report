import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import test from 'node:test';
import { serializeCsv, createCsvBlob, downloadCsv } from '../../src/lib/csv-export';
import { buildWarCsvExport } from '../../src/lib/csv-war-report';
import { report } from './fixtures';

// Standard-library parser independent of the serializer; catches malformed record boundaries.
function parseCsv(csv: string): string[][] {
  return JSON.parse(execFileSync('python3', ['-c',
    'import csv,io,json,sys; print(json.dumps(list(csv.reader(io.StringIO(sys.stdin.read().lstrip("\\ufeff"), newline="")))))'],
    { input: csv, encoding: 'utf8', maxBuffer: 10 * 1024 * 1024 }));
}

test('CSV round trips commas, quotes, CR/LF, non-ASCII, # and %', () => {
  const text = 'Shallán, "Storm"\r\n#50%\n終';
  assert.deepEqual(parseCsv(serializeCsv([['Member', 'Rank'], [text, 'Knight']])),
    [['Member', 'Rank'], [text, 'Knight']]);
});

test('formula-leading text is neutralized even behind whitespace, numbers stay unquoted', () => {
  const risky = ['=1+1', '+SUM(1,2)', '-1+2', '@SUM(1,2)', '  =1+1', '\t=1+1', '\rtext', '\ntext', '＝1+1'];
  const csv = serializeCsv([risky, [-12, 0, 87.5, '50%', '#1']]);
  assert.deepEqual(parseCsv(csv)[0], risky.map(value => `'${value}`));
  assert.ok(csv.includes('\r\n-12,0,87.5,"50%","#1"'));
});

test('UTF-8 Blob preserves a large export without a data URL', async () => {
  const rows = Array.from({ length: 50000 }, (_, i) => ['終 #50%', i]);
  const blob = createCsvBlob(rows);
  assert.equal(blob.type, 'text/csv;charset=utf-8');
  assert.ok(blob.size > 500000);
  const parsed = parseCsv(await blob.text());
  assert.equal(parsed.length, 50000);
  assert.deepEqual(parsed[49999], ['終 #50%', '49999']);
});

test('attack and revive exports share safe serialization and identify their report', async () => {
  const at = new Date('2026-10-13T12:34:56.000Z');
  for (const kind of ['attacks', 'revives'] as const) {
    const exported = buildWarCsvExport(report(), '=Bridge / Four #50%', kind, at);
    const [headers, row] = parseCsv(await exported.blob.text());
    const record = Object.fromEntries(headers.map((key, i) => [key, row[i]]));
    assert.equal(record['Report Name'], "'=Bridge / Four #50%");
    assert.equal(record['Our Faction ID'], '42');
    assert.equal(record['Our Faction Name'], 'Unknown');
    assert.equal(record['Opposing Faction'], 'Kholin #50%');
    assert.equal(record['Exported At (TCT)'], '2026-10-13T12:34:56.000Z');
    assert.equal(record['Export Timezone'], 'TCT');
    assert.equal(record['Member'], kind === 'attacks' ? 'Shallán, "Storm"\r\n#50%' : "'@SUM(1,2)");
    if (kind === 'attacks') {
      assert.equal(record['Rank'], "'=1+1");
      assert.equal(record['Deviation %'], '-57.1');
      assert.equal('Share Tier' in record, false);
      assert.equal('Effective Shares' in record, false);
    }
    assert.match(exported.filename, new RegExp(`^war_${kind}_faction-42_Bridge-Four-50_2026-10-13T12-34-56-000Z\\.csv$`));
    assert.ok(!headers.includes('Report Start'));
  }
});
test('both report exports include the frozen faction name and safely serialize it', async () => {
  const saved = report();
  saved.meta.ourFactionName = '=Historical, "Faction"';
  for (const kind of ['attacks', 'revives'] as const) {
    const [headers, row] = parseCsv(await buildWarCsvExport(saved, 'Saved war', kind).blob.text());
    const record = Object.fromEntries(headers.map((key, i) => [key, row[i]]));
    assert.equal(record['Our Faction Name'], '\'=Historical, "Faction"');
    assert.equal(record['Our Faction ID'], '42');
    assert.equal(record['Opposing Faction'], 'Kholin #50%');
  }
});
test('attack CSV separates points from lost war attacks from enemy hits taken and leaves old breakdowns unknown',async()=>{
 const saved=report();
 Object.assign(saved.attacks.members[0],{lostWarAttacks:3,lostWarScore:3,losses:8});
 const record=async()=>{
  const [headers,row]=parseCsv(await buildWarCsvExport(saved,'War','attacks').blob.text());
  return Object.fromEntries(headers.map((key,i)=>[key,row[i]]));
 };
 assert.equal((await record())['Lost War Attacks'],'3');
 assert.equal((await record())['Lost War Points'],'3');
 assert.equal((await record())['Losses'],'8');
 delete (saved.attacks.members[0] as any).lostWarAttacks;
 delete (saved.attacks.members[0] as any).lostWarScore;
 assert.equal((await record())['Lost War Points'],'');
});

test('attack CSV includes War Wins, Verified Assists, Unverified Assists, and War Losses with legacy empty fallback and formula protection', async () => {
  const saved = report();
  Object.assign(saved.attacks.members[0], {
    member: '=EvilMember',
    rank: '+Leader',
    warWins: 14,
    verifiedAssists: 3,
    unverifiedAssists: 0,
    warLosses: 2,
    lostWarAttacks: 2,
    lostWarScore: 0,
  });

  const [headers, row] = parseCsv(await buildWarCsvExport(saved, '@WarReport', 'attacks').blob.text());
  const record = Object.fromEntries(headers.map((key, i) => [key, row[i]]));
  assert.equal(record['War Wins'], '14');
  assert.equal(record['Verified Assists'], '3');
  assert.equal(record['Unverified Assists'], '0');
  assert.equal(record['War Losses'], '2');
  // Existing columns and formula-injection escaping remain intact
  assert.equal(record['Inside'], '2');
  assert.equal(record['Lost War Attacks'], '2');
  assert.equal(record['Member'], "'=EvilMember");
  assert.equal(record['Rank'], "'+Leader");
  assert.equal(record['Report Name'], "'@WarReport");

  // Legacy reports without new breakdown fields serialize empty cells rather than 0
  const legacy = report();
  const [legacyHeaders, legacyRow] = parseCsv(await buildWarCsvExport(legacy, 'Legacy', 'attacks').blob.text());
  const legacyRecord = Object.fromEntries(legacyHeaders.map((key, i) => [key, legacyRow[i]]));
  assert.equal(legacyRecord['War Wins'], '');
  assert.equal(legacyRecord['Verified Assists'], '');
  assert.equal(legacyRecord['Unverified Assists'], '');
  assert.equal(legacyRecord['War Losses'], '');
});

test('download activates a Blob URL then removes the link and revokes the URL after activation', (t) => {
  const events: string[] = [];
  let cleanup: (() => void) | undefined;
  const link = { href: '', download: '', click() { events.push(`click:${this.href}`); }, remove() { events.push('remove'); } };
  t.mock.method(URL, 'createObjectURL', () => 'blob:csv-test');
  t.mock.method(URL, 'revokeObjectURL', (url: string) => { events.push(`revoke:${url}`); });
  t.mock.method(globalThis, 'setTimeout', (callback: () => void) => { cleanup = callback; return 0; });
  const original = Object.getOwnPropertyDescriptor(globalThis, 'document');
  Object.defineProperty(globalThis, 'document', { configurable: true, value: {
    createElement: () => link, body: { appendChild: () => { events.push('append'); } },
  } });
  t.after(() => { if (original) Object.defineProperty(globalThis, 'document', original); else Reflect.deleteProperty(globalThis, 'document'); });
  downloadCsv(createCsvBlob([['終']]), 'report.csv');
  assert.equal(link.download, 'report.csv');
  assert.deepEqual(events, ['append', 'click:blob:csv-test', 'remove']);
  assert.ok(cleanup);
  cleanup();
  assert.deepEqual(events.at(-1), 'revoke:blob:csv-test');
});

test('download revokes its URL even when link creation throws', (t) => {
  let revoked = '';
  let cleanup: (() => void) | undefined;
  t.mock.method(URL, 'createObjectURL', () => 'blob:failed-download');
  t.mock.method(URL, 'revokeObjectURL', (url: string) => { revoked = url; });
  t.mock.method(globalThis, 'setTimeout', (callback: () => void) => { cleanup = callback; return 0; });
  const original = Object.getOwnPropertyDescriptor(globalThis, 'document');
  Object.defineProperty(globalThis, 'document', { configurable: true, value: {
    createElement: () => { throw new Error('DOM unavailable'); },
  } });
  t.after(() => { if (original) Object.defineProperty(globalThis, 'document', original); else Reflect.deleteProperty(globalThis, 'document'); });
  assert.throws(() => downloadCsv(createCsvBlob([['data']]), 'report.csv'), /DOM unavailable/);
  assert.ok(cleanup);
  cleanup();
  assert.equal(revoked, 'blob:failed-download');
});
