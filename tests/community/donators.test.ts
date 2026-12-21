import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import {
  CREATOR_NAME,
  CREATOR_TORN_ID,
  CREATOR_TORN_PROFILE_URL,
  TOP_DONATORS,
  formatTornProfileUrl,
  formatXanaxCount,
  getDonatorTierLabel,
  getTotalDonatedXanax,
  sortDonators,
  type DonatorEntry,
} from '../../src/lib/donators';

describe('donators module', () => {
  test('exposes accurate creator patronage constants and valid donators list', () => {
    assert.equal(CREATOR_NAME, 'Epeat');
    assert.equal(CREATOR_TORN_ID, 3633222);
    assert.equal(CREATOR_TORN_PROFILE_URL, 'https://www.torn.com/profiles.php?XID=3633222');
    assert.equal(Array.isArray(TOP_DONATORS), true);
    for (const entry of TOP_DONATORS) {
      assert.ok(typeof entry.name === 'string' && entry.name.trim().length > 0);
      assert.ok(Number.isInteger(entry.tornId) && entry.tornId > 0);
      assert.ok(Number.isInteger(entry.xanaxCount) && entry.xanaxCount > 0);
    }
  });

  test('formatTornProfileUrl builds valid Torn profile links and rejects invalid IDs', () => {
    assert.equal(formatTornProfileUrl(3633222), 'https://www.torn.com/profiles.php?XID=3633222');
    assert.equal(formatTornProfileUrl('3633222'), 'https://www.torn.com/profiles.php?XID=3633222');
    assert.equal(formatTornProfileUrl(' 42 '), 'https://www.torn.com/profiles.php?XID=42');

    assert.throws(() => formatTornProfileUrl(0), RangeError);
    assert.throws(() => formatTornProfileUrl(-12), RangeError);
    assert.throws(() => formatTornProfileUrl(3.14), RangeError);
    assert.throws(() => formatTornProfileUrl('abc'), RangeError);
    assert.throws(() => formatTornProfileUrl('3633222&evil=1'), RangeError);
  });

  test('sortDonators ranks by xanaxCount descending, then name ascending (case-insensitive), then tornId', () => {
    const sample: DonatorEntry[] = [
      { name: 'zara', tornId: 500, xanaxCount: 25, tier: 'patron' },
      { name: 'Alice', tornId: 300, xanaxCount: 50, tier: 'benefactor' },
      { name: 'bravo', tornId: 200, xanaxCount: 25, tier: 'patron' },
      { name: 'Alpha', tornId: 100, xanaxCount: 25, tier: 'founding' },
      { name: 'Alpha', tornId: 90, xanaxCount: 25, tier: 'founding' },
    ];
    const snapshot = sample.map((entry) => ({ ...entry }));

    const ranked = sortDonators(sample);

    // Input array is never mutated
    assert.deepEqual(sample, snapshot);

    assert.deepEqual(
      ranked.map((entry) => ({
        rank: entry.rank,
        name: entry.name,
        tornId: entry.tornId,
        xanaxCount: entry.xanaxCount,
      })),
      [
        { rank: 1, name: 'Alice', tornId: 300, xanaxCount: 50 },
        { rank: 2, name: 'Alpha', tornId: 90, xanaxCount: 25 },
        { rank: 3, name: 'Alpha', tornId: 100, xanaxCount: 25 },
        { rank: 4, name: 'bravo', tornId: 200, xanaxCount: 25 },
        { rank: 5, name: 'zara', tornId: 500, xanaxCount: 25 },
      ],
    );
  });

  test('totals, Xanax formatting, and patronage tier labels behave cleanly', () => {
    const sample: DonatorEntry[] = [
      { name: 'One', tornId: 1, xanaxCount: 10 },
      { name: 'Two', tornId: 2, xanaxCount: 1240 },
      { name: 'Zero', tornId: 3, xanaxCount: 0 },
    ];
    assert.equal(getTotalDonatedXanax(sample), 1250);
    assert.equal(getTotalDonatedXanax([]), 0);

    assert.equal(formatXanaxCount(0), '0 Xanax');
    assert.equal(formatXanaxCount(1), '1 Xanax');
    assert.equal(formatXanaxCount(1250), '1,250 Xanax');
    assert.equal(formatXanaxCount(-5), '0 Xanax');

    assert.equal(getDonatorTierLabel('founding'), 'Founding Patron');
    assert.equal(getDonatorTierLabel('benefactor'), 'Press Benefactor');
    assert.equal(getDonatorTierLabel('patron'), 'Lead Patron');
    assert.equal(getDonatorTierLabel('supporter'), 'Patron');
    assert.equal(getDonatorTierLabel(undefined), null);
  });
});
