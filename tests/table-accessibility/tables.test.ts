import assert from 'node:assert/strict';
import { test } from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import AttacksTable from '../../src/components/war/AttacksTable';
import { RevivesTable } from '../../src/components/war/RevivesTable';
import { KpiTile } from '../../src/components/war/KpiTile';
import { ScoringRulesPanel } from '../../src/components/war/ScoringRulesPanel';
import { createDefaultScoringConfig } from '../../src/lib/warConfig';
import { member } from '../exports-charts/fixtures';

for (const [name, render, count] of [
  ['attacks', () => React.createElement(AttacksTable, { members: [], onExportCsv() {} }), 15],
  ['revives', () => React.createElement(RevivesTable, { members: [], onExportCsv() {} }), 8],
] as const) {
  test(`${name} exposes named tables and native scoped sort buttons`, () => {
    const html = renderToStaticMarkup(render());
    assert.match(html, /<caption[^>]*>Member (attacks and score|revives)/);
    const headers = html.match(/<th\s[^>]*>[\s\S]*?<\/th>/g) ?? [];
    assert.equal(headers.length, count);
    for (const header of headers) {
      assert.match(header, /scope="col"/);
      assert.match(header, /<button[^>]*type="button"/);
      assert.doesNotMatch(header, /aria-sort=/, 'unsorted headers should not announce a sort order');
    }
    assert.match(html, /role="status"/);
    assert.match(html, /No (attack|revive) data available/);
  });
  test(`${name} exposes mobile sort and direction controls`, () => {
    const html = renderToStaticMarkup(render());
    assert.match(html, /<label[^>]*for="[^"]+"[^>]*>Sort by<\/label>/);
    assert.match(html, /<select[^>]*id="[^"]+"/);
    assert.match(html, /aria-label="Sort ascending"/);
    assert.match(html, /aria-label="Sort descending"/);
    assert.match(html, /aria-pressed="false"/);
  });
}

test('attack table exposes War Wins, Verified Assists, Unverified Assists, and War Losses with tooltips in desktop and mobile', () => {
  const html = renderToStaticMarkup(React.createElement(AttacksTable, {
    members: [member({
      inside: 12,
      warWins: 6,
      verifiedAssists: 2,
      unverifiedAssists: 1,
      warLosses: 3,
      losses: 8,
    })],
    onExportCsv() {},
  }));
  assert.match(html, /War Wins/);
  assert.match(html, /Verified Assists/);
  assert.match(html, /Unverified Assists/);
  assert.match(html, /War Losses/);
  assert.match(html, /group modifier &gt; 1/);
  assert.match(html, /interrupted or did not match a teammate/);
  assert.match(html, /title="6 winning war hits"[^>]*>6</);
  assert.match(html, /title="2 verified war assists \(matched teammate winning group hit within ±10s\)"[^>]*>2</);
  assert.match(html, /title="1 unverified or interrupted war assists"[^>]*>1</);
  assert.match(html, /title="3 non-winning outgoing war attempts"[^>]*>3</);
  assert.doesNotMatch(html, /Earned Shares/);
  assert.doesNotMatch(html, /minimum shares/i);

  const legacy = renderToStaticMarkup(React.createElement(AttacksTable, {
    members: [member()],
    onExportCsv() {},
  }));
  assert.match(legacy, /title="Not recorded in this saved report; regenerate to see war breakdown"[^>]*>—/);
});

test('attack columns keep member identity available and disclosure collapsed by default with count summary', () => {
  const html = renderToStaticMarkup(React.createElement(AttacksTable, { members: [], onExportCsv() {} }));
  assert.match(html, /<details class="[^"]*"><summary[^>]*>Choose columns \(15 of 20 shown\)<\/summary>/);
  assert.doesNotMatch(html, /<details[^>]*\bopen(?:=""|(?:\s|>))[^>]*><summary[^>]*>Choose columns/);
  assert.match(html, /<input[^>]*disabled=""[^>]*checked=""/);
  assert.match(html, /Member \(always shown\)/);
  assert.match(html, /<fieldset[^>]*>[\s\S]*?<legend[^>]*>Visible columns<\/legend>/);
});

