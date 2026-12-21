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
  ['attacks', () => React.createElement(AttacksTable, { members: [], onExportCsv() {} }), 12],
  ['revives', () => React.createElement(RevivesTable, { members: [], onExportCsv() {} }), 7],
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

test('attack columns keep member identity available and disclosure named on desktop', () => {
  const html = renderToStaticMarkup(React.createElement(AttacksTable, { members: [], onExportCsv() {} }));
  assert.match(html, /<input[^>]*disabled=""[^>]*checked=""/);
  assert.match(html, /Member \(always shown\)/);
  assert.match(html, /<fieldset[^>]*>[\s\S]*?<legend[^>]*>Visible columns<\/legend>/);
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
