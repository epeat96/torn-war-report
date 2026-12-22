import test from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizeArmoryItemKey,
  parseArmoryNewsBatch,
  parseArmoryNewsEntry,
  stripTornNewsHtml,
  upgradeParsedArmoryEvent,
  type RawTornNewsEntry,
} from '../../src/lib/armory-news-parser';

test('normalizeArmoryItemKey trims, collapses internal whitespace, and lowercases', () => {
  assert.equal(normalizeArmoryItemKey('  Xanax  '), 'xanax');
  assert.equal(normalizeArmoryItemKey('Small   First\tAid\nKit'), 'small first aid kit');
  assert.equal(normalizeArmoryItemKey('Armalite M-15A4'), 'armalite m-15a4');
  assert.equal(normalizeArmoryItemKey('  Blood Bag : A+  '), 'blood bag : a+');
});

test('stripTornNewsHtml strips tags, decodes common HTML entities without double-decoding, and collapses whitespace', () => {
  const html =
    '  <a href = "http://www.torn.com/profiles.php?XID=101">O&apos;Brien &amp; Sons</a>&nbsp;&nbsp;used&nbsp;one of the faction&#039;s &quot;Special&quot; &lt;Test&gt; items&#39;.&nbsp; ';
  assert.equal(
    stripTornNewsHtml(html),
    `O'Brien & Sons used one of the faction's "Special" <Test> items'.`,
  );

  // Numeric entity &#39; and non-double-decoding of &amp;lt;
  assert.equal(
    stripTornNewsHtml('<span>Alpha&#39;s</span> &amp;lt;tag&amp;gt;'),
    "Alpha's &lt;tag&gt;",
  );

  // Line break tags become spaces rather than fusing adjacent words
  assert.equal(stripTornNewsHtml('Line one<br/>Line   two'), 'Line one Line two');
});

test('parseArmoryNewsEntry parses used action (singular, plural, comma quantities, and HTML attribute variants)', () => {
  const singular = parseArmoryNewsEntry({
    id: 'n1',
    timestamp: 1700000001,
    text: `<a href = 'http://www.torn.com/profiles.php?XID=2114440'>Alice</a> used one of the faction&apos;s Xanax items.`,
  });

  assert.deepEqual(singular, {
    id: 'n1',
    timestamp: 1700000001,
    action: 'used',
    actorId: 2114440,
    actorName: 'Alice',
    targetId: null,
    targetName: null,
    attributedMemberId: 2114440,
    attributedMemberName: 'Alice',
    itemName: 'Xanax',
    itemKey: 'xanax',
    quantity: 1,
    rawText: "Alice used one of the faction's Xanax items.",
  });

  const pluralComma = parseArmoryNewsEntry({
    id: 'n2',
    timestamp: 1700000002,
    text: `<a class="user" href = "https://www.torn.com/profiles.php?XID = 2114440">Alice</a> used 1,000x of the faction&#039;s Small   First Aid Kit item.`,
  });

  assert.equal(pluralComma.action, 'used');
  assert.equal(pluralComma.actorId, 2114440);
  assert.equal(pluralComma.actorName, 'Alice');
  assert.equal(pluralComma.quantity, 1000);
  assert.equal(pluralComma.itemName, 'Small First Aid Kit');
  assert.equal(pluralComma.itemKey, 'small first aid kit');
  assert.equal(pluralComma.attributedMemberId, 2114440);
  assert.equal(pluralComma.attributedMemberName, 'Alice');
});

