import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
import {
  DEFAULT_WAR_REPORT_TAB,
  WAR_REPORT_TABS,
  getWarReportPanelElementId,
  getWarReportTabElementId,
  isWarReportTabId,
  parseWarReportTabHash,
  readWarReportTabFromLocation,
  resolveNextWarReportTab,
  resolveWarReportTab,
  syncWarReportTabHash,
} from '../../src/components/war/report-navigation';
import { scrollToTabBarIfScrolledPast } from '../../src/components/war/WarLedgerApp';

function fixture(motion = 'off', reduced = false, exists = true, navHeight = 0) {
  const events: any[] = [];
  const parent = { open: false };
  const target = {
    style: {} as any,
    tagName: 'SECTION',
    closest: () => parent,
    focus: (options: any) => events.push(['focus', options]),
    scrollIntoView: (options: any) => events.push(['scroll', options]),
  };
  const module = { exports: {} as any };
  const source = readFileSync(new URL('../../src/components/war/report-navigation.ts', import.meta.url), 'utf8');
  vm.runInNewContext(
    ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText,
    {
      module,
      exports: module.exports,
      document: {
        documentElement: { dataset: { effectsMotion: motion } },
        getElementById: () => (exists ? target : null),
        querySelector: () => (navHeight ? { getBoundingClientRect: () => ({ height: navHeight }) } : null),
      },
      window: {
        matchMedia: () => ({ matches: reduced }),
        getComputedStyle: () => ({ top: '16px' }),
      },
    },
  );
  return { events, parent, target, go: () => module.exports.navigateWarSection('war-report-payouts') };
}

function loadNavigationInBrowserContext(options: {
  hash?: string;
  pathname?: string;
  search?: string;
  throwOnReplace?: boolean;
}) {
  const calls: Array<{ state: unknown; title: string; url: string }> = [];
  const location = {
    hash: options.hash ?? '',
    pathname: options.pathname ?? '/',
    search: options.search ?? '',
  };
  const history = {
    state: { existing: true },
    replaceState(state: unknown, title: string, url: string) {
      if (options.throwOnReplace) {
        throw new Error('SecurityError');
      }
      calls.push({ state, title, url });
      const hashIndex = url.indexOf('#');
      location.hash = hashIndex >= 0 ? url.slice(hashIndex) : '';
    },
  };
  const module = { exports: {} as any };
  const source = readFileSync(new URL('../../src/components/war/report-navigation.ts', import.meta.url), 'utf8');
  vm.runInNewContext(
    ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText,
    {
      module,
      exports: module.exports,
      window: { location, history },
    },
  );
  return { api: module.exports, calls, location };
}

for (const [motion, reduced, behavior] of [
  ['on', false, 'smooth'],
  ['off', false, 'instant'],
  ['on', true, 'instant'],
] as const) {
  test(`section navigation motion=${motion}, reduced=${reduced}`, () => {
    const f = fixture(motion, reduced);
    assert.equal(f.go(), true);
    assert.equal(f.parent.open, true);
    assert.equal(f.events[0][0], 'focus');
    assert.equal(f.events[0][1].preventScroll, true);
    assert.equal(f.events[1][0], 'scroll');
    assert.equal(f.events[1][1].behavior, behavior);
    assert.equal(f.events[1][1].block, 'start');
  });
}

test('missing sections are safe and do not scroll', () => {
  const f = fixture('on', false, false);
  assert.equal(f.go(), false);
  assert.deepEqual(f.events, []);
});

test('enlarged sticky navigation uses its measured height and sticky top as clearance', () => {
  const f = fixture('off', false, true, 395);
  f.go();
  assert.equal(f.target.style.scrollMarginBlockStart, '427px');
});

