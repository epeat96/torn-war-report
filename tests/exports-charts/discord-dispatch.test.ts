import assert from 'node:assert/strict';
import test from 'node:test';
import { buildDiscordDispatch } from '../../src/lib/discord-dispatch';
import { member, report } from './fixtures';

function countCodeFences(text: string): number {
  return (text.match(/```/g) ?? []).length;
}

test('buildDiscordDispatch renders single-message header, KPI totals, and aligned monospace table', () => {
  const data = report();
  data.meta.ourFactionName = 'Bridge Four';
  data.meta.opposingFactionName = 'Sadeas Vanguard';
  data.meta.totalDefensiveHosps = 2;
  data.meta.totalDefensiveRevives = 5;
  data.meta.totalOffensiveRevives = 3;
  data.attacks.members = [
    member({
      attackerId: 101,
      member: 'Kaladin',
      inside: 22,
      warWins: 15,
      verifiedAssists: 4,
      unverifiedAssists: 1,
      warLosses: 2,
      validOutside: 6,
      losses: 9,
      defensiveHosps: 2,
      defensiveRevives: 3,
      offensiveRevives: 1,
      validScore: 28.5,
      effectiveShares: 1.5,
    }),
    member({
      attackerId: 102,
      member: 'Adolin',
      inside: 12,
      warWins: 8,
      verifiedAssists: 2,
      unverifiedAssists: 0,
      warLosses: 2,
      validOutside: 3,
      losses: 4,
      defensiveHosps: 0,
      defensiveRevives: 2,
      offensiveRevives: 2,
      validScore: 15.0,
      effectiveShares: 1.0,
    }),
  ];

  const from = Date.UTC(2026, 9, 10, 14, 30) / 1000;
  const to = Date.UTC(2026, 9, 12, 18, 45) / 1000;
  const result = buildDiscordDispatch(data, {
    warId: 98765,
    isLive: false,
    from,
    to,
  });

  assert.equal(result.chunks.length, 1);
  assert.equal(result.chunks[0], result.fullText);
  assert.ok(result.chunks[0].length <= 2000);
  assert.equal(countCodeFences(result.chunks[0]), 2);

  // Header checks
  assert.ok(result.fullText.includes('Bridge Four'));
  assert.ok(result.fullText.includes('Sadeas Vanguard'));
  assert.ok(result.fullText.includes('98765'));
  assert.ok(result.fullText.includes('[FINAL]'));
  assert.ok(result.fullText.includes('2026-10-10 14:30 UTC'));
  assert.ok(result.fullText.includes('2026-10-12 18:45 UTC'));

  // KPI totals checks
  assert.ok(result.fullText.includes('War Wins: 23'));
  assert.ok(result.fullText.includes('Verified Assists: 6'));
  assert.ok(result.fullText.includes('Unverified Assists: 1'));
  assert.ok(result.fullText.includes('War Losses: 4'));
  assert.ok(result.fullText.includes('Valid Outside: 9'));
  assert.ok(result.fullText.includes('Enemy Hits Taken: 13'));
  assert.ok(result.fullText.includes('Def. Hosps: 2'));
  assert.ok(result.fullText.includes('Friendly Revives: 5'));
  assert.ok(result.fullText.includes('Enemy Revives: 3'));
  assert.ok(result.fullText.includes('Total Shares: 2.50'));

  // Table header & rows inside code block
  const codeBlockMatch = result.fullText.match(/```\n([\s\S]*?)\n```/);
  assert.ok(codeBlockMatch, 'expected a fenced monospace table');
  const lines = codeBlockMatch[1].split('\n');
  assert.equal(lines.length, 4); // header + separator + 2 members
  for (const col of ['Member', 'Win', 'Ast', 'UAs', 'WLs', 'Out', 'Rec', 'Hsp', 'FRv', 'ERv', 'Pts', 'Shr']) {
    assert.ok(lines[0].includes(col), `expected column header ${col}`);
  }
  // All lines in the monospace table share the same aligned width
  assert.equal(lines[0].length, lines[1].length);
  assert.equal(lines[0].length, lines[2].length);
  assert.equal(lines[0].length, lines[3].length);
  assert.ok(lines[2].includes('Kaladin'));
  assert.ok(lines[2].includes('28.5'));
  assert.ok(lines[2].includes('1.50'));
  assert.ok(lines[3].includes('Adolin'));
  assert.ok(lines[3].includes('15.0'));
  assert.ok(lines[3].includes('1.00'));
});

test('buildDiscordDispatch renders [LIVE] stamp, custom title, and provenance fallbacks', () => {
  const data = report();
  data.provenance = {
    version: 1,
    from: Date.UTC(2026, 11, 1, 8, 0) / 1000,
    to: Date.UTC(2026, 11, 2, 12, 15) / 1000,
    factionId: 42,
    factionName: 'Nightwatch',
    warId: '44556',
    outcome: 'unknown',
  };

  const result = buildDiscordDispatch(data, {
    title: 'Midnight Extra',
    isLive: true,
  });

  assert.ok(result.fullText.includes('Midnight Extra'));
  assert.ok(result.fullText.includes('[LIVE]'));
  assert.ok(!result.fullText.includes('[FINAL]'));
  assert.ok(result.fullText.includes('Nightwatch'));
  assert.ok(result.fullText.includes('44556'));
  assert.ok(result.fullText.includes('2026-12-01 08:00 UTC'));
  assert.ok(result.fullText.includes('2026-12-02 12:15 UTC'));
});

test('buildDiscordDispatch falls back cleanly on legacy snapshots without war breakdown fields', () => {
  const data = report();
  data.attacks.members = [
    member({
      attackerId: 1,
      member: 'LegacyOnlyInside',
      inside: 10,
      validOutside: 2,
      validScore: 11,
      effectiveShares: 1.0,
    }),
    member({
      attackerId: 2,
      member: 'LegacyWithLosses',
      inside: 10,
      lostWarAttacks: 3,
      validOutside: 1,
      validScore: 8.5,
      effectiveShares: 0.75,
    }),
  ];

  const result = buildDiscordDispatch(data);
  assert.ok(!result.fullText.includes('undefined'));
  assert.ok(!result.fullText.includes('NaN'));

  // LegacyOnlyInside: Win=10, Ast=0, UAs=0, WLs=0
  // LegacyWithLosses: Win=7 (10 - 3), Ast=0, UAs=0, WLs=3
  assert.ok(result.fullText.includes('War Wins: 17'));
  assert.ok(result.fullText.includes('Verified Assists: 0'));
  assert.ok(result.fullText.includes('Unverified Assists: 0'));
  assert.ok(result.fullText.includes('War Losses: 3'));
});

test('buildDiscordDispatch sanitizes triple backticks and newlines in member, faction, and title strings', () => {
  const data = report();
  data.meta.ourFactionName = 'Evil ```Faction``` Name\nInjected';
  data.meta.opposingFactionName = 'Rival ```Corp```';
  data.attacks.members = [
    member({
      attackerId: 7,
      member: 'Breaker```@everyone\r\nHack',
      warWins: 5,
      verifiedAssists: 1,
      unverifiedAssists: 0,
      warLosses: 0,
      validScore: 5.5,
      effectiveShares: 1.0,
    }),
  ];

  const result = buildDiscordDispatch(data, { title: 'Dispatch ```Escape```' });
  assert.equal(result.chunks.length, 1);
  // Only the single opening and single closing fence of the table should exist
  assert.equal(countCodeFences(result.chunks[0]), 2);
  assert.ok(!result.fullText.includes('```Faction'));
  assert.ok(!result.fullText.includes('```Corp'));
  assert.ok(!result.fullText.includes('```@everyone'));
  assert.ok(!result.fullText.includes('```Escape'));

  const codeBlock = result.fullText.match(/```\n([\s\S]*?)\n```/)?.[1] ?? '';
  // Member row must remain a single line (header + separator + 1 member = 3 lines)
  assert.equal(codeBlock.split('\n').length, 3);
});