test('parseArmoryNewsEntry parses retrieved action (Nx, comma-formatted, plain numeric, and singular a/an)', () => {
  const commaQty = parseArmoryNewsEntry({
    id: 'r1',
    timestamp: 1700000010,
    text: `<a href="https://www.torn.com/profiles.php?XID=101">Vesper</a> retrieved 1,250x Xanax from the faction armory.`,
  });
  assert.equal(commaQty.action, 'retrieved');
  assert.equal(commaQty.quantity, 1250);
  assert.equal(commaQty.itemName, 'Xanax');
  assert.equal(commaQty.itemKey, 'xanax');
  assert.equal(commaQty.actorId, 101);
  assert.equal(commaQty.attributedMemberId, 101);
  assert.equal(commaQty.attributedMemberName, 'Vesper');

  const plainNumeric = parseArmoryNewsEntry({
    id: 'r2',
    timestamp: 1700000011,
    text: `<a href="http://www.torn.com/profiles.php?XID=101">Vesper</a> retrieved 12 First Aid Kit from the faction armory`,
  });
  assert.equal(plainNumeric.action, 'retrieved');
  assert.equal(plainNumeric.quantity, 12);
  assert.equal(plainNumeric.itemName, 'First Aid Kit');
  assert.equal(plainNumeric.itemKey, 'first aid kit');

  const singularAn = parseArmoryNewsEntry({
    id: 'r3',
    timestamp: 1700000012,
    text: `<a href='https://www.torn.com/profiles.php?XID=101'>Vesper</a> retrieved an Armalite M-15A4 from the faction armory.`,
  });
  assert.equal(singularAn.action, 'retrieved');
  assert.equal(singularAn.quantity, 1);
  assert.equal(singularAn.itemName, 'Armalite M-15A4');
  assert.equal(singularAn.itemKey, 'armalite m-15a4');

  const singularShort = parseArmoryNewsEntry({
    id: 'r4',
    timestamp: 1700000013,
    text: `<a href="https://www.torn.com/profiles.php?XID=101">Vesper</a> retrieved a Xanax`,
  });
  assert.equal(singularShort.action, 'retrieved');
  assert.equal(singularShort.quantity, 1);
  assert.equal(singularShort.itemName, 'Xanax');
  assert.equal(singularShort.itemKey, 'xanax');
});

test('parseArmoryNewsEntry parses given action and attributes to the recipient instead of the giver', () => {
  const withArmoryAfter = parseArmoryNewsEntry({
    id: 'g1',
    timestamp: 1700000020,
    text: `<a href="https://www.torn.com/profiles.php?XID=101">Quartermaster</a> gave 4x Xanax to <a href='http://www.torn.com/profiles.php?XID=202'>O&apos;Connor &amp; Co</a> from the faction armory.`,
  });

  assert.deepEqual(withArmoryAfter, {
    id: 'g1',
    timestamp: 1700000020,
    action: 'given',
    actorId: 101,
    actorName: 'Quartermaster',
    targetId: 202,
    targetName: "O'Connor & Co",
    attributedMemberId: 202,
    attributedMemberName: "O'Connor & Co",
    itemName: 'Xanax',
    itemKey: 'xanax',
    quantity: 4,
    rawText: "Quartermaster gave 4x Xanax to O'Connor & Co from the faction armory.",
  });

  const withArmoryBefore = parseArmoryNewsEntry({
    id: 'g2',
    timestamp: 1700000021,
    text: `<a href="https://www.torn.com/profiles.php?XID=101">Quartermaster</a> gave 1,000x Xanax from the faction armory to <a href="https://www.torn.com/profiles.php?XID=202">Recipient</a>.`,
  });
  assert.equal(withArmoryBefore.action, 'given');
  assert.equal(withArmoryBefore.quantity, 1000);
  assert.equal(withArmoryBefore.itemName, 'Xanax');
  assert.equal(withArmoryBefore.actorId, 101);
  assert.equal(withArmoryBefore.targetId, 202);
  assert.equal(withArmoryBefore.attributedMemberId, 202);
  assert.equal(withArmoryBefore.attributedMemberName, 'Recipient');

  const withoutArmoryClause = parseArmoryNewsEntry({
    id: 'g3',
    timestamp: 1700000022,
    text: `<a href="https://www.torn.com/profiles.php?XID=101">Quartermaster</a> gave an Empty Blood Bag to <a href="https://www.torn.com/profiles.php?XID=202">Recipient</a>.`,
  });
  assert.equal(withoutArmoryClause.action, 'given');
  assert.equal(withoutArmoryClause.quantity, 1);
  assert.equal(withoutArmoryClause.itemName, 'Empty Blood Bag');
  assert.equal(withoutArmoryClause.itemKey, 'empty blood bag');
  assert.equal(withoutArmoryClause.attributedMemberId, 202);
  assert.equal(withoutArmoryClause.attributedMemberName, 'Recipient');
});