test('WAR_REPORT_TABS defines the 6 accessible war report tabs in order with deterministic element IDs', () => {
  assert.equal(DEFAULT_WAR_REPORT_TAB, 'overview');
  assert.deepEqual(
    WAR_REPORT_TABS.map(tab => tab.id),
    ['overview', 'charts', 'attacks', 'revives', 'payouts', 'movie'],
  );
  assert.deepEqual(
    WAR_REPORT_TABS.map(tab => tab.label),
    ['Overview & Awards', 'Charts', 'Attacks & Assists', 'Revives', 'Payouts', 'War Movie'],
  );
  assert.equal(isWarReportTabId('overview'), true);
  assert.equal(isWarReportTabId('payouts'), true);
  assert.equal(isWarReportTabId('movie'), true);
  assert.equal(isWarReportTabId('unknown'), false);
  assert.equal(getWarReportTabElementId('payouts'), 'tab-payouts');
  assert.equal(getWarReportPanelElementId('payouts'), 'panel-payouts');
  assert.equal(getWarReportTabElementId('movie'), 'tab-movie');
  assert.equal(getWarReportPanelElementId('movie'), 'panel-movie');
});

test('parseWarReportTabHash and resolveWarReportTab normalize canonical, uppercase, and legacy section hashes', () => {
  assert.equal(parseWarReportTabHash('#overview'), 'overview');
  assert.equal(parseWarReportTabHash('#charts'), 'charts');
  assert.equal(parseWarReportTabHash('#attacks'), 'attacks');
  assert.equal(parseWarReportTabHash('#revives'), 'revives');
  assert.equal(parseWarReportTabHash('#payouts'), 'payouts');
  assert.equal(parseWarReportTabHash('#movie'), 'movie');
  assert.equal(parseWarReportTabHash('#newsreel'), 'movie');
  assert.equal(parseWarReportTabHash('  #PAYOUTS  '), 'payouts');
  assert.equal(parseWarReportTabHash('attacks'), 'attacks');

  // Legacy section IDs and ARIA element IDs map cleanly to their corresponding tab.
  assert.equal(parseWarReportTabHash('#scoring'), 'payouts');
  assert.equal(parseWarReportTabHash('#section-scoring'), 'payouts');
  assert.equal(parseWarReportTabHash('#section-payouts'), 'payouts');
  assert.equal(parseWarReportTabHash('#section-overview'), 'charts');
  assert.equal(parseWarReportTabHash('#panel-revives'), 'revives');
  assert.equal(parseWarReportTabHash('#tab-attacks'), 'attacks');

  // Empty or unknown hashes return null / fallback.
  assert.equal(parseWarReportTabHash(''), null);
  assert.equal(parseWarReportTabHash('#'), null);
  assert.equal(parseWarReportTabHash('#nonexistent'), null);
  assert.equal(parseWarReportTabHash(null), null);
  assert.equal(parseWarReportTabHash(undefined), null);
  assert.equal(resolveWarReportTab('#unknown'), 'overview');
  assert.equal(resolveWarReportTab('#unknown', 'attacks'), 'attacks');
  assert.equal(resolveWarReportTab('#revives', 'overview'), 'revives');
});

test('resolveNextWarReportTab handles ArrowRight, ArrowLeft wrap-around, Home, End, and ignores other keys', () => {
  // ArrowRight steps forward and wraps from last to first
  assert.equal(resolveNextWarReportTab('overview', 'ArrowRight'), 'charts');
  assert.equal(resolveNextWarReportTab('charts', 'ArrowRight'), 'attacks');
  assert.equal(resolveNextWarReportTab('attacks', 'ArrowRight'), 'revives');
  assert.equal(resolveNextWarReportTab('revives', 'ArrowRight'), 'payouts');
  assert.equal(resolveNextWarReportTab('payouts', 'ArrowRight'), 'movie');
  assert.equal(resolveNextWarReportTab('movie', 'ArrowRight'), 'overview');

  // ArrowLeft steps backward and wraps from first to last
  assert.equal(resolveNextWarReportTab('overview', 'ArrowLeft'), 'movie');
  assert.equal(resolveNextWarReportTab('movie', 'ArrowLeft'), 'payouts');
  assert.equal(resolveNextWarReportTab('payouts', 'ArrowLeft'), 'revives');
  assert.equal(resolveNextWarReportTab('revives', 'ArrowLeft'), 'attacks');
  assert.equal(resolveNextWarReportTab('attacks', 'ArrowLeft'), 'charts');
  assert.equal(resolveNextWarReportTab('charts', 'ArrowLeft'), 'overview');

  // Home and End jump to first and last tabs
  assert.equal(resolveNextWarReportTab('attacks', 'Home'), 'overview');
  assert.equal(resolveNextWarReportTab('overview', 'End'), 'movie');

  // Unhandled keys return null
  assert.equal(resolveNextWarReportTab('overview', 'Enter'), null);
  assert.equal(resolveNextWarReportTab('overview', ' '), null);
  assert.equal(resolveNextWarReportTab('overview', 'Tab'), null);
  assert.equal(resolveNextWarReportTab('overview', 'ArrowDown'), null);
});

