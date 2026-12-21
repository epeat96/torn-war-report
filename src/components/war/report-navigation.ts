export type WarReportTabId = 'overview' | 'charts' | 'attacks' | 'revives' | 'payouts' | 'movie';

export interface WarReportTab {
  readonly id: WarReportTabId;
  readonly label: string;
}

export const DEFAULT_WAR_REPORT_TAB: WarReportTabId = 'overview';

export const WAR_REPORT_TABS: readonly WarReportTab[] = [
  { id: 'overview', label: 'Overview & Awards' },
  { id: 'charts', label: 'Charts' },
  { id: 'attacks', label: 'Attacks & Assists' },
  { id: 'revives', label: 'Revives' },
  { id: 'payouts', label: 'Payouts' },
  { id: 'movie', label: 'War Movie' },
] as const;

const TAB_HASH_ALIASES: Readonly<Record<string, WarReportTabId>> = {
  overview: 'overview',
  'tab-overview': 'overview',
  'panel-overview': 'overview',
  charts: 'charts',
  'tab-charts': 'charts',
  'panel-charts': 'charts',
  'section-overview': 'charts',
  attacks: 'attacks',
  'tab-attacks': 'attacks',
  'panel-attacks': 'attacks',
  'section-attacks': 'attacks',
  revives: 'revives',
  'tab-revives': 'revives',
  'panel-revives': 'revives',
  'section-revives': 'revives',
  payouts: 'payouts',
  'tab-payouts': 'payouts',
  'panel-payouts': 'payouts',
  'section-payouts': 'payouts',
  scoring: 'payouts',
  'section-scoring': 'payouts',
  movie: 'movie',
  'tab-movie': 'movie',
  'panel-movie': 'movie',
  newsreel: 'movie',
};

export function isWarReportTabId(value: string): value is WarReportTabId {
  return WAR_REPORT_TABS.some(tab => tab.id === value);
}

export function getWarReportTabElementId(tabId: WarReportTabId): string {
  return `tab-${tabId}`;
}

export function getWarReportPanelElementId(tabId: WarReportTabId): string {
  return `panel-${tabId}`;
}

export function parseWarReportTabHash(hash: string | null | undefined): WarReportTabId | null {
  if (typeof hash !== 'string') return null;
  const normalized = hash.trim().replace(/^#/, '').trim().toLowerCase();
  if (!normalized) return null;
  return TAB_HASH_ALIASES[normalized] ?? null;
}

export function resolveWarReportTab(
  hash: string | null | undefined,
  fallback: WarReportTabId = DEFAULT_WAR_REPORT_TAB,
): WarReportTabId {
  return parseWarReportTabHash(hash) ?? fallback;
}

export function resolveNextWarReportTab(
  currentTab: WarReportTabId,
  key: string,
  tabs: readonly WarReportTab[] = WAR_REPORT_TABS,
): WarReportTabId | null {
  if (tabs.length === 0) return null;
  const currentIndex = tabs.findIndex(tab => tab.id === currentTab);

  switch (key) {
    case 'ArrowRight': {
      const nextIndex = currentIndex >= 0 ? (currentIndex + 1) % tabs.length : 0;
      return tabs[nextIndex]?.id ?? null;
    }
    case 'ArrowLeft': {
      const prevIndex = currentIndex >= 0 ? (currentIndex - 1 + tabs.length) % tabs.length : tabs.length - 1;
      return tabs[prevIndex]?.id ?? null;
    }
    case 'Home':
      return tabs[0]?.id ?? null;
    case 'End':
      return tabs[tabs.length - 1]?.id ?? null;
    default:
      return null;
  }
}

export function readWarReportTabFromLocation(
  fallback: WarReportTabId = DEFAULT_WAR_REPORT_TAB,
): WarReportTabId {
  if (typeof window === 'undefined' || !window.location) return fallback;
  return resolveWarReportTab(window.location.hash, fallback);
}

export function syncWarReportTabHash(tabId: WarReportTabId): boolean {
  if (
    typeof window === 'undefined' ||
    !window.location ||
    typeof window.history?.replaceState !== 'function'
  ) {
    return false;
  }

  const targetHash = `#${tabId}`;
  if (window.location.hash === targetHash) return true;

  try {
    const pathname = window.location.pathname ?? '';
    const search = window.location.search ?? '';
    window.history.replaceState(window.history.state, '', `${pathname}${search}${targetHash}`);
    return true;
  } catch {
    return false;
  }
}

/** Only explicit user navigation calls this; permission refresh and polling never do. */
export function navigateWarSection(id: string): boolean {
  if (typeof document === 'undefined') return false;
  const target = document.getElementById(id);
  if (!target) return false;
  // Saved history is a native disclosure. Open it before focus/scroll.
  const disclosure = target.tagName === 'DETAILS' ? target as HTMLDetailsElement : target.closest('details');
  if (disclosure) disclosure.open = true;
  const reduced = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  const smooth = document.documentElement.dataset.effectsMotion === 'on' && !reduced;
  // Wrapping, zoom and large text can make the sticky bar much taller than a fixed rem offset.
  const navigation = document.querySelector<HTMLElement>('.war-report-nav');
  if (navigation) {
    const stickyTop = Number.parseFloat(window.getComputedStyle(navigation).top) || 0;
    target.style.scrollMarginBlockStart = `${Math.ceil(navigation.getBoundingClientRect().height + stickyTop + 16)}px`;
  }
  target.focus({ preventScroll: true });
  target.scrollIntoView({ behavior: smooth ? 'smooth' : 'instant', block: 'start' });
  return true;
}
