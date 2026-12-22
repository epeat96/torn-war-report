import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, test } from 'node:test';
import {
  DEFAULT_THEME,
  DEFAULT_THEME_PREFERENCE,
  SYSTEM_LIGHT_MEDIA_QUERY,
  THEME_MODE_OPTIONS,
  THEME_PALETTES,
  THEME_STORAGE_KEY,
  applyTheme,
  applyThemePreference,
  normalizeThemePreference,
  resolveInitialTheme,
  resolveStoredPreference,
  resolveThemeForPreference,
  saveThemePreference,
  subscribeToSystemTheme,
  toggleTheme,
  type BroadsheetTheme,
  type MediaQueryListLike,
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

describe('theme preference helper (3-mode + legacy compatibility)', () => {
  test('defaults to torn-noir / noir when storage is empty or invalid', () => {
    assert.equal(DEFAULT_THEME, 'torn-noir');
    assert.equal(DEFAULT_THEME_PREFERENCE, 'noir');
    assert.equal(THEME_STORAGE_KEY, 'torn-pages:theme');
    assert.deepEqual(
      THEME_MODE_OPTIONS.map((o) => o.mode),
      ['noir', 'newsprint', 'system'],
    );
    assert.equal(resolveInitialTheme(null), 'torn-noir');
    assert.equal(resolveInitialTheme(createMemoryStorage()), 'torn-noir');
    assert.equal(
      resolveInitialTheme(createMemoryStorage({ [THEME_STORAGE_KEY]: 'rosharan' })),
      'torn-noir',
    );
    assert.equal(resolveStoredPreference(null), 'noir');
  });

  test('normalizes both 3-mode values and legacy torn-noir / torn-newsprint values', () => {
    assert.equal(normalizeThemePreference('noir'), 'noir');
    assert.equal(normalizeThemePreference('torn-noir'), 'noir');
    assert.equal(normalizeThemePreference('newsprint'), 'newsprint');
    assert.equal(normalizeThemePreference('torn-newsprint'), 'newsprint');
    assert.equal(normalizeThemePreference('system'), 'system');
    assert.equal(normalizeThemePreference('unknown'), 'noir');
    assert.equal(normalizeThemePreference(null), 'noir');
  });

  test('resolves 3-mode preference including system prefers-color-scheme', () => {
    assert.equal(resolveThemeForPreference('noir', false), 'torn-noir');
    assert.equal(resolveThemeForPreference('noir', true), 'torn-noir');
    assert.equal(resolveThemeForPreference('newsprint', false), 'torn-newsprint');
    assert.equal(resolveThemeForPreference('newsprint', true), 'torn-newsprint');
    assert.equal(resolveThemeForPreference('system', false), 'torn-noir');
    assert.equal(resolveThemeForPreference('system', true), 'torn-newsprint');

    const newsprintLegacy = createMemoryStorage({ [THEME_STORAGE_KEY]: 'torn-newsprint' });
    assert.equal(resolveInitialTheme(newsprintLegacy), 'torn-newsprint');

    const newsprintMode = createMemoryStorage({ [THEME_STORAGE_KEY]: 'newsprint' });
    assert.equal(resolveInitialTheme(newsprintMode), 'torn-newsprint');

    const systemMode = createMemoryStorage({ [THEME_STORAGE_KEY]: 'system' });
    assert.equal(resolveStoredPreference(systemMode), 'system');
    assert.equal(resolveInitialTheme(systemMode, false), 'torn-noir');
    assert.equal(resolveInitialTheme(systemMode, true), 'torn-newsprint');
  });

  test('falls back safely when storage.getItem throws', () => {
    const throwingStorage = {
      getItem(): string | null {
        throw new Error('storage blocked');
      },
    };
    assert.equal(resolveInitialTheme(throwingStorage), 'torn-noir');
    assert.equal(resolveStoredPreference(throwingStorage), 'noir');
  });

  test('toggles cleanly between torn-noir and torn-newsprint', () => {
    assert.equal(toggleTheme('torn-noir'), 'torn-newsprint');
    assert.equal(toggleTheme('torn-newsprint'), 'torn-noir');
  });

  test('saves theme preference only when persistence is allowed', () => {
    const storage = createMemoryStorage();
    assert.equal(saveThemePreference('system', storage, false), false);
    assert.equal(storage.size(), 0);

    assert.equal(saveThemePreference('system', storage, true), true);
    assert.equal(storage.getItem(THEME_STORAGE_KEY), 'system');

    assert.equal(saveThemePreference('torn-newsprint', storage, true), true);
    assert.equal(storage.getItem(THEME_STORAGE_KEY), 'torn-newsprint');
  });

  test('applies data-theme, data-theme-preference, and color-scheme on documentElement safely', () => {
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
    assert.equal(attributes.get('data-theme-preference'), 'newsprint');
    assert.equal(style.colorScheme, 'light');

    assert.equal(applyTheme('torn-noir', fakeDoc), 'torn-noir');
    assert.equal(attributes.get('data-theme'), 'torn-noir');
    assert.equal(attributes.get('data-theme-preference'), 'noir');
    assert.equal(style.colorScheme, 'dark');

    assert.equal(applyThemePreference('system', fakeDoc, true), 'torn-newsprint');
    assert.equal(attributes.get('data-theme'), 'torn-newsprint');
    assert.equal(attributes.get('data-theme-preference'), 'system');
    assert.equal(style.colorScheme, 'light');

    assert.equal(applyThemePreference('system', fakeDoc, false), 'torn-noir');
    assert.equal(attributes.get('data-theme'), 'torn-noir');
    assert.equal(attributes.get('data-theme-preference'), 'system');
    assert.equal(style.colorScheme, 'dark');
  });

  test('subscribes to system prefers-color-scheme changes and cleans up listener', () => {
    const events: boolean[] = [];
    let capturedQuery = '';
    let activeListener: ((event: { matches: boolean }) => void) | null = null;

    const fakeMatchMedia = (query: string): MediaQueryListLike => {
      capturedQuery = query;
      return {
        matches: false,
        addEventListener(_type, listener) {
          activeListener = listener;
        },
        removeEventListener(_type, listener) {
          if (activeListener === listener) activeListener = null;
        },
      };
    };

    const unsubscribe = subscribeToSystemTheme((prefersLight) => {
      events.push(prefersLight);
    }, fakeMatchMedia);

    assert.equal(capturedQuery, SYSTEM_LIGHT_MEDIA_QUERY);
    assert.ok(activeListener);

    (activeListener as (event: { matches: boolean }) => void)({ matches: true });
    (activeListener as (event: { matches: boolean }) => void)({ matches: false });
    assert.deepEqual(events, [true, false]);

    unsubscribe();
    assert.equal(activeListener, null);
  });
});

describe('WCAG AA palette & control contrast verification', () => {
  const themes: BroadsheetTheme[] = ['torn-noir', 'torn-newsprint'];

  for (const theme of themes) {
    test(`${theme} meets WCAG AA >= 4.5:1 for normal text, outline buttons, and filled controls across all surfaces`, () => {
      const p = THEME_PALETTES[theme];
      const normalTextPairs: Array<[string, string, string]> = [
        ['body on canvas', p.baseContent, p.base200],
        ['body on panel', p.baseContent, p.base100],
        ['body on raised', p.baseContent, p.base300],
        ['body on input surface', p.baseContent, p.inputBg],
        ['body on masthead', p.baseContent, p.mastheadBg],
        ['muted on canvas', p.textMuted, p.base200],
        ['muted on panel', p.textMuted, p.base100],
        ['muted on raised (disabled btn)', p.textMuted, p.base300],
        ['muted on input surface (unchecked toggle thumb)', p.textMuted, p.inputBg],
        ['muted on masthead', p.textMuted, p.mastheadBg],
        ['primary button text', p.primaryContent, p.primary],
        ['secondary button text', p.secondaryContent, p.secondary],
        ['accent stamp text', p.accentContent, p.accent],
        ['error button/badge text', p.errorContent, p.error],
        ['success button/badge text', p.successContent, p.success],
        ['warning button/badge text', p.warningContent, p.warning],
        ['info badge text', p.infoContent, p.info],
        ['primary link on panel', p.primary, p.base100],
        ['secondary text on panel', p.secondary, p.base100],
        ['accent stamp on panel', p.accent, p.base100],
        ['accent stamp on raised', p.accent, p.base300],
        ['error outline/text on panel', p.error, p.base100],
        ['error outline/text on raised', p.error, p.base300],
        ['success outline/text on panel', p.success, p.base100],
        ['success outline/text on raised', p.success, p.base300],
        ['warning outline/text on panel', p.warning, p.base100],
        ['warning outline/text on raised', p.warning, p.base300],
        ['disabled checked checkbox glyph', p.base100, p.textMuted],
      ];

      for (const [label, fg, bg] of normalTextPairs) {
        const ratio = contrastRatio(fg, bg);
        assert.ok(
          ratio >= 4.5,
          `${theme} ${label} (${fg} on ${bg}) contrast ${ratio.toFixed(2)}:1 is below WCAG AA 4.5:1`,
        );
      }
    });

    test(`${theme} meets >= 7.0:1 checked checkbox fill-to-checkmark contrast across all variants`, () => {
      const p = THEME_PALETTES[theme];
      const checkboxPairs: Array<[string, string, string]> = [
        ['checkbox default / primary', p.primaryContent, p.primary],
        ['checkbox secondary', p.secondaryContent, p.secondary],
        ['checkbox accent', p.accentContent, p.accent],
        ['checkbox info', p.infoContent, p.info],
        ['checkbox success', p.successContent, p.success],
        ['checkbox warning', p.warningContent, p.warning],
        ['checkbox error', p.errorContent, p.error],
      ];

      for (const [label, checkColor, fillColor] of checkboxPairs) {
        const ratio = contrastRatio(checkColor, fillColor);
        assert.ok(
          ratio >= 7.0,
          `${theme} ${label} (${checkColor} on ${fillColor}) contrast ${ratio.toFixed(2)}:1 is below 7.0:1`,
        );
      }
    });

    test(`${theme} meets WCAG AA >= 3.0:1 for interactive boundaries, unchecked checkboxes, toggles, and focus rings`, () => {
      const p = THEME_PALETTES[theme];
      const uiPairs: Array<[string, string, string]> = [
        ['focus ring on canvas', p.focus, p.base200],
        ['focus ring on panel', p.focus, p.base100],
        ['focus ring on raised', p.focus, p.base300],
        ['control border on canvas', p.border, p.base200],
        ['control border on panel', p.border, p.base100],
        ['control border on raised', p.border, p.base300],
        ['unchecked checkbox border on input surface', p.border, p.inputBg],
        ['checked checkbox fill vs unchecked input surface', p.primary, p.inputBg],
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

describe('CSS contrast regressions & broadsheet shell', () => {
  test('global.css never wipes out checked checkbox styling and defines high-contrast controls', () => {
    const css = readFileSync(resolve(ROOT, 'src/styles/global.css'), 'utf8');

    // Regression guard for Issue #19 root cause: .checkbox must NOT share the unconditional input background override.
    assert.doesNotMatch(
      css,
      /\.input\s*,\s*\.select\s*,\s*\.textarea\s*,\s*\.checkbox\s*\{/,
      'global.css must not bundle .checkbox into the unconditional .input/.select/.textarea background override',
    );

    // Checked & indeterminate checkbox rules + variant tokens + disabled state
    assert.match(css, /\.checkbox:checked[\s\S]*?background-color:\s*var\(--checkbox-fill\)/);
    assert.match(css, /\.checkbox:indeterminate/);
    assert.match(css, /\.checkbox-primary\s*\{[\s\S]*?--checkbox-fill:\s*var\(--color-primary\)/);
    assert.match(css, /\.checkbox-success\s*\{[\s\S]*?--checkbox-fill:\s*var\(--color-success\)/);
    assert.match(css, /\.checkbox-warning\s*\{[\s\S]*?--checkbox-fill:\s*var\(--color-warning\)/);
    assert.match(css, /\.checkbox:disabled:checked/);

    // Toggle, button, badge, and tab contrast rules
    assert.match(css, /\.toggle:checked[\s\S]*?background-color:\s*var\(--toggle-fill\)/);
    assert.match(css, /\.toggle-primary\s*\{/);
    assert.match(css, /\.toggle-warning\s*\{/);
    assert.match(css, /\.toggle:disabled:checked/);
    assert.match(css, /\.btn-primary:not\(/);
    assert.match(css, /\.btn-outline:not\(/);
    assert.match(css, /\.btn-ghost:not\(/);
    assert.match(css, /\.btn-warning:not\(/);
    assert.match(css, /\.btn-error:not\(/);
    assert.match(css, /\.btn-success:not\(/);
    assert.match(css, /\.btn:disabled[\s\S]*?border-style:\s*dashed/);
    assert.match(css, /\.badge-ghost\s*\{/);
    assert.match(css, /\.badge-outline\s*\{/);
    assert.match(css, /\.tabs\s*>\s*\.tab\s*\{[\s\S]*?color:\s*var\(--theme-text-muted\)/);
    assert.match(css, /\.tabs-box\s*>\s*\.tab:is\(/);

    // Theme tokens in global.css match THEME_PALETTES contrast-audited hex values
    assert.match(css, new RegExp(`--theme-border:\\s*${THEME_PALETTES['torn-noir'].border}`, 'i'));
    assert.match(css, new RegExp(`--color-error:\\s*${THEME_PALETTES['torn-noir'].error}`, 'i'));
    assert.match(css, new RegExp(`--color-success:\\s*${THEME_PALETTES['torn-newsprint'].success}`, 'i'));
    assert.match(css, new RegExp(`--color-warning:\\s*${THEME_PALETTES['torn-newsprint'].warning}`, 'i'));
    assert.match(css, new RegExp(`--color-error:\\s*${THEME_PALETTES['torn-newsprint'].error}`, 'i'));
  });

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

  test('BaseLayout.astro wires multi-page nav, 3-mode appearance selector, footer links, and ToastViewport', () => {
    const layout = readFileSync(resolve(ROOT, 'src/layouts/BaseLayout.astro'), 'utf8');
    assert.doesNotMatch(layout, /rosharan/i);
    assert.match(layout, /data-theme="torn-noir"/);
    assert.match(layout, /data-theme-preference="noir"/);
    assert.match(layout, /\|\s*The Torn Pages/);
    assert.match(layout, /THE TORN PAGES/i);
    assert.match(layout, /torn-pages:theme/);
    assert.match(layout, /torn-pages:theme-change/);
    assert.match(layout, /prefers-color-scheme:\s*light/);
    assert.match(layout, /<script\s+is:inline>/);

    // 3-mode appearance buttons
    assert.match(layout, /data-theme-mode="noir"/);
    assert.match(layout, /data-theme-mode="newsprint"/);
    assert.match(layout, /data-theme-mode="system"/);

    // Primary navigation routes + active indicator + secondary mobile route labels + responsive menu
    assert.match(layout, /label:\s*'War Report'/);
    assert.match(layout, /route:\s*'\/armory'/);
    assert.match(layout, /route:\s*'\/whats-new'/);
    assert.match(layout, /route:\s*'\/donate'/);
    assert.match(layout, /route:\s*'\/thank-you',\s*label:\s*'Honor Roll'/);
    assert.match(layout, /route:\s*'\/where-all-started',\s*label:\s*'Archive Reel'/);
    assert.match(layout, /title\.trim\(\)/);
    assert.match(layout, /aria-current=/);
    assert.match(layout, /id="mobile-nav-toggle"/);
    assert.match(layout, /id="site-nav-links"/);

    // Compact mobile-only masthead spacing in app-shell.css preserves >= 44px touch targets
    const shellCss = readFileSync(resolve(ROOT, 'src/styles/app-shell.css'), 'utf8');
    assert.match(shellCss, /@media\s*\(max-width:\s*47\.999rem\)/);
    assert.match(shellCss, /\.theme-mode-btn\s*\{[\s\S]*?min-height:\s*2\.75rem/);
    assert.match(shellCss, /\.site-nav-toggle\s*\{[\s\S]*?min-height:\s*2\.75rem/);

    // Footer links
    assert.match(layout, /\/whats-new/);
    assert.match(layout, /\/donate/);
    assert.match(layout, /\/thank-you/);

    // Cloudflare Web Analytics snippet & transparent privacy-respecting disclosure
    assert.match(layout, /https:\/\/static\.cloudflareinsights\.com\/beacon\.min\.js/);
    assert.match(layout, /86f74555ae1e407bab9871bd04554f0c/);
    assert.match(layout, /Cloudflare Web Analytics/);
    assert.match(layout, /no cookies/i);
    assert.match(layout, /never leave your browser/i);

    // Global toast viewport
    assert.match(layout, /<ToastViewport\s+client:load\s*\/>/);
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
