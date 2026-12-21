import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  DEFAULT_INCLUDED_CONTRIBUTIONS,
  buildOutsideHitFilter,
  buildTornChainReportUrl,
  classifyChainsForWar,
  createDefaultOutsideHitSelection,
  formatPayoutCutoffTct,
  parsePayoutCutoffTct,
  type WarTimeWindow,
} from '../../src/lib/chain-selection';
import {
  summarizeProgressiveChainState,
  type FactionChainSummary,
} from '../../src/lib/torn-client';
import { ChainPickerPanel } from '../../src/components/war/ChainPickerPanel';
import { IncludedContributionsPanel } from '../../src/components/war/IncludedContributionsPanel';

const WAR_WINDOW: WarTimeWindow = {
  start: 1766188800, // 20/12/2025 00:00:00 TCT
  end: 1766275200, // 21/12/2025 00:00:00 TCT
};

const SAMPLE_CHAINS: FactionChainSummary[] = [
  // Crosses war start
  { id: 501, chain: 50, respect: 240.5, start: 1766185200, end: 1766192400 },
  // Solo / failed chain attempt (<10 hits) inside war
  { id: 502, chain: 7, respect: 14.2, start: 1766200000, end: 1766200600 },
  // Completely within war
  { id: 503, chain: 100, respect: 512.0, start: 1766210000, end: 1766220000 },
  // Crosses war end
  { id: 504, chain: 25, respect: 115.0, start: 1766271600, end: 1766278800 },
  // Completely outside war
  { id: 505, chain: 250, respect: 1200.0, start: 1766300000, end: 1766310000 },
];

test('classifyChainsForWar classifies boundary-crossing chains, clamps effective bounds, and excludes <10 attempts', () => {
  const selection = createDefaultOutsideHitSelection(SAMPLE_CHAINS, WAR_WINDOW);
  const classified = classifyChainsForWar(SAMPLE_CHAINS, WAR_WINDOW, selection);

  const byId = new Map(classified.map((c) => [c.chainId, c]));

  // Chain 501: crosses start -> effectiveStart clamped to war start
  assert.equal(byId.get(501)!.boundaryStatus, 'crosses-start');
  assert.equal(byId.get(501)!.effectiveStart, WAR_WINDOW.start);
  assert.equal(byId.get(501)!.effectiveEnd, 1766192400);
  assert.equal(byId.get(501)!.selected, true);
  assert.equal(byId.get(501)!.reportUrl, buildTornChainReportUrl(501));
  assert.equal(byId.get(501)!.reportUrl, 'https://www.torn.com/war.php?step=chainreport&chainID=501');

  // Chain 502: <10 hits -> not completed, excluded
  assert.equal(byId.get(502)!.isCompletedChain, false);
  assert.equal(byId.get(502)!.selected, false);

  // Chain 503: within war
  assert.equal(byId.get(503)!.boundaryStatus, 'within-war');
  assert.equal(byId.get(503)!.selected, true);

  // Chain 504: crosses end -> effectiveEnd clamped to war end
  assert.equal(byId.get(504)!.boundaryStatus, 'crosses-end');
  assert.equal(byId.get(504)!.effectiveStart, 1766271600);
  assert.equal(byId.get(504)!.effectiveEnd, WAR_WINDOW.end);
  assert.equal(byId.get(504)!.selected, true);

  // Chain 505: completely outside war -> excluded
  assert.equal(byId.get(505)!.boundaryStatus, 'outside-war');
  assert.equal(byId.get(505)!.overlapsWar, false);
  assert.equal(byId.get(505)!.selected, false);

  // Simple chains-10-plus filter includes only 501, 503, 504 with clamped bounds
  const simpleFilter = buildOutsideHitFilter(selection, SAMPLE_CHAINS, WAR_WINDOW);
  assert.equal(simpleFilter.mode, 'chains-10-plus');
  assert.deepEqual(
    simpleFilter.includedChains?.map((c) => c.chainId),
    [501, 503, 504],
  );

  // Fine-tune mode with chain 501 unchecked includes only 503 and 504
  const fineTuneFilter = buildOutsideHitFilter(
    {
      viewMode: 'fine-tune',
      simpleMode: 'chains-10-plus',
      selectedChainIds: { 501: false, 503: true, 504: true },
    },
    SAMPLE_CHAINS,
    WAR_WINDOW,
  );
  assert.equal(fineTuneFilter.mode, 'selected-chains');
  assert.deepEqual(
    fineTuneFilter.includedChains?.map((c) => c.chainId),
    [503, 504],
  );
});