test('parseArmoryNewsEntry parses deposited and added actions', () => {
  const deposited = parseArmoryNewsEntry({
    id: 'd1',
    timestamp: 1700000030,
    text: `<a href="https://www.torn.com/profiles.php?XID=303">Donor</a> deposited 1,500x Xanax into the faction armory.`,
  });
  assert.equal(deposited.action, 'deposited');
  assert.equal(deposited.quantity, 1500);
  assert.equal(deposited.itemName, 'Xanax');
  assert.equal(deposited.itemKey, 'xanax');
  assert.equal(deposited.actorId, 303);
  assert.equal(deposited.attributedMemberId, 303);
  assert.equal(deposited.attributedMemberName, 'Donor');

  const added = parseArmoryNewsEntry({
    id: 'd2',
    timestamp: 1700000031,
    text: `<a href="http://www.torn.com/profiles.php?XID=303">Donor</a> added a Can of Goose Juice to the faction armory.`,
  });
  assert.equal(added.action, 'deposited');
  assert.equal(added.quantity, 1);
  assert.equal(added.itemName, 'Can of Goose Juice');
  assert.equal(added.itemKey, 'can of goose juice');
  assert.equal(added.attributedMemberId, 303);
});

test('parseArmoryNewsEntry parses loaned action (to target, self-loan from armory, and quantity variants)', () => {
  const loanedToTarget = parseArmoryNewsEntry({
    id: 'l1',
    timestamp: 1700000040,
    text: `<a href="https://www.torn.com/profiles.php?XID=101">Leader</a> loaned Armalite M-15A4 to <a href="https://www.torn.com/profiles.php?XID=404">Borrower</a> from the faction armory.`,
  });
  assert.equal(loanedToTarget.action, 'loaned');
  assert.equal(loanedToTarget.quantity, 1);
  assert.equal(loanedToTarget.itemName, 'Armalite M-15A4');
  assert.equal(loanedToTarget.itemKey, 'armalite m-15a4');
  assert.equal(loanedToTarget.actorId, 101);
  assert.equal(loanedToTarget.targetId, 404);
  assert.equal(loanedToTarget.targetName, 'Borrower');
  assert.equal(loanedToTarget.attributedMemberId, 404);
  assert.equal(loanedToTarget.attributedMemberName, 'Borrower');

  const selfLoanFromArmory = parseArmoryNewsEntry({
    id: 'l2',
    timestamp: 1700000041,
    text: `<a href="https://www.torn.com/profiles.php?XID=404">Borrower</a> loaned 2x Smoke Grenade from the faction armory.`,
  });
  assert.equal(selfLoanFromArmory.action, 'loaned');
  assert.equal(selfLoanFromArmory.quantity, 2);
  assert.equal(selfLoanFromArmory.itemName, 'Smoke Grenade');
  assert.equal(selfLoanFromArmory.actorId, 404);
  assert.equal(selfLoanFromArmory.targetId, null);
  assert.equal(selfLoanFromArmory.targetName, null);
  assert.equal(selfLoanFromArmory.attributedMemberId, 404);
  assert.equal(selfLoanFromArmory.attributedMemberName, 'Borrower');

  const selfLoanThemselves = parseArmoryNewsEntry({
    id: 'l3',
    timestamp: 1700000042,
    text: `<a href="https://www.torn.com/profiles.php?XID=404">Borrower</a> loaned 1x Macana to themselves from the faction armory.`,
  });
  assert.equal(selfLoanThemselves.action, 'loaned');
  assert.equal(selfLoanThemselves.quantity, 1);
  assert.equal(selfLoanThemselves.itemName, 'Macana');
  assert.equal(selfLoanThemselves.targetId, null);
  assert.equal(selfLoanThemselves.targetName, null);
  assert.equal(selfLoanThemselves.attributedMemberId, 404);
  assert.equal(selfLoanThemselves.attributedMemberName, 'Borrower');

  const loanedQtyToTarget = parseArmoryNewsEntry({
    id: 'l4',
    timestamp: 1700000043,
    text: `<a href="https://www.torn.com/profiles.php?XID=101">Leader</a> loaned 3x Riot Helmet to <a href="https://www.torn.com/profiles.php?XID=404">Borrower</a>`,
  });
  assert.equal(loanedQtyToTarget.action, 'loaned');
  assert.equal(loanedQtyToTarget.quantity, 3);
  assert.equal(loanedQtyToTarget.itemName, 'Riot Helmet');
  assert.equal(loanedQtyToTarget.attributedMemberId, 404);
});

