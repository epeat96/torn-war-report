import assert from 'node:assert/strict';
import test from 'node:test';
import { WAR_CONFIG } from '../../src/lib/warConfig';
import { buildWarMetrics, computeValidScore } from '../../src/lib/warMetrics';
import { scoreContributions, scoreDeviation } from '../../src/lib/chart-score-contributions';
import { member } from './fixtures';

test('all five contributions include hospitalizations and sum to the report score', () => {
  const metrics = member({ inside: 2, validOutside: 3, defensiveRevives: 4, offensiveRevives: 5, defensiveHosps: 6, validScore: 30 });
  assert.deepEqual(scoreContributions(metrics), { inside: 2, validOutside: 3, defensiveRevives: 4, offensiveRevives: 15, defensiveHosps: 6 });
  assert.equal(Object.values(scoreContributions(metrics)).reduce((sum, value) => sum + value, 0), 30);
  assert.equal(computeValidScore(metrics), 30);
  const deviation = scoreDeviation(metrics, 15);
  assert.equal(Object.values(deviation.segments).reduce((sum, value) => sum + value, 0), 15);
  assert.equal(deviation.deviationPoints, 15);
  assert.equal(deviation.deviationPct, 100);
});

test('changing WAR_CONFIG weights updates charts and public metrics together', () => {
  const original = { ...WAR_CONFIG.weights };
  try {
    Object.assign(WAR_CONFIG.weights, { inside: 2, validOutside: 3, defensiveRevive: 4, offensiveRevive: 5, defensiveHosp: 6 });
    const metrics = member({ inside: 2, validOutside: 3, defensiveRevives: 4, offensiveRevives: 5, defensiveHosps: 6 });
    assert.deepEqual(scoreContributions(metrics), { inside: 4, validOutside: 9, defensiveRevives: 16, offensiveRevives: 25, defensiveHosps: 36 });
    assert.equal(computeValidScore(metrics), 90);
    assert.equal(Object.values(scoreContributions(metrics)).reduce((sum, value) => sum + value, 0), 90);
  } finally { Object.assign(WAR_CONFIG.weights, original); }
});

test('zero-score members get the negative mean reference and all-zero reports get zero deviation', () => {
  const zero = scoreDeviation(member(), 10);
  assert.equal(zero.segments.meanReference, -10);
  assert.equal(zero.deviationPoints, -10);
  assert.equal(zero.deviationPct, -100);
  assert.equal(Object.values(zero.segments).reduce((sum, value) => sum + value, 0), -10);
  const emptyMean = scoreDeviation(member(), 0);
  assert.equal(emptyMean.deviationPct, 0);
  assert.equal(emptyMean.deviationPoints, 0);
});

test('chart percentages match the public mean including zero-score faction members', () => {
  const metrics = buildWarMetrics([], [{
    id: 1, timestamp: 1234, target_id: 2, target_name: 'Target', target_faction_name: 'Other',
    reviver_id: 1, reviver_name: 'Reviver', reviver_faction_id: 42, target_faction_id: 99,
    result: 'success', success_chance: 100,
  }], 42, new Map([[1, 'Knight'], [2, 'Recruit']]));
  assert.equal(metrics.meta.factionMeanValidScore, 1.5);
  assert.deepEqual(metrics.attacks.members.map(m => m.validScore), [3, 0]);
  assert.deepEqual(metrics.attacks.members.map(m => m.deviationPct), [100, -100]);
  for (const metricsMember of metrics.attacks.members) {
    assert.equal(scoreDeviation(metricsMember, metrics.meta.factionMeanValidScore).deviationPct, metricsMember.deviationPct);
  }
});

test('older stored scores remain reconcilable with an explicit adjustment', () => {
  const saved = member({ inside: 5, validScore: 10 });
  const deviation = scoreDeviation(saved, 4);
  assert.equal(deviation.reportedScoreAdjustment, 5);
  assert.equal(Object.values(deviation.segments).reduce((sum, value) => sum + value, 0), 6);
  assert.equal(deviation.deviationPct, 150);
});
