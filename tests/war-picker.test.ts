import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  WarPickerPanel,
  formatWarWindow,
  getWarOutcomeLabel,
  hasWarId,
  parseOptionalFactionId,
  validateCustomRangeDraft,
  type WarPickerPanelProps,
} from '../src/components/war/WarPickerPanel';
import type { RankedWarSummary } from '../src/lib/torn-client';

const LIVE_WAR: RankedWarSummary = {
  warId: 9012,
  start: 1734652800, // 20 Dec 2024, 00:00:00 TCT
  end: 0,
  isLive: true,
  target: 5000,
  winnerId: null,
  ourFactionId: 100,
  ourFactionName: 'Midnight Press',
  ourScore: 2450,
  opposingFactionId: 200,
  opposingFactionName: 'Red Gazette',
  opposingScore: 1980,
};

const PAST_VICTORY_WAR: RankedWarSummary = {
  warId: 8801,
  start: 1733961600, // 12 Dec 2024, 00:00:00 TCT
  end: 1734048000, // 13 Dec 2024, 00:00:00 TCT
  isLive: false,
  target: 4000,
  winnerId: 100,
  ourFactionId: 100,
  ourFactionName: 'Midnight Press',
  ourScore: 4012,
  opposingFactionId: 300,
  opposingFactionName: 'Shadow Herald',
  opposingScore: 2890,
};

const PAST_DEFEAT_WAR: RankedWarSummary = {
  warId: 8700,
  start: 1733356800,
  end: 1733443200,
  isLive: false,
  target: 3500,
  winnerId: 400,
  ourFactionId: 100,
  ourFactionName: 'Midnight Press',
  ourScore: 2100,
  opposingFactionId: 400,
  opposingFactionName: 'Copper Wire',
  opposingScore: 3505,
};

function baseProps(overrides: Partial<WarPickerPanelProps> = {}): WarPickerPanelProps {
  return {
    wars: [LIVE_WAR, PAST_VICTORY_WAR, PAST_DEFEAT_WAR],
    selectedWarId: null,
    onSelectWar() {},
    onFetchCustomRange() {},
    onIncrementalRefresh() {},
    onRefreshFinalFlags() {},
    cachedWarIds: new Set<number>(),
    needsFinalRefreshWarIds: new Set<number>(),
    isFetching: false,
    progress: null,
    onCancelFetch() {},
    ...overrides,
  };
}

test('WarPickerPanel helper functions compute outcomes, UTC windows, optional faction IDs, and custom range validation', () => {
  assert.equal(getWarOutcomeLabel(LIVE_WAR), 'LIVE');
  assert.equal(getWarOutcomeLabel(PAST_VICTORY_WAR), 'Victory');
  assert.equal(getWarOutcomeLabel(PAST_DEFEAT_WAR), 'Defeat');
  assert.equal(getWarOutcomeLabel({ ...PAST_VICTORY_WAR, winnerId: null }), 'Ended');

  const liveWindow = formatWarWindow(LIVE_WAR);
  assert.match(liveWindow, /20 Dec 2024, 00:00:00 TCT/);
  assert.match(liveWindow, /LIVE/i);

  const pastWindow = formatWarWindow(PAST_VICTORY_WAR);
  assert.match(pastWindow, /12 Dec 2024, 00:00:00 TCT/);
  assert.match(pastWindow, /13 Dec 2024, 00:00:00 TCT/);

  assert.deepEqual(parseOptionalFactionId(''), { value: null, error: null });
  assert.deepEqual(parseOptionalFactionId('   '), { value: null, error: null });
  assert.deepEqual(parseOptionalFactionId('45123'), { value: 45123, error: null });
  assert.ok(parseOptionalFactionId('0').error);
  assert.ok(parseOptionalFactionId('-5').error);
  assert.ok(parseOptionalFactionId('12abc').error);

  const valid = validateCustomRangeDraft({
    startDate: '2026-03-01',
    startTime: '00:00:00',
    endDate: '2026-03-03',
    endTime: '12:30:00',
    opposingFactionId: '55123',
  });
  assert.equal('error' in valid, false);
  if (!('error' in valid)) {
    assert.equal(valid.opposingFactionId, 55123);
    assert.equal(valid.to - valid.from, 2 * 86400 + 12 * 3600 + 30 * 60);
  }

  const validNoOpp = validateCustomRangeDraft({
    startDate: '2026-03-01',
    startTime: '00:00',
    endDate: '2026-03-02',
    endTime: '00:00',
    opposingFactionId: '',
  });
  assert.equal('error' in validNoOpp, false);
  if (!('error' in validNoOpp)) {
    assert.equal(validNoOpp.opposingFactionId, null);
  }

  const reversed = validateCustomRangeDraft({
    startDate: '2026-03-05',
    startTime: '00:00:00',
    endDate: '2026-03-01',
    endTime: '00:00:00',
    opposingFactionId: '',
  });
  assert.equal('error' in reversed, true);

  const tooLong = validateCustomRangeDraft({
    startDate: '2026-01-01',
    startTime: '00:00:00',
    endDate: '2026-03-15',
    endTime: '00:00:00',
    opposingFactionId: '',
  });
  assert.equal('error' in tooLong, true);

  const badFaction = validateCustomRangeDraft({
    startDate: '2026-03-01',
    startTime: '00:00:00',
    endDate: '2026-03-02',
    endTime: '00:00:00',
    opposingFactionId: 'not-a-number',
  });
  assert.equal('error' in badFaction, true);

  assert.equal(hasWarId(new Set([9012]), 9012), true);
  assert.equal(hasWarId(new Set([9012]), 8801), false);
  assert.equal(hasWarId([8801], 8801), true);
  assert.equal(hasWarId(undefined, 8801), false);
});