test('parseArmoryNewsEntry parses returned action (singular and quantity variants)', () => {
  const singular = parseArmoryNewsEntry({
    id: 'ret1',
    timestamp: 1700000050,
    text: `<a href="https://www.torn.com/profiles.php?XID=404">Borrower</a> returned Armalite M-15A4 to the faction armory.`,
  });
  assert.equal(singular.action, 'returned');
  assert.equal(singular.quantity, 1);
  assert.equal(singular.itemName, 'Armalite M-15A4');
  assert.equal(singular.itemKey, 'armalite m-15a4');
  assert.equal(singular.actorId, 404);
  assert.equal(singular.attributedMemberId, 404);
  assert.equal(singular.attributedMemberName, 'Borrower');

  const plural = parseArmoryNewsEntry({
    id: 'ret2',
    timestamp: 1700000051,
    text: `<a href="https://www.torn.com/profiles.php?XID=404">Borrower</a> returned 2x Smoke Grenade`,
  });
  assert.equal(plural.action, 'returned');
  assert.equal(plural.quantity, 2);
  assert.equal(plural.itemName, 'Smoke Grenade');
  assert.equal(plural.attributedMemberId, 404);
});

test('parseArmoryNewsEntry falls back to bracketed IDs when HTML links are absent, including names with extra brackets', () => {
  const prefixedBracketName = parseArmoryNewsEntry({
    id: 'b1',
    timestamp: 1700000060,
    text: `[TAG] Alice [12345] used one of the faction's Xanax items.`,
  });
  assert.equal(prefixedBracketName.action, 'used');
  assert.equal(prefixedBracketName.actorId, 12345);
  assert.equal(prefixedBracketName.actorName, '[TAG] Alice');
  assert.equal(prefixedBracketName.attributedMemberId, 12345);
  assert.equal(prefixedBracketName.attributedMemberName, '[TAG] Alice');
  assert.equal(prefixedBracketName.itemName, 'Xanax');
  assert.equal(prefixedBracketName.quantity, 1);

  const numericBracketPrefix = parseArmoryNewsEntry({
    id: 'b2',
    timestamp: 1700000061,
    text: `[99] Alice [The Boss] [12345] gave 1,000x Xanax to [PRO] Bob [67890] from the faction armory.`,
  });
  assert.equal(numericBracketPrefix.action, 'given');
  assert.equal(numericBracketPrefix.actorId, 12345);
  assert.equal(numericBracketPrefix.actorName, '[99] Alice [The Boss]');
  assert.equal(numericBracketPrefix.targetId, 67890);
  assert.equal(numericBracketPrefix.targetName, '[PRO] Bob');
  assert.equal(numericBracketPrefix.attributedMemberId, 67890);
  assert.equal(numericBracketPrefix.attributedMemberName, '[PRO] Bob');
  assert.equal(numericBracketPrefix.quantity, 1000);
  assert.equal(numericBracketPrefix.itemName, 'Xanax');

  const doubleNumericBracketInOther = parseArmoryNewsEntry({
    id: 'b3',
    timestamp: 1700000062,
    text: `Alice [123] [45678] filled one of the faction's Empty Blood Bag items.`,
  });
  assert.equal(doubleNumericBracketInOther.action, 'other');
  assert.equal(doubleNumericBracketInOther.actorId, 45678);
  assert.equal(doubleNumericBracketInOther.actorName, 'Alice [123]');
  assert.equal(doubleNumericBracketInOther.attributedMemberId, 45678);
  assert.equal(doubleNumericBracketInOther.attributedMemberName, 'Alice [123]');
  assert.equal(doubleNumericBracketInOther.quantity, 0);
  assert.equal(doubleNumericBracketInOther.itemName, null);
  assert.equal(doubleNumericBracketInOther.itemKey, null);

  const plainWithoutIds = parseArmoryNewsEntry({
    id: 'b4',
    timestamp: 1700000063,
    text: `Alice retrieved 4x Xanax from the faction armory.`,
  });
  assert.equal(plainWithoutIds.action, 'retrieved');
  assert.equal(plainWithoutIds.actorId, null);
  assert.equal(plainWithoutIds.actorName, 'Alice');
  assert.equal(plainWithoutIds.attributedMemberId, null);
  assert.equal(plainWithoutIds.attributedMemberName, 'Alice');
  assert.equal(plainWithoutIds.quantity, 4);
  assert.equal(plainWithoutIds.itemName, 'Xanax');

  const nameContainingVerb = parseArmoryNewsEntry({
    id: 'b5',
    timestamp: 1700000064,
    text: `Mr Used [99887] retrieved 2x Xanax from the faction armory.`,
  });
  assert.equal(nameContainingVerb.action, 'retrieved');
  assert.equal(nameContainingVerb.actorId, 99887);
  assert.equal(nameContainingVerb.actorName, 'Mr Used');
  assert.equal(nameContainingVerb.quantity, 2);
  assert.equal(nameContainingVerb.itemName, 'Xanax');
});

