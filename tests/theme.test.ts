import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, test } from 'node:test';
import {
  DEFAULT_THEME,
  THEME_PALETTES,
  THEME_STORAGE_KEY,
  applyTheme,
  resolveInitialTheme,
  saveThemePreference,
  toggleTheme,
  type BroadsheetTheme,
} from '../src/lib/theme-preference';
import {
  chartColors,
  chartGridColor,
  chartTooltipStyle,
  chartTooltipTextStyle,
} from '../src/lib/chart-theme';

const ROOT = resolve(import.meta.dirname, '..');

function relativeLuminance(hex: string): number {
  const normalized = hex.replace(/^#/, '');
  assert.equal(normalized.length, 6, `Expected 6-digit hex color, got ${hex}`);
  const channels = [0, 2, 4].map((offset) => {
    const value = Number.parseInt(normalized.slice(offset, offset + 2), 16) / 255;
    return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
}

function contrastRatio(foreground: string, background: string): number {
  const l1 = relativeLuminance(foreground);
  const l2 = relativeLuminance(background);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

function createMemoryStorage(initial: Record<string, string> = {}) {
  const store = new Map(Object.entries(initial));
  return {
    getItem(key: string): string | null {
      return store.get(key) ?? null;
    },
    setItem(key: string, value: string): void {
      store.set(key, value);
    },
    size(): number {
      return store.size;
    },
  };
}

describe('theme preference helper', () => {
  test('defaults to torn-noir when storage is empty or invalid', () => {
    assert.equal(DEFAULT_THEME, 'torn-noir');
    assert.equal(THEME_STORAGE_KEY, 'torn-pages:theme');
    assert.equal(resolveInitialTheme(null), 'torn-noir');
    assert.equal(resolveInitialTheme(createMemoryStorage()), 'torn-noir');
    assert.equal(
      resolveInitialTheme(createMemoryStorage({ [THEME_STORAGE_KEY]: 'rosharan' })),
      'torn-noir',
    );
  });

  test('resolves a saved valid theme from storage', () => {
    const storage = createMemoryStorage({ [THEME_STORAGE_KEY]: 'torn-newsprint' });
    assert.equal(resolveInitialTheme(storage), 'torn-newsprint');
  });

  test('falls back safely when storage.getItem throws', () => {
    const throwingStorage = {
      getItem(): string | null {
        throw new Error('storage blocked');
      },
    };
    assert.equal(resolveInitialTheme(throwingStorage), 'torn-noir');
  });

  test('toggles cleanly between torn-noir and torn-newsprint', () => {
    assert.equal(toggleTheme('torn-noir'), 'torn-newsprint');
    assert.equal(toggleTheme('torn-newsprint'), 'torn-noir');
  });

  test('saves theme preference only when persistence is allowed', () => {
    const storage = createMemoryStorage();
    assert.equal(saveThemePreference('torn-newsprint', storage, false), false);
    assert.equal(storage.size(), 0);

    assert.equal(saveThemePreference('torn-newsprint', storage, true), true);
    assert.equal(storage.getItem(THEME_STORAGE_KEY), 'torn-newsprint');
  });

  test('applies data-theme and color-scheme on documentElement safely', () => {
    const attributes = new Map<string, string>();
    const style: { colorScheme?: string } = {};
    const fakeDoc = {
      documentElement: {
        setAttribute(name: string, value: string) {
          attributes.set(name, value);
        },
        style,
      },
    };

    assert.equal(applyTheme('torn-newsprint', fakeDoc), 'torn-newsprint');
    assert.equal(attributes.get('data-theme'), 'torn-newsprint');
    assert.equal(style.colorScheme, 'light');

    assert.equal(applyTheme('torn-noir', fakeDoc), 'torn-noir');
    assert.equal(attributes.get('data-theme'), 'torn-noir');
    assert.equal(style.colorScheme, 'dark');
  });
});

describe('WCAG AA palette contrast verification', () => {
  const themes: BroadsheetTheme[] = ['torn-noir', 'torn-newsprint'];

  for (const theme of themes) {
    test(`${theme} meets WCAG AA >= 4.5:1 for normal text and filled controls`, () => {
      const p = THEME_PALETTES[theme];
      const normalTextPairs: Array<[string, string, string]> = [
        ['body on canvas', p.baseContent, p.base200],
        ['body on panel', p.baseContent, p.base100],
        ['body on raised', p.baseContent, p.base300],
        ['body on masthead', p.baseContent, p.mastheadBg],
        ['muted on canvas', p.textMuted, p.base200],
        ['muted on panel', p.textMuted, p.base100],
        ['muted on raised', p.textMuted, p.base300],
        ['muted on masthead', p.textMuted, p.mastheadBg],
        ['primary button text', p.primaryContent, p.primary],
        ['secondary button text', p.secondaryContent, p.secondary],
        ['accent stamp text', p.accentContent, p.accent],
        ['error badge text', p.errorContent, p.error],
        ['success badge text', p.successContent, p.success],
        ['warning badge text', p.warningContent, p.warning],
        ['info badge text', p.infoContent, p.info],
        ['primary link on panel', p.primary, p.base100],
        ['secondary text on panel', p.secondary, p.base100],
        ['accent stamp on panel', p.accent, p.base100],
        ['error text on panel', p.error, p.base100],
        ['success text on panel', p.success, p.base100],
        ['warning text on panel', p.warning, p.base100],
      ];

      for (const [label, fg, bg] of normalTextPairs) {
        const ratio = contrastRatio(fg, bg);
        assert.ok(
          ratio >= 4.5,
          `${theme} ${label} (${fg} on ${bg}) contrast ${ratio.toFixed(2)}:1 is below WCAG AA 4.5:1`,
        );
      }
    });

    test(`${theme} meets WCAG AA >= 3.0:1 for focus indicators and large/UI accents`, () => {
      const p = THEME_PALETTES[theme];
      const uiPairs: Array<[string, string, string]> = [
        ['focus ring on canvas', p.focus, p.base200],
        ['focus ring on panel', p.focus, p.base100],
        ['focus ring on raised', p.focus, p.base300],
        ['primary on raised', p.primary, p.base300],
        ['accent on raised', p.accent, p.base300],
      ];

      for (const [label, fg, bg] of uiPairs) {
        const ratio = contrastRatio(fg, bg);
        assert.ok(
          ratio >= 3.0,
          `${theme} ${label} (${fg} on ${bg}) contrast ${ratio.toFixed(2)}:1 is below WCAG AA 3.0:1`,
        );
      }
    });
  }
});

describe('broadsheet assets and chart theme', () => {
  test('global.css defines both torn-noir and torn-newsprint themes with zero rosharan leftovers', () => {
    const css = readFileSync(resolve(ROOT, 'src/styles/global.css'), 'utf8');
    assert.doesNotMatch(css, /rosharan/i);
    assert.doesNotMatch(css, /Cinzel/i);
    assert.doesNotMatch(css, /EB Garamond/i);
    assert.match(css, /UnifrakturMaguntia/);
    assert.match(css, /Newsreader/);
    assert.match(css, /IBM Plex Mono/);
    assert.match(css, /name:\s*"torn-noir"/);
    assert.match(css, /name:\s*"torn-newsprint"/);
    assert.match(css, /\[data-theme="torn-noir"\]/);
    assert.match(css, /\[data-theme="torn-newsprint"\]/);
    assert.match(css, /\.broadsheet-masthead/);
    assert.match(css, /\.broadsheet-sheet/);
    assert.match(css, /\.news-entry/);
    assert.match(css, /\.broadsheet-rule/);
    assert.match(css, /\.dispatch-stamp/);
    assert.match(css, /\.ledger-num/);
    assert.doesNotMatch(css, /#C9A45C|#6EB5B8|#D6B16B|#63b9b3/i);
  });

  test('BaseLayout.astro uses torn-noir, The Torn Pages branding, edition toggle, and zero rosharan leftovers', () => {
    const layout = readFileSync(resolve(ROOT, 'src/layouts/BaseLayout.astro'), 'utf8');
    assert.doesNotMatch(layout, /rosharan/i);
    assert.match(layout, /data-theme="torn-noir"/);
    assert.match(layout, /\|\s*The Torn Pages/);
    assert.match(layout, /THE TORN PAGES/i);
    assert.match(layout, /torn-pages:theme/);
    assert.match(layout, /torn-pages:theme-change/);
    assert.match(layout, /<script\s+is:inline>/);
  });

  test('chart-theme.ts consumes semantic --theme-chart-* variables without EB Garamond or gold/teal leftovers', () => {
    assert.match(chartColors.text, /--theme-chart-text/);
    assert.match(chartColors.primary, /--theme-chart-primary/);
    assert.match(chartColors.secondary, /--theme-chart-secondary/);
    assert.match(chartColors.success, /--theme-chart-success/);
    assert.match(chartColors.error, /--theme-chart-error/);
    assert.match(chartGridColor, /--theme-chart-grid/);
    assert.equal(chartTooltipTextStyle.color, chartColors.text);
    assert.match(String(chartTooltipStyle.fontFamily ?? ''), /--theme-font-ui/);
    assert.doesNotMatch(String(chartTooltipStyle.fontFamily ?? ''), /EB Garamond/i);
  });
});