test('WarPickerPanel renders live and past ranked wars with opponent, war ID, score, UTC timestamps, and cache/final-flag actions', () => {
  const html = renderToStaticMarkup(
    React.createElement(
      WarPickerPanel,
      baseProps({
        selectedWarId: 9012,
        cachedWarIds: new Set([9012, 8801]),
        needsFinalRefreshWarIds: new Set([8801]),
      }),
    ),
  );

  // Live war details + LIVE badge
  assert.ok(html.includes('Red Gazette'));
  assert.ok(html.includes('#9012'));
  assert.ok(html.includes('LIVE'));
  assert.ok(html.includes('2,450'));
  assert.ok(html.includes('1,980'));
  assert.ok(html.includes('20 Dec 2024, 00:00:00 TCT'));

  // Past wars details + Victory/Defeat + UTC end
  assert.ok(html.includes('Shadow Herald'));
  assert.ok(html.includes('#8801'));
  assert.ok(html.includes('Victory'));
  assert.ok(html.includes('13 Dec 2024, 00:00:00 TCT'));
  assert.ok(html.includes('Copper Wire'));
  assert.ok(html.includes('Defeat'));

  // Incremental refresh shown for cached wars (2 of 3 wars)
  const incMatches = html.match(/Incremental refresh/g) ?? [];
  assert.equal(incMatches.length, 2);

  // Refresh final flags shown only for wars needing final flag refresh (1 of 3 wars)
  const finalMatches = html.match(/Refresh final flags/g) ?? [];
  assert.equal(finalMatches.length, 1);
});

test('WarPickerPanel renders custom UTC date/time range form with optional opposing faction ID override', () => {
  const html = renderToStaticMarkup(
    React.createElement(
      WarPickerPanel,
      baseProps({
        initialMode: 'custom',
      }),
    ),
  );

  assert.ok(html.includes('Start date (TCT)'));
  assert.ok(html.includes('Start time (TCT)'));
  assert.ok(html.includes('End date (TCT)'));
  assert.ok(html.includes('End time (TCT)'));
  assert.ok(html.includes('Opposing faction ID'));
  assert.ok(html.includes('Fetch custom range'));
});

test('WarPickerPanel renders live fetch progress with phase, page, rows fetched, and Cancel button while fetching', () => {
  const html = renderToStaticMarkup(
    React.createElement(
      WarPickerPanel,
      baseProps({
        isFetching: true,
        progress: {
          phase: 'attacks',
          page: 3,
          rowsFetched: 287,
          message: 'Fetched attacks page 3 (287 unique rows)',
        },
      }),
    ),
  );

  assert.match(html, /role="status"/);
  assert.match(html, /Attacks/i);
  assert.ok(html.includes('Page 3'));
  assert.ok(html.includes('287'));
  assert.ok(html.includes('Cancel'));
});

test('WarPickerPanel renders an empty state when no ranked wars exist', () => {
  const html = renderToStaticMarkup(
    React.createElement(
      WarPickerPanel,
      baseProps({
        wars: [],
      }),
    ),
  );

  assert.match(html, /No ranked wars/i);
  assert.ok(html.includes('Custom TCT range'));
});