test('buildDiscordDispatch splits 100-member roster into balanced <=2000-char chunks with repeated headers', () => {
  const data = report();
  data.meta.ourFactionName = 'The Torn Syndicate';
  data.meta.opposingFactionName = 'Iron Ledger';
  data.attacks.members = Array.from({ length: 100 }, (_, i) =>
    member({
      attackerId: 1000 + i,
      member: `Operative_${String(i + 1).padStart(3, '0')}`,
      inside: 20,
      warWins: 12 + (i % 5),
      verifiedAssists: i % 4,
      unverifiedAssists: i % 2,
      warLosses: i % 3,
      validOutside: 5,
      losses: 3,
      defensiveHosps: 1,
      defensiveRevives: 2,
      offensiveRevives: 1,
      validScore: 100 - i * 0.5,
      effectiveShares: 1.25,
    }),
  );

  const result = buildDiscordDispatch(data, {
    warId: 55501,
    isLive: false,
    from: Date.UTC(2026, 9, 1, 0, 0) / 1000,
    to: Date.UTC(2026, 9, 3, 0, 0) / 1000,
  });

  assert.ok(result.chunks.length > 1, 'expected 100 members to split into multiple chunks');
  const totalParts = result.chunks.length;

  const seenMembers = new Set<string>();
  result.chunks.forEach((chunk, idx) => {
    assert.ok(
      chunk.length <= 2000,
      `chunk ${idx + 1}/${totalParts} exceeded 2000 chars (${chunk.length})`,
    );
    assert.equal(
      countCodeFences(chunk),
      2,
      `chunk ${idx + 1}/${totalParts} must have balanced code block fences`,
    );
    assert.ok(
      chunk.includes(`Part ${idx + 1}/${totalParts}`),
      `chunk ${idx + 1}/${totalParts} missing Part indicator`,
    );

    const codeBlock = chunk.match(/```\n([\s\S]*?)\n```/)?.[1] ?? '';
    const lines = codeBlock.split('\n');
    assert.ok(lines.length >= 3, 'each chunk must have header, separator, and at least one member row');
    assert.ok(lines[0].includes('Member') && lines[0].includes('Win') && lines[0].includes('Shr'));

    for (const row of lines.slice(2)) {
      const m = row.match(/Operative_\d{3}/);
      assert.ok(m, `unexpected member row: ${row}`);
      assert.ok(!seenMembers.has(m[0]), `duplicate member ${m[0]} across chunks`);
      seenMembers.add(m[0]);
    }
  });

  assert.equal(seenMembers.size, 100, 'every single member must appear in exactly one chunk');
});