test('parseArmoryNewsEntry handles empty text and keeps loaned attribution consistent when only actor ID exists', () => {
  const empty = parseArmoryNewsEntry({ id: 'e1', timestamp: 1700000065, text: '   ' });
  assert.deepEqual(empty, {
    id: 'e1',
    timestamp: 1700000065,
    action: 'other',
    actorId: null,
    actorName: '',
    targetId: null,
    targetName: null,
    attributedMemberId: null,
    attributedMemberName: '',
    itemName: null,
    itemKey: null,
    quantity: 0,
    rawText: '',
  });

  const partialLoan = parseArmoryNewsEntry({
    id: 'e2',
    timestamp: 1700000066,
    text: `<a href="https://www.torn.com/profiles.php?XID=101">Leader</a> loaned Armalite M-15A4 to UnlinkedMember from the faction armory.`,
  });
  assert.equal(partialLoan.action, 'loaned');
  assert.equal(partialLoan.actorId, 101);
  assert.equal(partialLoan.targetId, null);
  assert.equal(partialLoan.targetName, 'UnlinkedMember');
  assert.equal(partialLoan.attributedMemberId, 101);
  assert.equal(partialLoan.attributedMemberName, 'Leader');
});

test('parseArmoryNewsEntry classifies unrecognized entries as other with zero quantity, null item, and clean rawText', () => {
  const filled = parseArmoryNewsEntry({
    id: 'o1',
    timestamp: 1700000070,
    text: `<a href="https://www.torn.com/profiles.php?XID=505">Medic</a> filled one of the faction&apos;s Empty Blood Bag items.`,
  });

  assert.deepEqual(filled, {
    id: 'o1',
    timestamp: 1700000070,
    action: 'other',
    actorId: 505,
    actorName: 'Medic',
    targetId: null,
    targetName: null,
    attributedMemberId: 505,
    attributedMemberName: 'Medic',
    itemName: null,
    itemKey: null,
    quantity: 0,
    rawText: "Medic filled one of the faction's Empty Blood Bag items.",
  });

  // Ignores non-profile faction link ID= when extracting XID
  const factionLinkOnly = parseArmoryNewsEntry({
    id: 'o2',
    timestamp: 1700000071,
    text: `<a href="https://www.torn.com/factions.php?step=profile&amp;ID=9999">Faction</a> armory inventory audited.`,
  });
  assert.equal(factionLinkOnly.action, 'other');
  assert.equal(factionLinkOnly.actorId, null);
  assert.equal(factionLinkOnly.itemName, null);
  assert.equal(factionLinkOnly.itemKey, null);
  assert.equal(factionLinkOnly.quantity, 0);
  assert.equal(factionLinkOnly.rawText, 'Faction armory inventory audited.');
});

