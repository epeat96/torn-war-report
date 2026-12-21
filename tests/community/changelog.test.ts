import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import {
  APP_VERSION,
  CHANGELOG_CATEGORY_META,
  CHANGELOG_RELEASES,
  LAST_SEEN_VERSION_STORAGE_KEY,
  compareSemver,
  formatReleaseDate,
  getLastSeenVersion,
  getLatestRelease,
  isValidSemver,
  markReleaseNoticeDismissed,
  shouldShowReleaseNotice,
  type StorageLike,
} from '../../src/lib/changelog';

function createMemoryStorage(initial: Record<string, string> = {}): StorageLike {
  const store = new Map(Object.entries(initial));
  return {
    getItem(key: string): string | null {
      return store.get(key) ?? null;
    },
    setItem(key: string, value: string): void {
      store.set(key, value);
    },
    removeItem(key: string): void {
      store.delete(key);
    },
  };
}

describe('changelog data and ordering', () => {
  test('CHANGELOG_RELEASES is non-empty, valid semver, strictly newest-first, and matches APP_VERSION', () => {
    assert.ok(CHANGELOG_RELEASES.length >= 2, 'Expected at least two documented releases');
    assert.equal(APP_VERSION, CHANGELOG_RELEASES[0].version);
    assert.equal(getLatestRelease(), CHANGELOG_RELEASES[0]);
    assert.equal(getLatestRelease([]), null);

    const seenVersions = new Set<string>();
    const validCategories = new Set(Object.keys(CHANGELOG_CATEGORY_META));

    for (let i = 0; i < CHANGELOG_RELEASES.length; i += 1) {
      const release = CHANGELOG_RELEASES[i];
      assert.equal(isValidSemver(release.version), true, `Invalid semver: ${release.version}`);
      assert.equal(seenVersions.has(release.version), false, `Duplicate version: ${release.version}`);
      seenVersions.add(release.version);

      assert.match(release.date, /^\d{4}-\d{2}-\d{2}$/, `Expected ISO date for ${release.version}`);
      assert.ok(release.headline.trim().length > 0, `Empty headline in ${release.version}`);
      assert.ok(release.summary.trim().length > 0, `Empty summary in ${release.version}`);
      assert.ok(release.entries.length > 0, `Expected changelog entries in ${release.version}`);

      for (const entry of release.entries) {
        assert.ok(validCategories.has(entry.category), `Unknown category: ${entry.category}`);
        assert.ok(entry.title.trim().length > 0);
        assert.ok(entry.summary.trim().length > 0);
      }

      if (i > 0) {
        const previous = CHANGELOG_RELEASES[i - 1];
        assert.ok(
          compareSemver(previous.version, release.version) > 0,
          `Expected ${previous.version} to sort ahead of ${release.version}`,
        );
      }
    }
  });

  test('compareSemver and formatReleaseDate handle valid inputs accurately', () => {
    assert.ok(compareSemver('0.2.0', '0.1.0') > 0);
    assert.ok(compareSemver('1.0.0', '0.9.9') > 0);
    assert.ok(compareSemver('0.1.2', '0.1.10') < 0);
    assert.equal(compareSemver('0.2.0', '0.2.0'), 0);
    assert.throws(() => compareSemver('invalid', '0.1.0'), RangeError);

    assert.equal(formatReleaseDate('2026-12-20'), 'December 20, 2026');
    assert.equal(formatReleaseDate('not-a-date'), 'not-a-date');
  });
});

describe('once-per-version release notification helpers', () => {
  test('uses the canonical torn-pages:last-seen-version storage key', () => {
    assert.equal(LAST_SEEN_VERSION_STORAGE_KEY, 'torn-pages:last-seen-version');
  });

  test('shows once on first visit, hides after dismissal, and reappears on a newer version', () => {
    const storage = createMemoryStorage();

    // Never seen before -> show for current version
    assert.equal(getLastSeenVersion(storage), null);
    assert.equal(shouldShowReleaseNotice(APP_VERSION, storage), true);

    // Dismissing stores APP_VERSION and hides subsequent checks
    assert.equal(markReleaseNoticeDismissed(APP_VERSION, storage), true);
    assert.equal(getLastSeenVersion(storage), APP_VERSION);
    assert.equal(shouldShowReleaseNotice(APP_VERSION, storage), false);

    // When a new version ships, returning visitor sees the toast once again
    assert.equal(shouldShowReleaseNotice('9.9.9', storage), true);
    assert.equal(markReleaseNoticeDismissed('9.9.9', storage), true);
    assert.equal(getLastSeenVersion(storage), '9.9.9');
    assert.equal(shouldShowReleaseNotice('9.9.9', storage), false);
  });

  test('fails closed when storage is null or throws errors', () => {
    assert.equal(getLastSeenVersion(null), null);
    assert.equal(shouldShowReleaseNotice(APP_VERSION, null), false);
    assert.equal(markReleaseNoticeDismissed(APP_VERSION, null), false);

    const throwingStorage: StorageLike = {
      getItem(): string | null {
        throw new Error('storage blocked');
      },
      setItem(): void {
        throw new Error('quota exceeded');
      },
    };

    assert.equal(getLastSeenVersion(throwingStorage), null);
    assert.equal(shouldShowReleaseNotice(APP_VERSION, throwingStorage), false);
    assert.equal(markReleaseNoticeDismissed(APP_VERSION, throwingStorage), false);
  });

  test('ignores blank version strings safely', () => {
    const storage = createMemoryStorage();
    assert.equal(shouldShowReleaseNotice('   ', storage), false);
    assert.equal(markReleaseNoticeDismissed('   ', storage), false);
    assert.equal(getLastSeenVersion(storage), null);
  });
});