test('parsePayoutCutoffTct and formatPayoutCutoffTct enforce day-first DD/MM/YYYY and 24-hour TCT validation', () => {
  // Optional empty input
  assert.deepEqual(parsePayoutCutoffTct('', ''), { timestamp: null, error: null });

  // Valid DD/MM/YYYY + HH:MM
  const valid = parsePayoutCutoffTct('20/12/2026', '18:30');
  assert.equal(valid.error, null);
  assert.equal(valid.timestamp, Date.UTC(2026, 11, 20, 18, 30, 0) / 1000);
  assert.deepEqual(formatPayoutCutoffTct(valid.timestamp), {
    date: '20/12/2026',
    time: '18:30',
    display: '20/12/2026 18:30 TCT',
  });

  // Valid date-only defaults to 23:59:59 TCT
  const dateOnly = parsePayoutCutoffTct('29/02/2024');
  assert.equal(dateOnly.error, null);
  assert.equal(dateOnly.timestamp, Date.UTC(2024, 1, 29, 23, 59, 59) / 1000);
  assert.equal(formatPayoutCutoffTct(dateOnly.timestamp, { includeSeconds: true })?.display, '29/02/2024 23:59:59 TCT');

  // Rejects US MM/DD/YYYY (month 20), non-leap Feb 29, Feb 31, and invalid 24h times
  assert.ok(parsePayoutCutoffTct('12/20/2026', '12:00').error);
  assert.ok(parsePayoutCutoffTct('29/02/2025', '12:00').error);
  assert.ok(parsePayoutCutoffTct('31/02/2026', '12:00').error);
  assert.ok(parsePayoutCutoffTct('20/12/2026', '24:00').error);
  assert.ok(parsePayoutCutoffTct('20/12/2026', '12:60').error);
  assert.ok(parsePayoutCutoffTct('', '12:00').error);
});

test('ChainPickerPanel renders Simple mode, Fine-tune mode with Torn links, progressive loading banner, and retry CTA', () => {
  const simpleSelection = createDefaultOutsideHitSelection(SAMPLE_CHAINS, WAR_WINDOW);
  const loadingState = summarizeProgressiveChainState(
    [
      { summary: SAMPLE_CHAINS[0], status: 'loaded', report: null, error: null, attempts: 1 },
      { summary: SAMPLE_CHAINS[2], status: 'loading', report: null, error: null, attempts: 1 },
    ],
    true,
  );

  const simpleHtml = renderToStaticMarkup(
    React.createElement(ChainPickerPanel, {
      chains: SAMPLE_CHAINS,
      warWindow: WAR_WINDOW,
      selection: simpleSelection,
      onChangeSelection() {},
      loadState: loadingState,
    }),
  );

  assert.ok(simpleHtml.includes('Chains of 10+'));
  assert.ok(simpleHtml.includes('All outside hits'));
  assert.ok(simpleHtml.includes('Outside Hits'));
  assert.ok(simpleHtml.includes('Total Hits'));
  assert.match(simpleHtml, /data-testid="chains-loading-banner"/);

  const failureState = summarizeProgressiveChainState(
    [
      { summary: SAMPLE_CHAINS[0], status: 'loaded', report: null, error: null, attempts: 1 },
      {
        summary: SAMPLE_CHAINS[2],
        status: 'mismatched',
        report: null,
        error: 'Chain #503 hit count mismatch',
        mismatchReason: 'Chain #503 hit count mismatch',
        attempts: 1,
      },
    ],
    false,
  );

  const fineTuneHtml = renderToStaticMarkup(
    React.createElement(ChainPickerPanel, {
      chains: SAMPLE_CHAINS,
      warWindow: WAR_WINDOW,
      selection: { ...simpleSelection, viewMode: 'fine-tune' },
      onChangeSelection() {},
      loadState: failureState,
      onRetryFailedChains() {},
    }),
  );

  assert.ok(fineTuneHtml.includes('Chain #501'));
  assert.ok(fineTuneHtml.includes('Chain #503'));
  assert.ok(fineTuneHtml.includes('Chain #504'));
  assert.equal(fineTuneHtml.includes('Chain #502'), false, '<10 chain omitted from fine-tune list');
  assert.ok(fineTuneHtml.includes('https://www.torn.com/war.php?step=chainreport&amp;chainID=503'));
  assert.ok(fineTuneHtml.includes('Crosses war start'));
  assert.ok(fineTuneHtml.includes('Crosses war end'));
  assert.ok(fineTuneHtml.includes('Retry failed chains'));
  assert.match(fineTuneHtml, /not estimated/i);
  assert.match(fineTuneHtml, /1 failed\/solo attempt/i);
});

test('IncludedContributionsPanel renders all contribution toggles, DD/MM/YYYY TCT cutoff, and excluded members selector', () => {
  const cutoffTs = Date.UTC(2026, 11, 20, 18, 30, 0) / 1000;
  const html = renderToStaticMarkup(
    React.createElement(IncludedContributionsPanel, {
      contributions: {
        ...DEFAULT_INCLUDED_CONTRIBUTIONS,
        excludeChainBonusRespect: true,
        excludedMemberIds: [202],
      },
      onChangeContributions() {},
      payoutCutoffTs: cutoffTs,
      onChangePayoutCutoffTs() {},
      excludedAfterCutoffCount: 14,
      members: [
        { id: 101, name: 'Vesper', rank: 'Leader' },
        { id: 202, name: 'AltAccount', rank: 'Member' },
      ],
    }),
  );

  assert.ok(html.includes('Exclude non-chain outside hits'));
  assert.ok(html.includes('Exclude chain-bonus respect'));
  assert.ok(html.includes('Exclude outside (non-war) respect'));
  assert.ok(html.includes('Exclude non-war assists'));
  assert.ok(html.includes('Exclude non-war losses'));
  assert.ok(html.includes('DD/MM/YYYY'));
  assert.ok(html.includes('20/12/2026 18:30 TCT'));
  assert.ok(html.includes('14 post-cutoff events excluded'));
  assert.ok(html.includes('AltAccount'));
  assert.ok(html.includes('Clear exclusions (1)'));
});