test('parseArmoryNewsBatch parses a batch in order without mutating input', () => {
  const entries: readonly RawTornNewsEntry[] = Object.freeze([
    {
      id: 'batch-1',
      timestamp: 1700000100,
      text: `<a href="https://www.torn.com/profiles.php?XID=1">Alpha</a> used one of the faction's Xanax items.`,
    },
    {
      id: 'batch-2',
      timestamp: 1700000101,
      text: `<a href="https://www.torn.com/profiles.php?XID=1">Alpha</a> gave 2x Xanax to <a href="https://www.torn.com/profiles.php?XID=2">Beta</a> from the faction armory.`,
    },
    {
      id: 'batch-3',
      timestamp: 1700000102,
      text: `<a href="https://www.torn.com/profiles.php?XID=2">Beta</a> filled one of the faction's Empty Blood Bag items.`,
    },
  ]);

  const parsed = parseArmoryNewsBatch(entries);
  assert.equal(parsed.length, 3);
  assert.deepEqual(
    parsed.map((event) => ({
      id: event.id,
      action: event.action,
      attributedMemberId: event.attributedMemberId,
      quantity: event.quantity,
      itemKey: event.itemKey,
    })),
    [
      { id: 'batch-1', action: 'used', attributedMemberId: 1, quantity: 1, itemKey: 'xanax' },
      { id: 'batch-2', action: 'given', attributedMemberId: 2, quantity: 2, itemKey: 'xanax' },
      { id: 'batch-3', action: 'other', attributedMemberId: 2, quantity: 0, itemKey: null },
    ],
  );
});

