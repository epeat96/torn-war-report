import test from "node:test";
import assert from "node:assert/strict";
import { renderToStaticMarkup } from "react-dom/server";
import { ReportCharts } from "../../src/components/war/ReportCharts";
import { WarChartsSuite } from "../../src/components/war/WarChartsSuite";
import {
  buildAssistsRows,
  buildFactionActivitySummary,
  buildFairFightRows,
  buildLossesRows,
  buildOutsideAuditRows,
  buildRespectRows,
  buildRevivesRows,
  buildTacticalRows,
  buildWarCombatRows,
  computeMemberAxisWidth,
} from "../../src/lib/war-chart-data";
import type { MemberAttackMetrics, MemberReviveMetrics, ReportMeta } from "../../src/components/war/types";

const fixtureMeta: ReportMeta = {
  ourFactionId: 55523,
  opposingFactionName: "Fixture Foe",
  factionMeanValidScore: 12.5,
  totalDefensiveHosps: 2,
  totalDefensiveRevives: 3,
  totalOffensiveRevives: 2,
  totalOutsideRevives: 1,
};

const sampleMembers: MemberAttackMetrics[] = [
  {
    attackerId: 101,
    member: "CarlyCreamer",
    rank: "Leader",
    total: 42,
    totalValid: 38,
    totalInvalid: 4,
    inside: 30,
    warWins: 24,
    verifiedAssists: 3,
    unverifiedAssists: 1,
    warLosses: 2,
    validOutside: 8,
    invalidOutside: 4,
    outsideLosses: 3,
    outsideNonChainWins: 1,
    outsideAssists: 0,
    warRespect: 145.5,
    chainBonusRespect: 40,
    outsideRespect: 18.2,
    totalRespect: 203.7,
    hospitalizations: 20,
    defensiveHosps: 2,
    defensiveRevives: 0,
    offensiveRevives: 0,
    outsideRevives: 0,
    failedRevives: 0,
    validScore: 37,
    deviationPct: 196,
    losses: 5,
    avgFairFight: 2.85,
    retaliationHits: 4,
    groupAttacks: 6,
    overseasAttacks: 2,
    mugs: 1,
    stalemates: 1,
  },
  {
    attackerId: 102,
    member: "Oberon",
    rank: "Medic",
    total: 10,
    totalValid: 8,
    totalInvalid: 2,
    inside: 6,
    warWins: 4,
    verifiedAssists: 1,
    unverifiedAssists: 0,
    warLosses: 1,
    validOutside: 2,
    invalidOutside: 2,
    outsideLosses: 1,
    outsideNonChainWins: 1,
    outsideAssists: 0,
    warRespect: 22,
    chainBonusRespect: 0,
    outsideRespect: 5,
    totalRespect: 27,
    hospitalizations: 3,
    defensiveHosps: 0,
    defensiveRevives: 3,
    offensiveRevives: 2,
    outsideRevives: 1,
    failedRevives: 1,
    validScore: 16,
    deviationPct: 28,
    losses: 2,
    avgFairFight: 2.1,
    retaliationHits: 0,
    groupAttacks: 1,
    overseasAttacks: 0,
    mugs: 0,
    stalemates: 0,
  },
];

const sampleRevives: MemberReviveMetrics[] = [
  {
    reviverId: 102,
    member: "Oberon",
    total: 7,
    successful: 6,
    failed: 1,
    defensive: 3,
    offensive: 2,
    outside: 1,
    avgChancePct: 86.7,
  },
];

test("charts load automatically by default without double-gating, keeping lazy Suspense and table fallback", () => {
  const html = renderToStaticMarkup(
    <ReportCharts members={[]} meta={fixtureMeta} />,
  );
  assert.match(html, /Hide charts/);
  assert.match(html, /aria-expanded="true"/);
  assert.match(html, /Loading charts…/);
  assert.match(html, /table/);
  assert.ok(!html.includes("<svg"));
});