test('readWarReportTabFromLocation and syncWarReportTabHash are SSR-safe and sync via history.replaceState', () => {
  // SSR environment (no global window)
  assert.equal(readWarReportTabFromLocation(), 'overview');
  assert.equal(readWarReportTabFromLocation('revives'), 'revives');
  assert.equal(syncWarReportTabHash('payouts'), false);

  // Browser environment
  const ctx = loadNavigationInBrowserContext({
    pathname: '/report',
    search: '?mode=demo',
    hash: '#attacks',
  });
  assert.equal(ctx.api.readWarReportTabFromLocation(), 'attacks');

  // No-op when hash already matches
  assert.equal(ctx.api.syncWarReportTabHash('attacks'), true);
  assert.equal(ctx.calls.length, 0);

  // Updates hash via replaceState preserving pathname, search, and history.state
  assert.equal(ctx.api.syncWarReportTabHash('payouts'), true);
  assert.equal(ctx.calls.length, 1);
  assert.equal(ctx.calls[0].url, '/report?mode=demo#payouts');
  assert.deepEqual(ctx.calls[0].state, { existing: true });
  assert.equal(ctx.location.hash, '#payouts');

  // Gracefully returns false if replaceState throws
  const restricted = loadNavigationInBrowserContext({ hash: '#overview', throwOnReplace: true });
  assert.equal(restricted.api.syncWarReportTabHash('charts'), false);
});

test('scrollToTabBarIfScrolledPast resets scroll to top of tab bar only when scrolled past it', () => {
  const scrollCalls: ScrollToOptions[] = [];
  const makeWin = (scrollY: number) => ({
    scrollY,
    scrollTo(options: ScrollToOptions) {
      scrollCalls.push(options);
    },
  });

  // Still above or flush with tab bar -> no scroll needed
  assert.equal(
    scrollToTabBarIfScrolledPast({ getBoundingClientRect: () => ({ top: 120 }) }, makeWin(0)),
    false,
  );
  assert.equal(
    scrollToTabBarIfScrolledPast({ getBoundingClientRect: () => ({ top: 0 }) }, makeWin(300)),
    false,
  );
  assert.equal(scrollCalls.length, 0);

  // Scrolled past the tab bar (anchor above viewport) -> scrolls cleanly back to tab bar top
  assert.equal(
    scrollToTabBarIfScrolledPast({ getBoundingClientRect: () => ({ top: -480 }) }, makeWin(920)),
    true,
  );
  assert.deepEqual(scrollCalls, [{ top: 440, behavior: 'auto' }]);

  // Clamps at 0 if anchor math goes slightly negative
  scrollCalls.length = 0;
  assert.equal(
    scrollToTabBarIfScrolledPast({ getBoundingClientRect: () => ({ top: -150 }) }, makeWin(100)),
    true,
  );
  assert.deepEqual(scrollCalls, [{ top: 0, behavior: 'auto' }]);

  // SSR / null-anchor safety
  assert.equal(scrollToTabBarIfScrolledPast(null, makeWin(500)), false);
  assert.equal(
    scrollToTabBarIfScrolledPast({ getBoundingClientRect: () => ({ top: -200 }) }, null),
    false,
  );
});