test('parses filled blood bags, opened supply boxes, and OC 2.0 scenario cuts cleanly', () => {
  const filled = parseArmoryNewsEntry({
    id: 'fill-1',
    timestamp: 1_766_385_480,
    text: `<a href="https://www.torn.com/profiles.php?XID=501">Gazmonkey</a> filled one of the faction's Empty Blood Bags to create a Blood Bag : A+`,
  });
  assert.equal(filled.action, 'used');
  assert.equal(filled.actorId, 501);
  assert.equal(filled.attributedMemberId, 501);
  assert.equal(filled.itemName, 'Empty Blood Bag');
  assert.equal(filled.itemKey, 'empty blood bag');
  assert.equal(filled.quantity, 1);
  assert.deepEqual(filled.secondaryMovements, [
    {
      action: 'deposited',
      itemName: 'Blood Bag : A+',
      itemKey: 'blood bag : a+',
      quantity: 1,
    },
  ]);

  const opened = parseArmoryNewsEntry({
    id: 'box-1',
    timestamp: 1_764_842_640,
    text: `<a href="https://www.torn.com/profiles.php?XID=502">Kazzak</a> opened a Box of Medical Supplies and gained 50x Small First Aid Kit which has been placed in the armory`,
  });
  assert.equal(opened.action, 'used');
  assert.equal(opened.actorId, 502);
  assert.equal(opened.itemName, 'Box of Medical Supplies');
  assert.equal(opened.itemKey, 'box of medical supplies');
  assert.equal(opened.quantity, 1);
  assert.deepEqual(opened.secondaryMovements, [
    {
      action: 'deposited',
      itemName: 'Small First Aid Kit',
      itemKey: 'small first aid kit',
      quantity: 50,
    },
  ]);

  const ocNothing = parseArmoryNewsEntry({
    id: 'oc-1',
    timestamp: 1_747_038_840,
    text: `<a href="https://www.torn.com/profiles.php?XID=503">That_bitch</a> gave <a href="https://www.torn.com/profiles.php?XID=504">Troybird420</a> nothing as their 18.75% cut for their role as Car Thief in the faction's Best of the Lot scenario <a href="https://www.torn.com/factions.php">[view]</a>`,
  });
  assert.equal(ocNothing.action, 'given');
  assert.equal(ocNothing.actorId, 503);
  assert.equal(ocNothing.targetId, 504);
  assert.equal(ocNothing.attributedMemberId, 504);
  assert.equal(ocNothing.itemName, null);
  assert.equal(ocNothing.itemKey, null);
  assert.equal(ocNothing.quantity, 0);

  const ocItemCut = parseArmoryNewsEntry({
    id: 'oc-2',
    timestamp: 1_747_038_845,
    text: `<a href="https://www.torn.com/profiles.php?XID=503">That_bitch</a> gave <a href="https://www.torn.com/profiles.php?XID=504">Troybird420</a> 2x Xanax as their 20% cut for their role as Muscle in the faction's Best of the Lot scenario [view]`,
  });
  assert.equal(ocItemCut.action, 'given');
  assert.equal(ocItemCut.attributedMemberId, 504);
  assert.equal(ocItemCut.itemName, 'Xanax');
  assert.equal(ocItemCut.quantity, 2);

  // Re-parses previously saved `action: 'other'` events from stored plain rawText while preserving XIDs
  const legacySavedOther = {
    id: 'legacy-fill',
    timestamp: 1_766_385_480,
    action: 'other' as const,
    actorId: 501,
    actorName: 'Gazmonkey',
    targetId: null,
    targetName: null,
    attributedMemberId: 501,
    attributedMemberName: 'Gazmonkey',
    itemName: null,
    itemKey: null,
    quantity: 0,
    rawText: "Gazmonkey filled one of the faction's Empty Blood Bags to create a Blood Bag : A+",
  };
  const upgraded = upgradeParsedArmoryEvent(legacySavedOther);
  assert.equal(upgraded.action, 'used');
  assert.equal(upgraded.actorId, 501);
  assert.equal(upgraded.attributedMemberId, 501);
  assert.equal(upgraded.itemName, 'Empty Blood Bag');
  assert.deepEqual(upgraded.secondaryMovements, [
    {
      action: 'deposited',
      itemName: 'Blood Bag : A+',
      itemKey: 'blood bag : a+',
      quantity: 1,
    },
  ]);
});

test('attributes self-given items ("to themselves") to the actor and repairs legacy stored events', () => {
  const selfGiven = parseArmoryNewsEntry({
    id: 'sg-1',
    timestamp: 1_766_300_000,
    text: `<a href="https://www.torn.com/profiles.php?XID=4018367">That_bitch</a> gave 1x Melee Cache to themselves from the faction armory`,
  });
  assert.equal(selfGiven.action, 'given');
  assert.equal(selfGiven.actorId, 4018367);
  assert.equal(selfGiven.actorName, 'That_bitch');
  assert.equal(selfGiven.targetId, null);
  assert.equal(selfGiven.targetName, null);
  assert.equal(selfGiven.attributedMemberId, 4018367);
  assert.equal(selfGiven.attributedMemberName, 'That_bitch');
  assert.equal(selfGiven.itemName, 'Melee Cache');
  assert.equal(selfGiven.quantity, 1);

  const legacySelfGiven = {
    id: 'sg-legacy',
    timestamp: 1_766_300_001,
    action: 'given' as const,
    actorId: 4256719,
    actorName: 'Jvnee',
    targetId: null,
    targetName: 'themselves',
    attributedMemberId: null,
    attributedMemberName: 'themselves',
    itemName: 'Beretta M9',
    itemKey: 'beretta m9',
    quantity: 1,
    rawText: 'Jvnee gave 1x Beretta M9 to themselves from the faction armory',
  };
  const repaired = upgradeParsedArmoryEvent(legacySelfGiven);
  assert.equal(repaired.targetId, null);
  assert.equal(repaired.targetName, null);
  assert.equal(repaired.attributedMemberId, 4256719);
  assert.equal(repaired.attributedMemberName, 'Jvnee');
});