test("charts can still start collapsed when defaultVisible is false", () => {
  const html = renderToStaticMarkup(
    <ReportCharts members={[]} meta={fixtureMeta} defaultVisible={false} />,
  );
  assert.match(html, /Show charts/);
  assert.match(html, /aria-expanded="false"/);
  assert.match(html, /table/);
  assert.ok(!html.includes("<svg"));
});

test("buildFactionActivitySummary includes all required war, outside, loss, assist, and revive counts", () => {
  const summary = buildFactionActivitySummary(sampleMembers, sampleRevives, fixtureMeta);
  const byKey = new Map(summary.map(item => [item.key, item.count]));

  assert.equal(byKey.get("warWins"), 28);
  assert.equal(byKey.get("assists"), 5);
  assert.equal(byKey.get("validOutside"), 10);
  assert.equal(byKey.get("otherOutside"), 2);
  assert.equal(byKey.get("warLosses"), 3);
  assert.equal(byKey.get("enemyHitsTaken"), 7);
  assert.equal(byKey.get("outsideLosses"), 4);
  assert.equal(byKey.get("defensiveRevives"), 3);
  assert.equal(byKey.get("offensiveRevives"), 2);
  assert.equal(byKey.get("outsideRevives"), 1);
  assert.equal(byKey.get("defensiveHosps"), 2);
});

test("chart data builders compute ranked member breakdowns for combat, outside/Xanax, losses, assists, revives, respect, tactics, and Fair Fight", () => {
  const combat = buildWarCombatRows(sampleMembers);
  assert.equal(combat[0].member, "CarlyCreamer");
  assert.equal(combat[0].warWins, 24);
  assert.equal(combat[0].totalAssists, 4);
  assert.equal(combat[0].warLosses, 2);

  const outside = buildOutsideAuditRows(sampleMembers);
  assert.equal(outside[0].member, "CarlyCreamer");
  assert.equal(outside[0].validOutside, 8);
  assert.equal(outside[0].otherOutsideHits, 1);
  assert.equal(outside[0].outsideLosses, 3);
  assert.equal(outside[0].totalOutside, 12);
  assert.equal(outside[0].estimatedEnergy, 300);
  assert.equal(outside[0].estimatedXanax, 1.2);

  const losses = buildLossesRows(sampleMembers);
  assert.equal(losses[0].member, "CarlyCreamer");
  assert.equal(losses[0].enemyHitsTaken, 5);
  assert.equal(losses[0].outgoingWarLosses, 2);
  assert.equal(losses[0].outsideLosses, 3);

  const assists = buildAssistsRows(sampleMembers);
  assert.equal(assists[0].member, "CarlyCreamer");
  assert.equal(assists[0].verifiedAssists, 3);
  assert.equal(assists[0].unverifiedAssists, 1);

  const revives = buildRevivesRows(sampleMembers, sampleRevives);
  assert.equal(revives.length, 1);
  assert.equal(revives[0].defensiveRevives, 3);
  assert.equal(revives[0].offensiveRevives, 2);
  assert.equal(revives[0].outsideRevives, 1);
  assert.equal(revives[0].failedRevives, 1);
  assert.equal(revives[0].avgChancePct, 86.7);

  const respect = buildRespectRows(sampleMembers);
  assert.equal(respect[0].member, "CarlyCreamer");
  assert.equal(respect[0].totalRespect, 203.7);

  const tactics = buildTacticalRows(sampleMembers);
  assert.equal(tactics[0].member, "CarlyCreamer");
  assert.equal(tactics[0].hospitalizations, 20);
  assert.equal(tactics[0].retaliationHits, 4);

  const ff = buildFairFightRows(sampleMembers);
  assert.equal(ff[0].member, "CarlyCreamer");
  assert.equal(ff[0].avgFairFight, 2.85);
});