test('AttacksTable and RevivesTable use singular/plural member counts and sticky opaque Member columns', () => {
  const oneAttackHtml = renderToStaticMarkup(React.createElement(AttacksTable, {
    members: [member({ attackerId: 1, member: 'Kaladin' })],
    onExportCsv() {},
  }));
  assert.match(oneAttackHtml, /Report order\.\s+1 member\./);
  assert.doesNotMatch(oneAttackHtml, /\b1 members\./);

  const twoAttacksHtml = renderToStaticMarkup(React.createElement(AttacksTable, {
    members: [
      member({ attackerId: 1, member: 'Kaladin' }),
      member({ attackerId: 2, member: 'Adolin' }),
    ],
    onExportCsv() {},
  }));
  assert.match(twoAttacksHtml, /Report order\.\s+2 members\./);
  assert.match(twoAttacksHtml, /<th[^>]*scope="col"[^>]*class="[^"]*\[overflow-wrap:normal\] break-normal[^"]*sticky left-0 z-20 bg-base-100[^"]*"[^>]*>[\s\S]*?Member/);
  assert.match(twoAttacksHtml, /<th[^>]*scope="row"[^>]*class="[^"]*sticky left-0 z-10[^"]*bg-base-100[^"]*"[^>]*><a[^>]*href="https:\/\/www\.torn\.com\/profiles\.php\?XID=1"[^>]*rel="noopener noreferrer"[^>]*>Kaladin<\/a><\/th>/);
  assert.match(twoAttacksHtml, /<th[^>]*scope="row"[^>]*class="[^"]*sticky left-0 z-10[^"]*bg-base-200[^"]*"[^>]*><a[^>]*href="https:\/\/www\.torn\.com\/profiles\.php\?XID=2"[^>]*rel="noopener noreferrer"[^>]*>Adolin<\/a><\/th>/);

  const oneReviveHtml = renderToStaticMarkup(React.createElement(RevivesTable, {
    members: [
      { reviverId: 1, member: 'Lirin', total: 4, successful: 3, offensive: 1, defensive: 2, failed: 1, avgChancePct: 75.0 },
    ],
    onExportCsv() {},
  }));
  assert.match(oneReviveHtml, /Report order\.\s+1 member\./);
  assert.doesNotMatch(oneReviveHtml, /\b1 members\./);

  const twoRevivesHtml = renderToStaticMarkup(React.createElement(RevivesTable, {
    members: [
      { reviverId: 1, member: 'Lirin', total: 4, successful: 3, offensive: 1, defensive: 2, failed: 1, avgChancePct: 75.0 },
      { reviverId: 2, member: 'Renarin', total: 2, successful: 2, offensive: 0, defensive: 2, failed: 0, avgChancePct: 95.0 },
    ],
    onExportCsv() {},
  }));
  assert.match(twoRevivesHtml, /Report order\.\s+2 members\./);
  assert.match(twoRevivesHtml, /<th[^>]*scope="col"[^>]*class="[^"]*\[overflow-wrap:normal\] break-normal[^"]*sticky left-0 z-20 bg-base-300[^"]*"[^>]*>[\s\S]*?Member/);
  assert.match(twoRevivesHtml, /<th[^>]*scope="row"[^>]*class="[^"]*sticky left-0 z-10[^"]*bg-base-300[^"]*"[^>]*>Lirin<\/th>/);
  assert.match(twoRevivesHtml, /<th[^>]*scope="row"[^>]*class="[^"]*sticky left-0 z-10[^"]*bg-base-200[^"]*"[^>]*>Renarin<\/th>/);
});

test('RevivesTable displays Our Faction (Def), War Opponent (Off), Outside, and Failed columns so successful revives always add up', () => {
  const html = renderToStaticMarkup(React.createElement(RevivesTable, {
    members: [
      {
        reviverId: 9,
        member: 'OutsideReviver',
        total: 1,
        successful: 1,
        defensive: 0,
        offensive: 0,
        outside: 1,
        failed: 0,
        avgChancePct: 88.5,
      },
    ],
    onExportCsv() {},
  }));

  assert.match(html, /Our Faction \(Def\)/);
  assert.match(html, /War Opponent \(Off\)/);
  assert.match(html, /Outside<\/span>/);
  assert.match(html, /Outside:<\/span><span[^>]*>1<\/span>/);
  assert.match(html, /Our Faction \(Def\), War Opponent \(Off\), and Outside count successful revives and add up to Successful/);
});

test('ScoringRulesPanel renders editable score weights without share tiers or role floors', () => {
  const config = createDefaultScoringConfig();
  const html = renderToStaticMarkup(React.createElement(ScoringRulesPanel, {
    config,
    onChange() {},
    onReset() {},
  }));
  assert.match(html, /Scoring Rules/);
  assert.match(html, /Reset to Defaults/);
  assert.match(html, /War Wins/);
  assert.match(html, /Verified Assists/);
  assert.match(html, /Unverified Assists/);
  assert.match(html, /War Losses/);
  assert.match(html, /Friendly Revives/);
  assert.match(html, /Enemy Revives/);
  assert.doesNotMatch(html, /Share Tiers/i);
  assert.doesNotMatch(html, /Max Share Multiplier/i);
  assert.doesNotMatch(html, /Rank Minimum Share Floors/i);
});

test('KPI values have semantic labels and understandable visible definitions', () => {
  const html = renderToStaticMarkup(React.createElement(KpiTile, { meta: {
    ourFactionId: 1, opposingFactionName: 'Fixture', factionMeanValidScore: 2.5,
    totalDefensiveHosps: 3, totalDefensiveRevives: 4, totalOffensiveRevives: 5,
  }}));
  assert.equal((html.match(/<dt\b/g) ?? []).length, 4);
  assert.equal((html.match(/<dd\b/g) ?? []).length, 4);
  assert.match(html, /all faction members in the report, even those with zero points/);
  assert.doesNotMatch(html, /score tier/i);
  assert.match(html, /own faction/);
  assert.match(html, /successful revives/i);
  const scoreHelp = renderToStaticMarkup(React.createElement(AttacksTable, { members: [], onExportCsv() {} }));
  assert.match(scoreHelp, /other revives × 3/);
  assert.doesNotMatch(scoreHelp, /Earned Shares/i);
});
