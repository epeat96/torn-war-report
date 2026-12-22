import test from 'node:test';
import assert from 'node:assert/strict';
import {
  startMockTornServer,
  MOCK_FACTION_ID,
  MOCK_FACTION_NAME,
  MOCK_LEADER_ID,
  MOCK_LEADER_NAME,
} from '../scripts/mock-torn-api.mjs';
import {
  getTornApiOrigin,
  isTrustedTornApiUrl,
  PRODUCTION_TORN_API_ORIGIN,
  TORN_API_ORIGIN,
} from '../src/lib/torn-api-origin';
import { extractItemMarketValues, normalizeArmoryData } from '../src/lib/armory';
import { parseArmoryNewsEntry, type ArmoryLedgerEvent } from '../src/lib/armory-news-parser';
import { buildArmoryReconciliation } from '../src/lib/armory-reconciliation';
import { flattenAttackToDrizzle, flattenReviveToDrizzle } from '../src/lib/import-mappers';
import { buildWarMetrics } from '../src/lib/warMetrics';
import { validateChainReportMatch } from '../src/lib/torn-client';

const DEV_KEY = 'MOCK_DEV_KEY_1234';

async function fetchMockJson(url: string, headers: Record<string, string> = {}) {
  const res = await fetch(url, {
    headers: {
      Authorization: `ApiKey ${DEV_KEY}`,
      Accept: 'application/json',
      ...headers,
    },
  });
  const body = (await res.json()) as Record<string, unknown>;
  return { status: res.status, body };
}

test('TORN_API_ORIGIN resolves to https://api.torn.com in non-mock environments', () => {
  assert.equal(PRODUCTION_TORN_API_ORIGIN, 'https://api.torn.com');
  assert.equal(TORN_API_ORIGIN, 'https://api.torn.com');
  assert.equal(getTornApiOrigin(), 'https://api.torn.com');

  assert.equal(
    isTrustedTornApiUrl(new URL('https://api.torn.com/v2/faction/attacks?from=100'), ['/v2/faction/attacks']),
    true,
  );
  assert.equal(
    isTrustedTornApiUrl(new URL('http://api.torn.com/v2/faction/attacks?from=100'), ['/v2/faction/attacks']),
    false,
  );
  assert.equal(
    isTrustedTornApiUrl(new URL('http://127.0.0.1:4399/v2/faction/attacks?from=100'), ['/v2/faction/attacks']),
    false,
  );
  assert.equal(
    isTrustedTornApiUrl(new URL('https://evil.example/v2/faction/attacks?from=100'), ['/v2/faction/attacks']),
    false,
  );
});

