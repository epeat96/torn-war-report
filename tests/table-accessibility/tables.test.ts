import assert from 'node:assert/strict';
import { test } from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import AttacksTable from '../../src/components/war/AttacksTable';
import { RevivesTable } from '../../src/components/war/RevivesTable';
import { KpiTile } from '../../src/components/war/KpiTile';
import { member } from '../exports-charts/fixtures';

for (const [name, render, count] of [
  ['attacks', () => React.createElement(AttacksTable, { members: [], onExportCsv() {} }), 11],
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
test('attack table shows points already earned from outgoing war losses on desktop and mobile',()=>{
 const html=renderToStaticMarkup(React.createElement(AttacksTable,{members:[member({lostWarAttacks:3,lostWarScore:3,losses:8})],onExportCsv(){}}));
 assert.match(html,/Lost war points/);
 assert.match(html,/<td[^>]*title="3 lost war attacks"[^>]*>3<small[^>]*>3 attacks<\/small><\/td>/);
 assert.match(html,/Lost war points:<\/span><span[^>]*title="3 lost war attacks"[^>]*>3<small[^>]*>3 attacks<\/small><\/span>/);
 assert.equal((html.match(/>3 attacks<\/small>/g)??[]).length,2,'attack counts are visible in both layouts');
 const old=renderToStaticMarkup(React.createElement(AttacksTable,{members:[member()],onExportCsv(){}}));
 assert.match(old,/title="Not recorded in this saved report; regenerate to see loss points">—/);
});

test('attack columns keep member identity available and disclosure named on desktop', () => {
  const html = renderToStaticMarkup(React.createElement(AttacksTable, { members: [], onExportCsv() {} }));
  assert.match(html, /<input[^>]*disabled=""[^>]*checked=""/);
  assert.match(html, /Member \(always shown\)/);
  assert.match(html, /<fieldset[^>]*>[\s\S]*?<legend[^>]*>Visible columns<\/legend>/);
});

test('KPI values have semantic labels and understandable visible definitions', () => {
  const html = renderToStaticMarkup(React.createElement(KpiTile, { meta: {
    ourFactionId: 1, opposingFactionName: 'Fixture', factionMeanValidScore: 2.5,
    totalDefensiveHosps: 3, totalDefensiveRevives: 4, totalOffensiveRevives: 5,
  }}));
  assert.equal((html.match(/<dt\b/g) ?? []).length, 4);
  assert.equal((html.match(/<dd\b/g) ?? []).length, 4);
  assert.match(html, /all faction members in the report, even those with zero points/);
  assert.match(html, /own faction/);
  assert.match(html, /successful revives/i);
  const scoreHelp = renderToStaticMarkup(React.createElement(AttacksTable, { members: [], onExportCsv() {} }));
  assert.match(scoreHelp, /other revives × 3/);
});
