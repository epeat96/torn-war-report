import test from 'node:test';
import assert from 'node:assert/strict';
import { warControlsUrl, parseWarControlsUTC, validateWarControlsRange, formatWarControlsUTC, warControlsPreset, readWarControlsSource } from '../../src/lib/war-controls-state';

test('internal route normalizes root and production subpath slashes', () => {
  for (const base of ['', '/', '///']) assert.equal(warControlsUrl(base, '/war/accolades?reportName=A%2FB'), '/war/accolades?reportName=A%2FB');
  for (const base of ['/rosharan-palanaeum', '/rosharan-palanaeum/', 'rosharan-palanaeum//'])
    assert.equal(warControlsUrl(base, '//war/accolades'), '/rosharan-palanaeum/war/accolades');
});

test('UTC parser rejects malformed and normalized calendar dates and accepts native minute precision', () => {
  for (const [date, time] of [['', '12:00'], ['2026-02-30', '12:00'], ['2025-02-29', '12:00'], ['2026-01-01', '24:00'], ['2026-01-01', '12:00:61'], ['2026-01-01', 'abc']])
    assert.equal(parseWarControlsUTC(date, time), null);
  assert.equal(parseWarControlsUTC('2024-02-29', '12:34'), Date.parse('2024-02-29T12:34:00Z') / 1000);
});

test('range rejects nonfinite, reversed, zero, and excessive intervals', () => {
  for (const [from, to] of [[NaN, 123], [123, Infinity], [123, 123], [124, 123], [0, 123], [1e15, 1e15 + 100]])
    assert.ok(validateWarControlsRange(from, to, 31));
  assert.equal(validateWarControlsRange(100, 100 + 31 * 86400, 31), null);
  assert.match(validateWarControlsRange(100, 101 + 31 * 86400, 31)!, /31/);
});

test('UTC range, presets and event timestamps are consistent across DST', () => {
  const from = parseWarControlsUTC('2026-03-08', '01:30')!;
  const to = parseWarControlsUTC('2026-03-08', '03:30')!;
  assert.equal(to - from, 7200);
  assert.equal(formatWarControlsUTC(from), '8 Mar 2026, 01:30:00 TCT');
  assert.match(formatWarControlsUTC(NaN), /Invalid.*TCT/);
  assert.deepEqual(warControlsPreset(7, new Date('2026-03-09T00:30:00Z')), {
    startDate: '2026-03-03', startTime: '00:00:00', endDate: '2026-03-09', endTime: '23:59:59',
  });
});

test('legacy saved reports have no invented source or outcome', () => {
  assert.equal(readWarControlsSource({}), null);
  assert.equal(readWarControlsSource({ warControlsSource: { version: 1, from: NaN, to: 123, warResult: 'victory' } }), null);
  const source = { version: 1, from: 100, to: 200, warId: '46631', warResult: 'defeat' };
  assert.deepEqual(readWarControlsSource({ warControlsSource: source }), source);
});