test('buildDiscordDispatch honors custom maxChunkLength and handles empty rosters gracefully', () => {
  const empty = report();
  empty.attacks.members = [];
  const emptyResult = buildDiscordDispatch(empty);
  assert.equal(emptyResult.chunks.length, 1);
  assert.equal(countCodeFences(emptyResult.chunks[0]), 2);
  assert.ok(emptyResult.chunks[0].length <= 2000);

  const custom = report();
  custom.attacks.members = Array.from({ length: 20 }, (_, i) =>
    member({
      attackerId: i + 1,
      member: `Agent_${String(i + 1).padStart(2, '0')}`,
      warWins: i + 1,
      verifiedAssists: 1,
      unverifiedAssists: 0,
      warLosses: 0,
      validScore: 10 + i,
      effectiveShares: 1.0,
    }),
  );

  const customResult = buildDiscordDispatch(custom, { maxChunkLength: 600 });
  assert.ok(customResult.chunks.length > 1);
  for (const chunk of customResult.chunks) {
    assert.ok(chunk.length <= 600, `chunk exceeded custom 600 limit (${chunk.length})`);
    assert.equal(countCodeFences(chunk), 2);
  }
});

test('buildDiscordDispatch handles live war end=0 without 1970 timestamp and scales cleanly past 10 chunks', () => {
  const liveData = report();
  const from = Date.UTC(2026, 9, 15, 6, 0) / 1000;
  const liveResult = buildDiscordDispatch(liveData, {
    isLive: true,
    from,
    to: 0,
  });
  assert.ok(liveResult.fullText.includes('[LIVE]'));
  assert.ok(liveResult.fullText.includes('From 2026-10-15 06:00 UTC (ongoing)'));
  assert.ok(!liveResult.fullText.includes('1970-01-01'));

  const huge = report();
  huge.meta.ourFactionName = 'Grand Coalition';
  huge.meta.opposingFactionName = 'Shadow Syndicate';
  huge.attacks.members = Array.from({ length: 280 }, (_, i) =>
    member({
      attackerId: 2000 + i,
      member: `Member_${String(i + 1).padStart(3, '0')}`,
      warWins: 10,
      verifiedAssists: 2,
      unverifiedAssists: 1,
      warLosses: 1,
      validOutside: 3,
      losses: 2,
      validScore: 15,
      effectiveShares: 1.0,
    }),
  );

  const hugeResult = buildDiscordDispatch(huge, { warId: 77777 });
  assert.ok(hugeResult.chunks.length >= 10, `expected >= 10 chunks, got ${hugeResult.chunks.length}`);
  const total = hugeResult.chunks.length;
  hugeResult.chunks.forEach((chunk, idx) => {
    assert.ok(chunk.length <= 2000, `chunk ${idx + 1}/${total} length ${chunk.length} > 2000`);
    assert.equal(countCodeFences(chunk), 2);
    assert.ok(chunk.includes(`Part ${idx + 1}/${total}`));
  });
});
