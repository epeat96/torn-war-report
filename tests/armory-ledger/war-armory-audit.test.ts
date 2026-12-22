import test from 'node:test';
import assert from 'node:assert/strict';
import type { MemberAttackMetrics } from '../../src/components/war/types';
import {
  parseArmoryNewsEntry,
  type ArmoryLedgerEvent,
} from '../../src/lib/armory-news-parser';
import {
  attachArmoryXanaxToMembers,
  buildWarArmoryXanaxAudit,
  resolveWarArmoryAuditRange,
} from '../../src/lib/war-armory-audit';

const HOUR = 3600;
const WAR_START = 1_735_000_000;
const WAR_END = WAR_START + 48 * HOUR;

function makeMember(
  overrides: Partial<MemberAttackMetrics> & { attackerId: number; member: string },
): MemberAttackMetrics {
  return {
    rank: 'Member',
    total: 0,
    totalValid: 0,
    totalInvalid: 0,
    inside: 0,
    warWins: 0,
    verifiedAssists: 0,
    validOutside: 0,
    invalidOutside: 0,
    defensiveHosps: 0,
    defensiveRevives: 0,
    offensiveRevives: 0,
    validScore: 0,
    deviationPct: 0,
    losses: 0,
    ...overrides,
  };
}

function makeEvent(
  overrides: Partial<ArmoryLedgerEvent> & {
    id: string;
    timestamp: number;
    action: ArmoryLedgerEvent['action'];
    attributedMemberId: number | null;
    attributedMemberName: string;
  },
): ArmoryLedgerEvent {
  return {
    actorId: overrides.attributedMemberId,
    actorName: overrides.attributedMemberName,
    targetId: null,
    targetName: null,
    itemName: 'Xanax',
    itemKey: 'xanax',
    quantity: 1,
    rawText: '',
    ...overrides,
  };
}

test('resolveWarArmoryAuditRange handles default 72h, custom 24h/0h, clamping, ongoing war, and payout cutoff', () => {
  const defaultRange = resolveWarArmoryAuditRange({
    warStart: WAR_START,
    warEnd: WAR_END,
    lookbackHours: 72,
  });
  assert.deepEqual(defaultRange, {
    fromTs: WAR_START - 72 * HOUR,
    toTs: WAR_END,
    cappedByPayoutCutoff: false,
    lookbackHours: 72,
  });

  const range24 = resolveWarArmoryAuditRange({
    warStart: WAR_START,
    warEnd: WAR_END,
    lookbackHours: 24,
  });
  assert.equal(range24.fromTs, WAR_START - 24 * HOUR);
  assert.equal(range24.lookbackHours, 24);

  const range0 = resolveWarArmoryAuditRange({
    warStart: WAR_START,
    warEnd: WAR_END,
    lookbackHours: 0,
  });
  assert.equal(range0.fromTs, WAR_START);
  assert.equal(range0.lookbackHours, 0);

  // Clamping out-of-range and non-finite lookback hours
  assert.equal(
    resolveWarArmoryAuditRange({ warStart: WAR_START, warEnd: WAR_END, lookbackHours: -12 })
      .lookbackHours,
    0,
  );
  assert.equal(
    resolveWarArmoryAuditRange({ warStart: WAR_START, warEnd: WAR_END, lookbackHours: 500 })
      .lookbackHours,
    168,
  );
  assert.equal(
    resolveWarArmoryAuditRange({ warStart: WAR_START, warEnd: WAR_END, lookbackHours: Number.NaN })
      .lookbackHours,
    72,
  );
  assert.equal(
    resolveWarArmoryAuditRange({ warStart: 1000, warEnd: WAR_END, lookbackHours: 72 }).fromTs,
    0,
  );

  // Ongoing war uses nowTs
  const ongoingNow = WAR_START + 12 * HOUR;
  const ongoingRange = resolveWarArmoryAuditRange({
    warStart: WAR_START,
    warEnd: null,
    lookbackHours: 72,
    nowTs: ongoingNow,
  });
  assert.equal(ongoingRange.toTs, ongoingNow);
  assert.equal(ongoingRange.cappedByPayoutCutoff, false);

  // Payout cutoff caps toTs only when finite, positive, and strictly less than baseEnd
  const cutoff = WAR_START + 20 * HOUR;
  const capped = resolveWarArmoryAuditRange({
    warStart: WAR_START,
    warEnd: WAR_END,
    lookbackHours: 72,
    payoutCutoffTs: cutoff,
  });
  assert.equal(capped.toTs, cutoff);
  assert.equal(capped.cappedByPayoutCutoff, true);

  const uncappedEqual = resolveWarArmoryAuditRange({
    warStart: WAR_START,
    warEnd: WAR_END,
    lookbackHours: 72,
    payoutCutoffTs: WAR_END,
  });
  assert.equal(uncappedEqual.toTs, WAR_END);
  assert.equal(uncappedEqual.cappedByPayoutCutoff, false);

  const uncappedLater = resolveWarArmoryAuditRange({
    warStart: WAR_START,
    warEnd: WAR_END,
    lookbackHours: 72,
    payoutCutoffTs: WAR_END + 1000,
  });
  assert.equal(uncappedLater.toTs, WAR_END);
  assert.equal(uncappedLater.cappedByPayoutCutoff, false);

  const uncappedInvalid = resolveWarArmoryAuditRange({
    warStart: WAR_START,
    warEnd: WAR_END,
    lookbackHours: 72,
    payoutCutoffTs: 0,
  });
  assert.equal(uncappedInvalid.toTs, WAR_END);
  assert.equal(uncappedInvalid.cappedByPayoutCutoff, false);
});

