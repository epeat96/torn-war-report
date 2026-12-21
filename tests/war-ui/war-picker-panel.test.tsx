import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  WarPickerPanel,
  parseWarIdInput,
  type WarPickerPanelProps,
} from '../../src/components/war/WarPickerPanel';

function makeProps(overrides: Partial<WarPickerPanelProps> = {}): WarPickerPanelProps {
  return {
    wars: [],
    selectedWarId: null,
    onSelectWar() {},
    onLookupWarId() {},
    onFetchCustomRange() {},
    ...overrides,
  };
}

test('parseWarIdInput validates positive integer rankIDs and rejects invalid values', () => {
  assert.deepEqual(parseWarIdInput('44812'), { value: 44812, error: null });
  assert.deepEqual(parseWarIdInput('  9001  '), { value: 9001, error: null });
  assert.ok(parseWarIdInput('').error);
  assert.ok(parseWarIdInput('   ').error);
  assert.ok(parseWarIdInput('0').error);
  assert.ok(parseWarIdInput('-12').error);
  assert.ok(parseWarIdInput('44.5').error);
  assert.ok(parseWarIdInput('rankID=44812').error);
});

test('WarPickerPanel renders War ID (rankID) tab, lookup form, Faction Warfare hint, and error state', () => {
  const html = renderToStaticMarkup(
    React.createElement(
      WarPickerPanel,
      makeProps({
        initialMode: 'war-id',
        warIdError: 'Ranked war #99999 was not found.',
      }),
    ),
  );

  assert.ok(html.includes('War ID (rankID)'));
  assert.match(html, /<form[^>]*method="post"/i);
  assert.ok(html.includes('rankID='));
  assert.match(html, /Faction → Warfare → Ranked Wars/);
  assert.ok(html.includes('Load war by ID'));
  assert.match(html, /role="alert"/);
  assert.ok(html.includes('Ranked war #99999 was not found.'));
});
