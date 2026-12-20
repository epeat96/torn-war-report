import test from "node:test";
import assert from "node:assert/strict";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ReportCharts } from "../../src/components/war/ReportCharts";
test("charts are opt-in and offer a named control and table fallback without SVG at initial render", () => {
  const html = renderToStaticMarkup(
    <ReportCharts
      members={[]}
      meta={{
        ourFactionId: 55523,
        opposingFactionName: "Fixture",
        factionMeanValidScore: 0,
        totalDefensiveHosps: 0,
        totalDefensiveRevives: 0,
        totalOffensiveRevives: 0,
      }}
    />,
  );
  assert.match(html, /Show charts/);
  assert.match(html, /aria-expanded="false"/);
  assert.match(html, /tables/);
  assert.ok(!html.includes("<svg"));
});