test('counts Option 1 (used + retrieved + given with recipient attribution), keeps deposits separate, ignores non-Xanax, and filters by lookback window', () => {
  const members: MemberAttackMetrics[] = [
    makeMember({
      attackerId: 101,
      member: 'Alpha',
      rank: 'Leader',
      total: 45,
      warWins: 30,
      verifiedAssists: 5,
    }),
    makeMember({
      attackerId: 200,
      member: 'Officer',
      rank: 'Co-leader',
      total: 30,
      warWins: 25,
      verifiedAssists: 2,
    }),
    makeMember({
      attackerId: 305,
      member: 'Recipient',
      rank: 'Soldier',
      total: 25,
      warWins: 18,
      verifiedAssists: 4,
    }),
  ];

  const events: ArmoryLedgerEvent[] = [
    // Outside -72h lookback (excluded)
    parseArmoryNewsEntry({
      id: 'e-too-old',
      timestamp: WAR_START - 72 * HOUR - 1,
      text: `<a href="https://www.torn.com/profiles.php?XID=101">Alpha</a> used one of the faction's Xanax items`,
    }),
    // Exactly at -72h boundary (included for 72h, excluded for 24h / 0h)
    parseArmoryNewsEntry({
      id: 'e-72h-boundary',
      timestamp: WAR_START - 72 * HOUR,
      text: `<a href="https://www.torn.com/profiles.php?XID=101">Alpha</a> used one of the faction's Xanax items`,
    }),
    // At -24h boundary (included for 72h & 24h, excluded for 0h)
    parseArmoryNewsEntry({
      id: 'e-24h-retrieved',
      timestamp: WAR_START - 24 * HOUR,
      text: `<a href="https://www.torn.com/profiles.php?XID=101">Alpha</a> retrieved 2x Xanax from the faction armory`,
    }),
    // During war: used + deposit (deposit must NOT reduce armoryXanaxTotal)
    parseArmoryNewsEntry({
      id: 'e-war-used',
      timestamp: WAR_START + HOUR,
      text: `<a href="https://www.torn.com/profiles.php?XID=101">Alpha</a> used one of the faction's Xanax items`,
    }),
    parseArmoryNewsEntry({
      id: 'e-war-deposit',
      timestamp: WAR_START + 2 * HOUR,
      text: `<a href="https://www.torn.com/profiles.php?XID=101">Alpha</a> deposited 10x Xanax into the faction armory`,
    }),
    // Officer gave 3x Xanax to Recipient -> must attribute to 305 (Recipient), NOT 200 (Officer)
    parseArmoryNewsEntry({
      id: 'e-war-given',
      timestamp: WAR_START + 3 * HOUR,
      text: `<a href="https://www.torn.com/profiles.php?XID=200">Officer</a> gave 3x Xanax to <a href="https://www.torn.com/profiles.php?XID=305">Recipient</a> from the faction armory`,
    }),
    // Non-Xanax items must be ignored
    parseArmoryNewsEntry({
      id: 'e-medkit',
      timestamp: WAR_START + 4 * HOUR,
      text: `<a href="https://www.torn.com/profiles.php?XID=200">Officer</a> retrieved 15x First Aid Kit from the faction armory`,
    }),
    parseArmoryNewsEntry({
      id: 'e-bloodbag',
      timestamp: WAR_START + 5 * HOUR,
      text: `<a href="https://www.torn.com/profiles.php?XID=305">Recipient</a> used one of the faction's Empty Blood Bag items`,
    }),
    // After war end (excluded)
    parseArmoryNewsEntry({
      id: 'e-after-war',
      timestamp: WAR_END + 1,
      text: `<a href="https://www.torn.com/profiles.php?XID=200">Officer</a> used one of the faction's Xanax items`,
    }),
  ];

  // Default 72h lookback
  const audit72 = buildWarArmoryXanaxAudit(events, members, {
    warStart: WAR_START,
    warEnd: WAR_END,
    lookbackHours: 72,
  });

  const alpha72 = audit72.rows.find((r) => r.memberId === 101);
  assert.ok(alpha72);
  assert.equal(alpha72.xanaxUsed, 2);
  assert.equal(alpha72.xanaxRetrievedOrGiven, 2);
  assert.equal(alpha72.armoryXanaxTotal, 4);
  assert.equal(alpha72.xanaxDeposited, 10);
  assert.equal(alpha72.totalAttacks, 45);
  assert.equal(alpha72.warWinsAndVerifiedAssists, 35);
  assert.equal(alpha72.expectedAttacksFromArmory, 40);
  assert.equal(alpha72.attacksPerXanax, 11.3);
  assert.equal(alpha72.status, 'on-track');

  const recipient72 = audit72.rows.find((r) => r.memberId === 305);
  assert.ok(recipient72);
  assert.equal(recipient72.xanaxUsed, 0);
  assert.equal(recipient72.xanaxRetrievedOrGiven, 3);
  assert.equal(recipient72.armoryXanaxTotal, 3);
  assert.equal(recipient72.expectedAttacksFromArmory, 30);
  assert.equal(recipient72.attacksPerXanax, 8.3);
  assert.equal(recipient72.status, 'on-track');

  const officer72 = audit72.rows.find((r) => r.memberId === 200);
  assert.ok(officer72);
  assert.equal(officer72.armoryXanaxTotal, 0);
  assert.equal(officer72.attacksPerXanax, null);
  assert.equal(officer72.status, 'no-armory-xan');

  assert.deepEqual(audit72.summary, {
    totalArmoryXanax: 7,
    totalXanaxUsed: 2,
    totalXanaxPulled: 5,
    membersUsingArmoryXanax: 2,
    totalAttacksByArmoryUsers: 70,
    averageAttacksPerXanax: 10,
    belowExpectedCount: 0,
  });

  // 24h lookback drops the -72h event
  const audit24 = buildWarArmoryXanaxAudit(events, members, {
    warStart: WAR_START,
    warEnd: WAR_END,
    lookbackHours: 24,
  });
  const alpha24 = audit24.rows.find((r) => r.memberId === 101);
  assert.equal(alpha24?.xanaxUsed, 1);
  assert.equal(alpha24?.xanaxRetrievedOrGiven, 2);
  assert.equal(alpha24?.armoryXanaxTotal, 3);

  // 0h lookback drops both pre-war events
  const audit0 = buildWarArmoryXanaxAudit(events, members, {
    warStart: WAR_START,
    warEnd: WAR_END,
    lookbackHours: 0,
  });
  const alpha0 = audit0.rows.find((r) => r.memberId === 101);
  assert.equal(alpha0?.xanaxUsed, 1);
  assert.equal(alpha0?.xanaxRetrievedOrGiven, 0);
  assert.equal(alpha0?.armoryXanaxTotal, 1);
});

