import test from "node:test";
import assert from "node:assert/strict";
import { renderToStaticMarkup } from "react-dom/server";
import { ReportCharts } from "../../src/components/war/ReportCharts";

const fixtureMeta = {
  ourFactionId: 55523,
  opposingFactionName: "Fixture",
  factionMeanValidScore: 0,
  totalDefensiveHosps: 0,
  totalDefensiveRevives: 0,
  totalOffensiveRevives: 0,
};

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