test('parses Organized Crime (cat=crime) armory item deposits including Xanax and multi-item drops while ignoring cash vault deposits', () => {
  const stageFright = parseArmoryNewsEntry({
    id: 'oc-xan-1',
    timestamp: 1_797_502_507,
    text: `<a href="http://www.torn.com/profiles.php?XID=4397591">hexyyyy</a>, <a href="http://www.torn.com/profiles.php?XID=3403956">Gemo143</a>, and <a href="http://www.torn.com/profiles.php?XID=4256719">Jvnee</a> successfully completed Stage Fright receiving 12x Xanax which has been deposited into the faction armory (+118.00) <a href="#">[view]</a>`,
  });
  assert.equal(stageFright.action, 'deposited');
  assert.equal(stageFright.itemName, 'Xanax');
  assert.equal(stageFright.itemKey, 'xanax');
  assert.equal(stageFright.quantity, 12);
  assert.equal(stageFright.attributedMemberId, null);
  assert.equal(stageFright.attributedMemberName, 'Organized Crime');

  const multiItem = parseArmoryNewsEntry({
    id: 'oc-med-1',
    timestamp: 1_795_508_949,
    text: `SwishSigma, Lord_Hurgler, and RayXBruh successfully completed First Aid and Abet receiving 9x Morphine, 2x Small First Aid Kit, and 1x Box of Medical Supplies which has been deposited into the faction armory (+26.00) [view]`,
  });
  assert.equal(multiItem.action, 'deposited');
  assert.equal(multiItem.itemName, 'Morphine');
  assert.equal(multiItem.quantity, 9);
  assert.deepEqual(multiItem.secondaryMovements, [
    { action: 'deposited', itemName: 'Small First Aid Kit', itemKey: 'small first aid kit', quantity: 2 },
    { action: 'deposited', itemName: 'Box of Medical Supplies', itemKey: 'box of medical supplies', quantity: 1 },
  ]);

  const cashOnly = parseArmoryNewsEntry({
    id: 'oc-cash-1',
    timestamp: 1_797_589_145,
    text: `RayXBruh, OutbackIFFI, and Jvnee successfully completed Mob Mentality receiving $1,077,000 which has been deposited into the faction vault (+46.00) [view]`,
  });
  assert.equal(cashOnly.action, 'other');
  assert.equal(cashOnly.itemKey, null);
});

test('parses Ranked War (cat=rankedWar) cache reward deposits and ignores bonus respect tokens', () => {
  const rwMulti = parseArmoryNewsEntry({
    id: 'rw-cache-1',
    timestamp: 1_790_000_000,
    text: `Rosharan Vanguard ranked up from Silver I to Silver II and received 2,163 bonus respect, 1x Heavy Arms Cache, 1x Melee Cache, 1x Small Arms Cache `,
  });
  assert.equal(rwMulti.action, 'deposited');
  assert.equal(rwMulti.itemName, 'Heavy Arms Cache');
  assert.equal(rwMulti.itemKey, 'heavy arms cache');
  assert.equal(rwMulti.quantity, 1);
  assert.equal(rwMulti.attributedMemberName, 'Ranked War Reward');
  assert.deepEqual(rwMulti.secondaryMovements, [
    { action: 'deposited', itemName: 'Melee Cache', itemKey: 'melee cache', quantity: 1 },
    { action: 'deposited', itemName: 'Small Arms Cache', itemKey: 'small arms cache', quantity: 1 },
  ]);

  const rwRespectOnly = parseArmoryNewsEntry({
    id: 'rw-respect-only',
    timestamp: 1_790_000_001,
    text: `The Dark Covenant remained at Silver and received 657 bonus respect`,
  });
  assert.equal(rwRespectOnly.action, 'other');
});