test('includes zero-attack Xanax takers as below-expected, caps by payoutCutoffTs, and never mutates inputs (Review Focus #5)', () => {
  const cutoffTs = WAR_START + 24 * HOUR;

  const members: readonly MemberAttackMetrics[] = Object.freeze([
    Object.freeze(
      makeMember({
        attackerId: 101,
        member: 'ZeroInReport',
        rank: 'Recruit',
        total: 0,
      }),
    ),
    Object.freeze(
      makeMember({
        attackerId: 102,
        member: 'OneXanZeroHits',
        rank: 'Member',
        total: 0,
      }),
    ),
    Object.freeze(
      makeMember({
        attackerId: 103,
        member: 'ThresholdEdgePass',
        rank: 'Member',
        total: 49,
      }),
    ),
    Object.freeze(
      makeMember({
        attackerId: 104,
        member: 'ThresholdEdgeFail',
        rank: 'Member',
        total: 48,
      }),
    ),
  ]);

  const events: readonly ArmoryLedgerEvent[] = Object.freeze([
    // Absent from members completely, pulled 4 Xanax before cutoff -> must appear as below-expected
    Object.freeze(
      makeEvent({
        id: 'ghost-1',
        timestamp: WAR_START - 10 * HOUR,
        action: 'retrieved',
        attributedMemberId: 999,
        attributedMemberName: 'GhostPuller',
        quantity: 4,
      }),
    ),
    // Absent from members, ONLY deposited Xanax -> should NOT be added as a 0-attack Xanax taker
    Object.freeze(
      makeEvent({
        id: 'donor-only',
        timestamp: WAR_START + HOUR,
        action: 'deposited',
        attributedMemberId: 888,
        attributedMemberName: 'GenerousDonor',
        quantity: 50,
      }),
    ),
    // Present in members with 0 attacks, took 2 Xanax before cutoff -> below-expected
    Object.freeze(
      makeEvent({
        id: 'zero-1',
        timestamp: WAR_START + 2 * HOUR,
        action: 'used',
        attributedMemberId: 101,
        attributedMemberName: 'ZeroInReport',
        quantity: 2,
      }),
    ),
    // Present in members with 0 attacks, took only 1 Xanax -> on-track (requires >= 2 for below-expected)
    Object.freeze(
      makeEvent({
        id: 'one-1',
        timestamp: WAR_START + 3 * HOUR,
        action: 'used',
        attributedMemberId: 102,
        attributedMemberName: 'OneXanZeroHits',
        quantity: 1,
      }),
    ),
    // 7 Xanax => expected 70, 70% = 49 exact boundary check
    Object.freeze(
      makeEvent({
        id: 'edge-pass',
        timestamp: WAR_START + 4 * HOUR,
        action: 'retrieved',
        attributedMemberId: 103,
        attributedMemberName: 'ThresholdEdgePass',
        quantity: 7,
      }),
    ),
    Object.freeze(
      makeEvent({
        id: 'edge-fail',
        timestamp: WAR_START + 4 * HOUR,
        action: 'retrieved',
        attributedMemberId: 104,
        attributedMemberName: 'ThresholdEdgeFail',
        quantity: 7,
      }),
    ),
    // Post-cutoff event for GhostPuller -> must be excluded when payoutCutoffTs is active
    Object.freeze(
      makeEvent({
        id: 'post-cutoff',
        timestamp: cutoffTs + 1,
        action: 'retrieved',
        attributedMemberId: 999,
        attributedMemberName: 'GhostPuller',
        quantity: 6,
      }),
    ),
  ]);

  const audit = buildWarArmoryXanaxAudit(events, members, {
    warStart: WAR_START,
    warEnd: WAR_END,
    lookbackHours: 72,
    payoutCutoffTs: cutoffTs,
  });

  assert.equal(audit.cappedByPayoutCutoff, true);
  assert.equal(audit.toTs, cutoffTs);
  assert.equal(events.length, 7);
  assert.equal(members.length, 4);

  // Donor-only non-member is not included
  assert.equal(audit.rows.find((r) => r.memberId === 888), undefined);

  const ghost = audit.rows.find((r) => r.memberId === 999);
  assert.deepEqual(ghost, {
    memberId: 999,
    member: 'GhostPuller',
    rank: '',
    xanaxUsed: 0,
    xanaxRetrievedOrGiven: 4,
    armoryXanaxTotal: 4,
    xanaxDeposited: 0,
    totalAttacks: 0,
    warWinsAndVerifiedAssists: 0,
    expectedAttacksFromArmory: 40,
    attacksPerXanax: 0,
    status: 'below-expected',
  });

  const zeroInReport = audit.rows.find((r) => r.memberId === 101);
  assert.equal(zeroInReport?.status, 'below-expected');
  assert.equal(zeroInReport?.attacksPerXanax, 0);

  const oneXan = audit.rows.find((r) => r.memberId === 102);
  assert.equal(oneXan?.status, 'on-track');
  assert.equal(oneXan?.attacksPerXanax, 0);

  const edgePass = audit.rows.find((r) => r.memberId === 103);
  assert.equal(edgePass?.status, 'on-track');

  const edgeFail = audit.rows.find((r) => r.memberId === 104);
  assert.equal(edgeFail?.status, 'below-expected');

  // Verify sorting: armoryXanaxTotal desc, then totalAttacks asc, then member asc
  assert.deepEqual(
    audit.rows.map((r) => r.memberId),
    [104, 103, 999, 101, 102],
  );

  assert.equal(audit.summary.belowExpectedCount, 3);
  assert.equal(audit.summary.totalArmoryXanax, 21);
  assert.equal(audit.summary.membersUsingArmoryXanax, 5);
  assert.equal(audit.summary.totalAttacksByArmoryUsers, 97);
  assert.equal(audit.summary.averageAttacksPerXanax, 4.6);
});