test('mock Torn API server serves all War Report endpoints with consistent data and pagination', async (t) => {
  const running = await startMockTornServer({ port: 0, nowTs: 1_760_000_000 });
  t.after(async () => {
    await running.close();
  });

  const { baseUrl } = running;

  // Health endpoint (no API key required)
  const healthRes = await fetch(`${baseUrl}/health`);
  assert.equal(healthRes.status, 200);
  const health = (await healthRes.json()) as { ok: boolean; factionId: number };
  assert.equal(health.ok, true);
  assert.equal(health.factionId, MOCK_FACTION_ID);

  // Auth checks: missing key -> 401 code 2; query param key -> 200
  const unauthRes = await fetch(`${baseUrl}/v2/user`);
  assert.equal(unauthRes.status, 401);
  const unauthBody = (await unauthRes.json()) as { error: { code: number } };
  assert.equal(unauthBody.error.code, 2);

  const queryAuthRes = await fetch(`${baseUrl}/v2/user?key=ANY_DEV_KEY`);
  assert.equal(queryAuthRes.status, 200);

  // /v2/user
  const userResp = await fetchMockJson(`${baseUrl}/v2/user?selections=basic,faction`);
  assert.equal(userResp.status, 200);
  const profile = userResp.body.profile as { id: number; name: string };
  const faction = userResp.body.faction as { id: number; name: string };
  assert.equal(profile.id, MOCK_LEADER_ID);
  assert.equal(profile.name, MOCK_LEADER_NAME);
  assert.equal(faction.id, MOCK_FACTION_ID);
  assert.equal(faction.name, MOCK_FACTION_NAME);

  // /v2/faction/basic & /v2/faction/members
  const basicResp = await fetchMockJson(`${baseUrl}/v2/faction/basic`);
  assert.equal(basicResp.status, 200);
  assert.equal((basicResp.body.basic as { id: number }).id, MOCK_FACTION_ID);

  const membersResp = await fetchMockJson(`${baseUrl}/v2/faction/members`);
  assert.equal(membersResp.status, 200);
  const members = membersResp.body.members as Array<{ id: number; name: string; position: string }>;
  assert.equal(members.length, 18);

  // /v2/faction/wars and /v2/faction/rankedwars
  const warsResp = await fetchMockJson(`${baseUrl}/v2/faction/wars`);
  assert.equal(warsResp.status, 200);
  const rankedWars = warsResp.body.rankedwars as Array<{ id: number; start: number; end: number; winner: number }>;
  assert.ok(rankedWars.length >= 2);

  const war1 = rankedWars.find((w) => w.id === 50101);
  const war2 = rankedWars.find((w) => w.id === 50102);
  assert.ok(war1, 'Expected completed victory war #50101');
  assert.ok(war2, 'Expected completed close loss war #50102');
  assert.equal(war1.winner, MOCK_FACTION_ID);
  assert.notEqual(war2.winner, MOCK_FACTION_ID);

  // /v2/faction/{warId}/rankedwarreport
  const reportResp = await fetchMockJson(`${baseUrl}/v2/faction/50101/rankedwarreport`);
  assert.equal(reportResp.status, 200);
  const warReport = reportResp.body.rankedwarreport as {
    id: number;
    factions: Array<{ id: number; rewards: { items: Array<{ id: number; name: string; quantity: number }> }; members: unknown[] }>;
  };
  assert.equal(warReport.id, 50101);
  const ourWarFaction = warReport.factions.find((f) => f.id === MOCK_FACTION_ID);
  assert.ok(ourWarFaction);
  assert.ok(ourWarFaction.members.length >= 10);
  assert.ok(ourWarFaction.rewards.items.length >= 4);

  // /v2/faction/attacks with multi-page pagination
  const allWar1Attacks: Array<Record<string, unknown>> = [];
  let attacksPages = 0;
  let nextAttacksUrl: string | null = `${baseUrl}/v2/faction/attacks?from=${war1.start}&to=${war1.end}&sort=ASC&limit=100`;
  while (nextAttacksUrl) {
    const pageResp = await fetchMockJson(nextAttacksUrl);
    assert.equal(pageResp.status, 200);
    attacksPages += 1;
    const pageItems = pageResp.body.attacks as Array<Record<string, unknown>>;
    allWar1Attacks.push(...pageItems);
    const links = (pageResp.body._metadata as { links?: { next?: string | null } })?.links;
    nextAttacksUrl = links?.next ?? null;
  }
  assert.ok(attacksPages >= 2, `Expected attacks to paginate across >=2 pages, got ${attacksPages}`);
  assert.ok(allWar1Attacks.length > 120);

  // /v2/faction/revives & /v2/faction/revivesFull
  const revivesResp = await fetchMockJson(
    `${baseUrl}/v2/faction/revives?from=${war1.start}&to=${war1.end}&sort=ASC&limit=1000`,
  );
  assert.equal(revivesResp.status, 200);
  const war1Revives = revivesResp.body.revives as Array<Record<string, unknown>>;
  assert.ok(war1Revives.length >= 10);

  // Run buildWarMetrics over mock attacks + revives to confirm rich, valid war telemetry
  const flatAttacks = allWar1Attacks.map((a) =>
    flattenAttackToDrizzle(a as unknown as Parameters<typeof flattenAttackToDrizzle>[0]),
  );
  const flatRevives = war1Revives.map((r) =>
    flattenReviveToDrizzle(r as unknown as Parameters<typeof flattenReviveToDrizzle>[0]),
  );
  const memberRoles = new Map(members.map((m) => [m.id, m.position]));
  const memberNames = new Map(members.map((m) => [m.id, m.name]));
  const metrics = buildWarMetrics(flatAttacks, flatRevives, MOCK_FACTION_ID, memberRoles, memberNames, {
    opposingFactionId: 88210,
    opposingFactionName: 'Velvet Revolver',
    ourFactionName: MOCK_FACTION_NAME,
  });

  assert.ok(metrics.attacks.inside > 90, 'Expected substantial inside war attacks');
  assert.ok(metrics.attacks.validOutside >= 20, 'Expected valid chain outside hits');
  assert.ok(metrics.attacks.invalidOutside >= 10, 'Expected non-chain outside hits & losses');
  assert.ok(metrics.meta.totalDefensiveHosps >= 2, 'Expected friendly/defensive hosps');
  assert.ok(metrics.meta.totalDefensiveRevives >= 5, 'Expected defensive revives');
  assert.ok(metrics.meta.totalOffensiveRevives >= 2, 'Expected offensive revives');
  assert.ok((metrics.meta.totalOutsideRevives ?? 0) >= 1, 'Expected outside revives');

  // Verify 4 zero-hit slackers exist in the roster metrics
  const zeroHitMembers = metrics.attacks.members.filter((m) => m.total === 0);
  assert.equal(zeroHitMembers.length, 4);

  // /v2/faction/chains & /v2/faction/{chainId}/chainreport
  const chainsResp = await fetchMockJson(`${baseUrl}/v2/faction/chains?from=${war1.start}&to=${war1.end}&sort=ASC`);
  assert.equal(chainsResp.status, 200);
  const chains = chainsResp.body.chains as Array<{ id: number; chain: number; respect: number; start: number; end: number }>;
  assert.equal(chains.length, 2);

  for (const chainSummary of chains) {
    const crResp = await fetchMockJson(`${baseUrl}/v2/faction/${chainSummary.id}/chainreport`);
    assert.equal(crResp.status, 200);
    const rawReport = crResp.body.chainreport as {
      id: number;
      faction_id: number;
      start: number;
      end: number;
      details: {
        chain: number;
        respect: number;
        members: number;
        targets: number;
        war: number;
        best: number;
        leave: number;
        mug: number;
        hospitalize: number;
        assists: number;
        retaliations: number;
        overseas: number;
        draws: number;
        escapes: number;
        losses: number;
      };
      bonuses: Array<{ attacker_id: number; defender_id: number; chain: number; respect: number }>;
      attackers: Array<{
        id: number;
        attacks: {
          total: number;
          leave: number;
          mug: number;
          hospitalize: number;
          assists: number;
          retaliations: number;
          overseas: number;
          draws: number;
          escape: number;
          losses: number;
        };
        respect: { total: number; average: number; best: number };
      }>;
    };
    const mismatch = validateChainReportMatch(
      chainSummary,
      {
        id: rawReport.id,
        factionId: rawReport.faction_id,
        start: rawReport.start,
        end: rawReport.end,
        details: rawReport.details,
        bonuses: rawReport.bonuses.map((b) => ({
          attackerId: b.attacker_id,
          defenderId: b.defender_id,
          chain: b.chain,
          respect: b.respect,
        })),
        attackers: rawReport.attackers,
      },
      MOCK_FACTION_ID,
    );
    assert.equal(mismatch, null);
  }

  // /v2/torn/stats and /v2/market/{id}/itemmarket
  const statsResp = await fetchMockJson(`${baseUrl}/v2/torn/stats`);
  assert.equal(statsResp.status, 200);
  assert.ok((statsResp.body.stats as { points_averagecost: number }).points_averagecost > 0);

  const marketResp = await fetchMockJson(`${baseUrl}/v2/market/1118/itemmarket`);
  assert.equal(marketResp.status, 200);
  const marketItem = (marketResp.body.itemmarket as { item: { id: number; name: string; average_price: number } }).item;
  assert.equal(marketItem.id, 1118);
  assert.equal(marketItem.name, 'Armor Cache');
  assert.ok(marketItem.average_price > 0);
});