test("WarChartsSuite renders all leader-ranked chart sections in priority order with accessible tables", () => {
  const html = renderToStaticMarkup(
    <WarChartsSuite
      members={sampleMembers}
      meta={fixtureMeta}
      revives={sampleRevives}
    />,
  );

  const headingsInOrder = [
    "Faction War Activity Overview",
    "War Target Hits, Assists &amp; War Losses by Member",
    "Scores Above or Below Average",
    "Outside Hits &amp; Xanax Energy Audit",
    "Enemy Hits Taken &amp; War Losses",
    "Assists Breakdown by Member",
    "Revives Breakdown: Defensive, Offensive, Outside &amp; Failed",
    "Respect Earned Breakdown",
    "Tactical &amp; Special Actions by Member",
    "Average Fair Fight Quality by Member",
  ];

  let prevIndex = -1;
  for (const heading of headingsInOrder) {
    const idx = html.indexOf(heading);
    assert.ok(idx > prevIndex, `Expected heading "${heading}" to appear after index ${prevIndex}, got ${idx}`);
    prevIndex = idx;
  }

  assert.match(html, /1 outside revive spotted/);
  assert.match(html, /Jump to:/);
  assert.match(html, /86\.7%/);
  assert.match(html, /2\.85x/);
});

test("WarChartsSuite includes outsideAssists in Outside Activity total, uses button jump links, labels Fair Fight War Attempts, and widens Y-axis for long usernames", () => {
  const membersWithOutsideAssist: MemberAttackMetrics[] = [
    {
      ...sampleMembers[0],
      member: "LiL_Plump_Angus",
      outsideAssists: 1,
      invalidOutside: 5,
    },
    {
      ...sampleMembers[1],
      warWins: 0,
      inside: 1,
      warLosses: 1,
      avgFairFight: 2.9, // zero war wins -> must not appear in Fair Fight rows
    },
  ];

  const summary = buildFactionActivitySummary(membersWithOutsideAssist, sampleRevives, fixtureMeta);
  const byKey = new Map(summary.map(item => [item.key, item.count]));
  assert.equal(byKey.get("outsideAssists"), 1);

  const ffRows = buildFairFightRows(membersWithOutsideAssist);
  assert.equal(ffRows.length, 1);
  assert.equal(ffRows[0].member, "LiL_Plump_Angus");
  assert.equal(ffRows[0].warWins, 24);
  assert.equal(ffRows[0].warAttempts, 30);

  // Long 15-char Torn username gets generous unclipped Y-axis width
  assert.ok(computeMemberAxisWidth(["LiL_Plump_Angus"]) >= 144);
  assert.ok(computeMemberAxisWidth(["Short"]) >= 112);

  const html = renderToStaticMarkup(
    <WarChartsSuite
      members={membersWithOutsideAssist}
      meta={fixtureMeta}
      revives={sampleRevives}
      sectionPrefix="smoke"
      armoryTrackingEnabled={true}
      canLoadArmoryXanax={false}
      onLoadWarArmoryXanax={() => {}}
    />,
  );

  // Outside total = 10 chain + 2 other + 4 losses + 1 assist = 17 (matches Attacks/Overview)
  assert.match(html, /10 chain · 2 other · 4 losses · 1 assist/);
  assert.match(html, /Outside Activity<\/dt><dd[^>]*>17<\/dd>/);

  // Jump links are <button type="button"> (never <a href="#..."> that overwrites #charts)
  assert.match(html, /<button[^>]*type="button"[^>]*data-jump-target="smoke-score"[^>]*>Score vs Avg<\/button>/);
  assert.doesNotMatch(html, /href="#smoke-score"/);

  // Fair Fight table shows War Wins and War Attempts, never misleading "Valid Hits"
  assert.match(html, />War Attempts<\/th>/);
  assert.doesNotMatch(html, />Valid Hits<\/th>/);

  // Armory Xanax without a live key disables Load button, shows clear plain-English guidance, and styles Armory link as btn-outline
  assert.match(html, /<button[^>]*disabled=""[^>]*>Load Armory Xanax<\/button>/);
  assert.match(html, /Connect a Torn API key above to load Armory Xanax logs for this war\./);
  assert.match(html, /<a[^>]*href="\/armory"[^>]*class="[^"]*btn-outline[^"]*"[^>]*>[\s\S]*Load full faction history in Armory/);
});