test('sorts ties by armoryXanaxTotal desc, totalAttacks asc, then member asc, and handles empty armory usage', () => {
  const members: MemberAttackMetrics[] = [
    makeMember({ attackerId: 1, member: 'Zed', total: 20 }),
    makeMember({ attackerId: 2, member: 'Amy', total: 20 }),
    makeMember({ attackerId: 3, member: 'Bob', total: 10 }),
  ];

  const auditEmpty = buildWarArmoryXanaxAudit([], members, {
    warStart: WAR_START,
    warEnd: WAR_END,
    lookbackHours: 72,
  });

  assert.deepEqual(
    auditEmpty.rows.map((r) => r.member),
    ['Bob', 'Amy', 'Zed'],
  );
  assert.deepEqual(auditEmpty.summary, {
    totalArmoryXanax: 0,
    totalXanaxUsed: 0,
    totalXanaxPulled: 0,
    membersUsingArmoryXanax: 0,
    totalAttacksByArmoryUsers: 0,
    averageAttacksPerXanax: null,
    belowExpectedCount: 0,
  });
});

test('attachArmoryXanaxToMembers enriches members when audit is provided and leaves them unchanged when null', () => {
  const originalMembers: readonly MemberAttackMetrics[] = Object.freeze([
    Object.freeze(makeMember({ attackerId: 101, member: 'Alpha', total: 30 })),
    Object.freeze(makeMember({ attackerId: 102, member: 'Bravo', total: 15 })),
  ]);

  const unchanged = attachArmoryXanaxToMembers(originalMembers, null);
  assert.deepEqual(unchanged, originalMembers);
  assert.equal('armoryXanaxTotal' in unchanged[0], false);

  const events: ArmoryLedgerEvent[] = [
    makeEvent({
      id: 'a1',
      timestamp: WAR_START + HOUR,
      action: 'used',
      attributedMemberId: 101,
      attributedMemberName: 'Alpha',
      quantity: 1,
    }),
    makeEvent({
      id: 'a2',
      timestamp: WAR_START + 2 * HOUR,
      action: 'retrieved',
      attributedMemberId: 101,
      attributedMemberName: 'Alpha',
      quantity: 2,
    }),
  ];

  const audit = buildWarArmoryXanaxAudit(events, originalMembers, {
    warStart: WAR_START,
    warEnd: WAR_END,
    lookbackHours: 72,
  });

  const enriched = attachArmoryXanaxToMembers(originalMembers, audit);
  assert.equal(enriched.length, 2);
  assert.equal(enriched[0].armoryXanaxUsed, 1);
  assert.equal(enriched[0].armoryXanaxPulled, 2);
  assert.equal(enriched[0].armoryXanaxTotal, 3);
  assert.equal(enriched[0].attacksPerXanax, 10);

  assert.equal(enriched[1].armoryXanaxUsed, 0);
  assert.equal(enriched[1].armoryXanaxPulled, 0);
  assert.equal(enriched[1].armoryXanaxTotal, 0);
  assert.equal(enriched[1].attacksPerXanax, null);

  // Original frozen objects were never mutated
  assert.equal('armoryXanaxTotal' in originalMembers[0], false);
});
