import test from 'node:test';
import assert from 'node:assert/strict';

import {
  buildVaultPaymentLink,
  formatBulkVaultLinksText,
  getUnpaidVaultLinks,
  TORN_FACTION_VAULT_BASE_URL,
  tryBuildVaultPaymentLink,
  validateVaultPaymentTarget,
  VaultLinkValidationError,
  type VaultPaymentEntry,
} from '../../src/lib/torn-vault-links.ts';

test('buildVaultPaymentLink generates valid Torn Add-to-Vault and Give-Money URLs', () => {
  const addUrl = buildVaultPaymentLink({ memberId: 2145678, amount: 12_500_000 });
  assert.equal(
    addUrl,
    `${TORN_FACTION_VAULT_BASE_URL}&addMoneyTo=2145678&money=12500000`,
  );

  const giveUrl = buildVaultPaymentLink(
    { memberId: 2145678, amount: 12_500_000 },
    { action: 'give-money' },
  );
  assert.equal(
    giveUrl,
    `${TORN_FACTION_VAULT_BASE_URL}&giveMoneyTo=2145678&money=12500000`,
  );
});

test('validateVaultPaymentTarget strictly rejects invalid member IDs and amounts with clear inline errors', () => {
  const ok = validateVaultPaymentTarget({ memberId: 12345, amount: 500_000 });
  assert.equal(ok.valid, true);
  assert.deepEqual(ok.errors, []);
  assert.deepEqual(ok.fieldErrors, {});

  for (const badId of [0, -10, 12.5, Number.NaN, Number.POSITIVE_INFINITY, Number.MAX_SAFE_INTEGER + 1, '123' as unknown]) {
    const res = validateVaultPaymentTarget({ memberId: badId, amount: 1000 });
    assert.equal(res.valid, false, `Expected memberId=${String(badId)} to fail validation`);
    assert.ok(typeof res.fieldErrors.memberId === 'string' && res.fieldErrors.memberId.length > 0);
    assert.equal(res.fieldErrors.amount, undefined);
  }

  for (const badAmt of [0, -1, -500_000, 100.5, Number.NaN, Number.POSITIVE_INFINITY, Number.MAX_SAFE_INTEGER + 1, '500' as unknown]) {
    const res = validateVaultPaymentTarget({ memberId: 12345, amount: badAmt });
    assert.equal(res.valid, false, `Expected amount=${String(badAmt)} to fail validation`);
    assert.ok(typeof res.fieldErrors.amount === 'string' && res.fieldErrors.amount.length > 0);
    assert.equal(res.fieldErrors.memberId, undefined);
  }

  // Both invalid simultaneously reports both field errors
  const bothBad = tryBuildVaultPaymentLink({ memberId: -1, amount: 0 });
  assert.equal(bothBad.ok, false);
  if (!bothBad.ok) {
    assert.equal(bothBad.errors.length, 2);
    assert.ok(bothBad.fieldErrors.memberId);
    assert.ok(bothBad.fieldErrors.amount);
  }

  assert.throws(
    () => buildVaultPaymentLink({ memberId: 0, amount: 500 }),
    VaultLinkValidationError,
  );
});

test('getUnpaidVaultLinks filters paid, excluded, and $0 members while reporting live progress and invalid rows', () => {
  const entries: VaultPaymentEntry[] = [
    { memberId: 101, memberName: 'Alice', amount: 10_000_000, paid: false },
    { memberId: 102, memberName: 'Bob', amount: 5_000_000, paid: true },
    { memberId: 103, memberName: 'Charlie', amount: 0, paid: false },
    { memberId: 104, memberName: 'Diana', amount: 8_000_000, excluded: true },
    { memberId: 105, memberName: 'Eve', amount: 7_500_000, paid: false },
    { memberId: -5, memberName: 'CorruptRow', amount: 1_000, paid: false },
  ];

  const result = getUnpaidVaultLinks(entries);

  assert.deepEqual(
    result.links.map((l) => [l.memberId, l.memberName, l.amount, l.formattedAmount]),
    [
      [101, 'Alice', 10_000_000, '$10,000,000'],
      [105, 'Eve', 7_500_000, '$7,500,000'],
    ],
  );
  assert.equal(result.totalPayableCount, 3); // Alice, Bob, Eve
  assert.equal(result.paidCount, 1); // Bob
  assert.equal(result.unpaidCount, 2); // Alice, Eve
  assert.equal(result.totalPayableCash, 22_500_000);
  assert.equal(result.paidCash, 5_000_000);
  assert.equal(result.unpaidCash, 17_500_000);
  assert.equal(result.invalid.length, 1);
  assert.equal(result.invalid[0].memberName, 'CorruptRow');
});

test('formatBulkVaultLinksText formats copyable text list and respects unpaidOnly & header options', () => {
  const entries: VaultPaymentEntry[] = [
    { memberId: 101, memberName: 'Alice', amount: 10_000_000, paid: false },
    { memberId: 102, memberName: 'Bob', amount: 5_000_000, paid: true },
    { memberId: 103, memberName: 'Zero', amount: 0, paid: false },
  ];

  const unpaidText = formatBulkVaultLinksText(entries);
  assert.equal(
    unpaidText,
    `Alice [101] — $10,000,000: ${TORN_FACTION_VAULT_BASE_URL}&addMoneyTo=101&money=10000000`,
  );

  const allText = formatBulkVaultLinksText(entries, {
    unpaidOnly: false,
    header: 'War #42 Payout Links',
  });
  assert.equal(
    allText,
    [
      'War #42 Payout Links',
      `Alice [101] — $10,000,000: ${TORN_FACTION_VAULT_BASE_URL}&addMoneyTo=101&money=10000000`,
      `Bob [102] — $5,000,000: ${TORN_FACTION_VAULT_BASE_URL}&addMoneyTo=102&money=5000000`,
    ].join('\n'),
  );

  // Returns empty string when no payable unpaid links remain
  assert.equal(
    formatBulkVaultLinksText([{ memberId: 102, memberName: 'Bob', amount: 5_000_000, paid: true }]),
    '',
  );
});