test('mock Torn API server armory stock and paginated news reconcile 100% cleanly via buildArmoryReconciliation', async (t) => {
  const running = await startMockTornServer({ port: 0, nowTs: 1_760_000_000 });
  t.after(async () => {
    await running.close();
  });

  const { baseUrl } = running;

  // Verify individual v2 category endpoint (/v2/faction/drugs)
  const drugsResp = await fetchMockJson(`${baseUrl}/v2/faction/drugs`);
  assert.equal(drugsResp.status, 200);
  const drugs = drugsResp.body.drugs as Array<{ ID: number; name: string; quantity: number }>;
  const xanaxDrug = drugs.find((d) => d.ID === 206);
  assert.ok(xanaxDrug);
  assert.equal(xanaxDrug.name, 'Xanax');
  assert.equal(xanaxDrug.quantity, 246);

  // Fetch full armory inventory, balances, members, and item market values
  const armoryResp = await fetchMockJson(
    `${baseUrl}/faction/?selections=weapons,armor,drugs,boosters,medical,temporary,caches,cesium`,
  );
  assert.equal(armoryResp.status, 200);

  const balanceResp = await fetchMockJson(`${baseUrl}/v2/faction/balance`);
  assert.equal(balanceResp.status, 200);

  const membersResp = await fetchMockJson(`${baseUrl}/v2/faction/members`);
  const memberNames = new Map(
    (membersResp.body.members as Array<{ id: number; name: string }>).map((m) => [m.id, m.name]),
  );

  const itemsResp = await fetchMockJson(`${baseUrl}/v2/torn/items`);
  const marketValues = extractItemMarketValues(itemsResp.body);
  assert.ok(marketValues.get(206)! > 0);

  const snapshot = normalizeArmoryData({
    armoryPayload: armoryResp.body,
    balancePayload: balanceResp.body,
    marketValues,
    memberNames,
    factionId: MOCK_FACTION_ID,
    factionName: MOCK_FACTION_NAME,
  });

  assert.ok(snapshot.items.length >= 18);
  assert.ok(snapshot.totalArmoryWorth > 0);

  // Walk /v2/faction/news across armoryAction,armoryDeposit + crime + rankedWar using sort=DESC & nanostamp pagination
  const eventsById = new Map<string, ArmoryLedgerEvent>();
  let armoryNewsPages = 0;

  for (const cat of ['armoryAction,armoryDeposit', 'crime', 'rankedWar']) {
    let nextUrl: string | null = `${baseUrl}/v2/faction/news?cat=${cat}&limit=100&sort=DESC&striptags=false`;
    const seenUrls = new Set<string>();
    while (nextUrl) {
      assert.equal(seenUrls.has(nextUrl), false, `Pagination loop detected at ${nextUrl}`);
      seenUrls.add(nextUrl);

      const pageResp = await fetchMockJson(nextUrl);
      assert.equal(pageResp.status, 200);
      if (cat === 'armoryAction,armoryDeposit') {
        armoryNewsPages += 1;
      }

      const rawEntries = pageResp.body.news as Array<{ id: string; timestamp: number; text: string }>;
      for (const raw of rawEntries) {
        const parsed = parseArmoryNewsEntry(raw);
        eventsById.set(parsed.id, parsed);
      }

      const links = (pageResp.body._metadata as { links?: { prev?: string | null; next?: string | null } })?.links;
      if (links?.prev) {
        assert.match(links.prev, /nanostamp=\d+/, 'Expected DESC pagination link to use nanostamp cursor');
      }
      nextUrl = links?.prev ?? null;
    }
  }

  assert.ok(
    armoryNewsPages >= 2,
    `Expected armoryAction,armoryDeposit news to paginate across >=2 pages via nanostamp, got ${armoryNewsPages}`,
  );

  const allEvents = Array.from(eventsById.values());
  const timestamps = allEvents.map((e) => e.timestamp);
  const report = buildArmoryReconciliation(allEvents, snapshot, {
    factionId: MOCK_FACTION_ID,
    oldestSyncedTs: Math.min(...timestamps),
    newestSyncedTs: Math.max(...timestamps),
    fullHistoryComplete: true,
    coveredRanges: [{ from: 0, to: 1_760_000_000 }],
    totalEvents: allEvents.length,
    updatedAt: Date.now(),
  });

  assert.equal(report.summary.unclassifiedCount, 0, 'Expected 0 unclassified armory news events');
  assert.equal(report.summary.fullHistoryComplete, true);

  for (const row of report.items) {
    assert.equal(
      row.status,
      'reconciled',
      `Expected ${row.itemName} to reconcile cleanly, got status=${row.status} impliedStartingStock=${row.impliedStartingStock}`,
    );
    assert.equal(
      row.impliedStartingStock,
      0,
      `Expected ${row.itemName} impliedStartingStock === 0, got ${row.impliedStartingStock}`,
    );
  }

  const xanaxRow = report.items.find((r) => r.itemKey === 'xanax');
  assert.ok(xanaxRow);
  assert.equal(xanaxRow.deposited, 314);
  assert.equal(xanaxRow.used, 64);
  assert.equal(xanaxRow.retrievedOrGiven, 4);
  assert.equal(xanaxRow.currentStock, 246);

  const flashRow = report.items.find((r) => r.itemKey === 'flash grenade');
  assert.ok(flashRow);
  assert.equal(flashRow.deposited, 120);
  assert.equal(flashRow.loaned, 45);
  assert.equal(flashRow.returned, 9);
  assert.equal(flashRow.currentLoaned, 12);
  assert.equal(flashRow.consumedTemporary, 24);
  assert.equal(flashRow.currentStock, 96);
  assert.equal(flashRow.status, 'reconciled');
});
