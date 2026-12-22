import { Icon } from '../ui/Icon';
import { useState, useMemo, useEffect, useRef } from 'react';
import type { MemberAttackMetrics } from './types';
import { DEFAULT_SCORING_CONFIG, type ScoringConfig } from '../../lib/warConfig';
import { TableMobileSort, tableControlFocus } from '../../lib/table-accessibility-controls';

const TORN_PROFILE_BASE = 'https://www.torn.com/profiles.php?XID=';

export type AttacksQuickFilter = 'all' | 'zero-war-hits' | 'below-average' | 'has-outside-hits';

export interface AttacksTableProps {
  members: MemberAttackMetrics[];
  onExportCsv: () => void;
  scoringConfig?: ScoringConfig;
  initialSearch?: string;
  initialQuickFilter?: AttacksQuickFilter;
}

interface AttackColumnDef {
  key: keyof MemberAttackMetrics;
  label: string;
  defaultVisible: boolean;
  hideWhenAllZero?: boolean;
  tooltip?: string;
}

const ALL_COLUMNS: readonly AttackColumnDef[] = [
  { key: 'member', label: 'Member', defaultVisible: true },
  { key: 'rank', label: 'Rank', defaultVisible: true },
  {
    key: 'warWins',
    label: 'War Wins',
    defaultVisible: true,
    tooltip: 'Winning outgoing war attacks (excluding assists, losses, stalemates, escapes, timeouts, and interrupted attempts).',
  },
  {
    key: 'verifiedAssists',
    label: 'Verified Assists',
    defaultVisible: true,
    tooltip: 'Uninterrupted war assists matched within ±10s to a teammate’s winning group attack (group modifier > 1) on the same defender.',
  },
  {
    key: 'unverifiedAssists',
    label: 'Unverified Assists',
    defaultVisible: true,
    hideWhenAllZero: true,
    tooltip: 'War assists that were interrupted or did not match a teammate’s winning group attack on the same defender within ±10s.',
  },
  {
    key: 'warLosses',
    label: 'War Losses',
    defaultVisible: true,
    tooltip: 'Non-winning, non-assist outgoing war attempts (Lost, Interrupted, Stalemate, Escape, Timeout, or interrupted attacks).',
  },
  {
    key: 'inside',
    label: 'Total war attempts',
    defaultVisible: false,
    tooltip: 'All outgoing war attempts combined (War Wins + Verified Assists + Unverified Assists + War Losses).',
  },
  {
    key: 'lostWarScore',
    label: 'Lost war points',
    defaultVisible: false,
    tooltip: 'Score points earned from outgoing war attacks with a Lost result under the active scoring rules.',
  },
  {
    key: 'validOutside',
    label: 'Outside hits (chain)',
    defaultVisible: true,
    hideWhenAllZero: true,
    tooltip: 'Winning outside hits that counted as part of a faction war chain.',
  },
  {
    key: 'invalidOutside',
    label: 'Other outside hits',
    defaultVisible: true,
    tooltip: 'Outside attacks that were not part of a valid war chain (0 score points).',
  },
  {
    key: 'defensiveHosps',
    label: 'Hospitalized teammates',
    defaultVisible: true,
    hideWhenAllZero: true,
    tooltip: 'Friendly hits that put our own teammates in hospital to deny the enemy easy points.',
  },
  {
    key: 'defensiveRevives',
    label: 'Our faction revives',
    defaultVisible: true,
    hideWhenAllZero: true,
    tooltip: 'Successful revives on our own faction teammates.',
  },
  {
    key: 'offensiveRevives',
    label: 'Other faction revives',
    defaultVisible: true,
    hideWhenAllZero: true,
    tooltip: 'Successful revives on opposing war faction targets.',
  },
  {
    key: 'totalRespect',
    label: 'Respect',
    defaultVisible: true,
    tooltip: 'Total respect earned across war hits, chain bonuses, and outside hits.',
  },
  {
    key: 'avgFairFight',
    label: 'Avg Fair Fight',
    defaultVisible: true,
    tooltip: 'Average Fair Fight multiplier (1.00x to 3.00x) on winning war hits.',
  },
  {
    key: 'mugs',
    label: 'Mugs',
    defaultVisible: false,
    tooltip: 'Successful mug attacks recorded during the war window.',
  },
  {
    key: 'overseasAttacks',
    label: 'Overseas Hits',
    defaultVisible: false,
    tooltip: 'Attacks landed on targets while traveling overseas.',
  },
  {
    key: 'retaliationHits',
    label: 'Retaliations',
    defaultVisible: false,
    tooltip: 'Retaliation hits landed shortly after an enemy attacked a teammate.',
  },
  { key: 'validScore', label: 'Score', defaultVisible: true },
  { key: 'losses', label: 'Hits taken', defaultVisible: true },
  {
    key: 'armoryXanaxTotal',
    label: 'Armory Xanax',
    defaultVisible: false,
    tooltip: 'Xanax used from or pulled/given from the faction armory during the selected pre-war and war window. Does not include personal Xanax or overdoses.',
  },
  {
    key: 'attacksPerXanax',
    label: 'Attacks / Xan',
    defaultVisible: false,
    tooltip: 'Total outgoing attacks divided by faction armory Xanax taken (1 Xanax = 250 energy, about 10 standard attacks).',
  },
] as const;

const ARMORY_XANAX_COLUMN_KEYS = new Set<keyof MemberAttackMetrics>([
  'armoryXanaxTotal',
  'attacksPerXanax',
]);

const LEGACY_BREAKDOWN_TOOLTIP = 'Not recorded in this saved report; regenerate to see war breakdown';

const QUICK_FILTERS: readonly { id: AttacksQuickFilter; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'zero-war-hits', label: '0 war hits' },
  { id: 'below-average', label: 'Below average' },
  { id: 'has-outside-hits', label: 'Has outside hits' },
];

function resolveWarHitCount(member: MemberAttackMetrics): number {
  if (typeof member.warWins === 'number' && Number.isFinite(member.warWins)) {
    return Math.max(0, member.warWins);
  }
  const losses = member.warLosses ?? member.lostWarAttacks ?? 0;
  return Math.max(0, (member.inside ?? 0) - losses);
}

function resolveMemberTotalRespect(member: MemberAttackMetrics): number | undefined {
  if (typeof member.totalRespect === 'number' && Number.isFinite(member.totalRespect)) {
    return Math.max(0, member.totalRespect);
  }
  if (
    member.warRespect !== undefined ||
    member.chainBonusRespect !== undefined ||
    member.outsideRespect !== undefined
  ) {
    const sum =
      (member.warRespect ?? 0) +
      (member.chainBonusRespect ?? 0) +
      (member.outsideRespect ?? 0);
    return Math.max(0, sum);
  }
  return undefined;
}

function resolveMemberAvgFairFight(member: MemberAttackMetrics): number | undefined {
  if (
    typeof member.avgFairFight === 'number' &&
    Number.isFinite(member.avgFairFight) &&
    member.avgFairFight > 0
  ) {
    return member.avgFairFight;
  }
  return undefined;
}

function isColumnAllZero(members: MemberAttackMetrics[], key: keyof MemberAttackMetrics): boolean {
  if (members.length === 0) return false;
  return members.every(m => {
    const raw = m[key];
    return typeof raw !== 'number' || !Number.isFinite(raw) || raw === 0;
  });
}

export function computeDefaultVisibleColumns(members: MemberAttackMetrics[]): Set<string> {
  const initial = new Set<string>();
  for (const col of ALL_COLUMNS) {
    if (!col.defaultVisible) continue;
    if (col.hideWhenAllZero && isColumnAllZero(members, col.key)) continue;
    initial.add(col.key);
  }
  if (members.some(m => m.armoryXanaxTotal !== undefined)) {
    initial.add('armoryXanaxTotal');
    initial.add('attacksPerXanax');
  }
  return initial;
}

export function filterAttackMembers(
  members: MemberAttackMetrics[],
  options: { search: string; quickFilter: AttacksQuickFilter },
): MemberAttackMetrics[] {
  const query = options.search.trim().toLowerCase();
  const meanScore =
    members.length > 0
      ? members.reduce((sum, m) => sum + (Number.isFinite(m.validScore) ? m.validScore : 0), 0) /
        members.length
      : 0;

  return members.filter(m => {
    if (query && !m.member.toLowerCase().includes(query)) {
      return false;
    }
    switch (options.quickFilter) {
      case 'zero-war-hits':
        return resolveWarHitCount(m) === 0;
      case 'below-average':
        return (Number.isFinite(m.validScore) ? m.validScore : 0) < meanScore;
      case 'has-outside-hits':
        return (m.invalidOutside ?? 0) > 0 || (m.validOutside ?? 0) > 0;
      case 'all':
      default:
        return true;
    }
  });
}

export interface AttackTableFooterTotals {
  memberCount: number;
  warWins: number | undefined;
  verifiedAssists: number | undefined;
  unverifiedAssists: number | undefined;
  warLosses: number | undefined;
  inside: number;
  lostWarScore: number | undefined;
  validOutside: number;
  invalidOutside: number;
  defensiveHosps: number;
  defensiveRevives: number;
  offensiveRevives: number;
  totalRespect: number | undefined;
  meanAvgFairFight: number | undefined;
  mugs: number | undefined;
  overseasAttacks: number | undefined;
  retaliationHits: number | undefined;
  totalValidScore: number;
  meanValidScore: number;
  losses: number;
  armoryXanaxTotal: number;
  attacksPerXanax: number | null;
}

function sumOptionalField(
  members: MemberAttackMetrics[],
  read: (m: MemberAttackMetrics) => number | undefined,
): number | undefined {
  let hasAny = false;
  let sum = 0;
  for (const m of members) {
    const val = read(m);
    if (typeof val === 'number' && Number.isFinite(val)) {
      hasAny = true;
      sum += val;
    }
  }
  return hasAny ? sum : undefined;
}

export function computeAttackTableFooter(members: MemberAttackMetrics[]): AttackTableFooterTotals {
  const memberCount = members.length;
  const warWins = sumOptionalField(members, m => m.warWins);
  const verifiedAssists = sumOptionalField(members, m => m.verifiedAssists);
  const unverifiedAssists = sumOptionalField(members, m => m.unverifiedAssists);
  const warLosses = sumOptionalField(members, m => m.warLosses);
  const lostWarScore = sumOptionalField(members, m => m.lostWarScore);
  const totalRespect = sumOptionalField(members, resolveMemberTotalRespect);
  const mugs = sumOptionalField(members, m => m.mugs);
  const overseasAttacks = sumOptionalField(members, m => m.overseasAttacks);
  const retaliationHits = sumOptionalField(members, m => m.retaliationHits);

  let inside = 0;
  let validOutside = 0;
  let invalidOutside = 0;
  let defensiveHosps = 0;
  let defensiveRevives = 0;
  let offensiveRevives = 0;
  let totalValidScore = 0;
  let losses = 0;
  let armoryXanaxTotal = 0;
  let totalAttacksForXanax = 0;
  let ffSum = 0;
  let ffCount = 0;

  for (const m of members) {
    inside += m.inside ?? 0;
    validOutside += m.validOutside ?? 0;
    invalidOutside += m.invalidOutside ?? 0;
    defensiveHosps += m.defensiveHosps ?? 0;
    defensiveRevives += m.defensiveRevives ?? 0;
    offensiveRevives += m.offensiveRevives ?? 0;
    totalValidScore += Number.isFinite(m.validScore) ? m.validScore : 0;
    losses += m.losses ?? 0;
    const xan = m.armoryXanaxTotal ?? 0;
    if (xan > 0) {
      armoryXanaxTotal += xan;
      totalAttacksForXanax += m.total ?? 0;
    }
    const ff = resolveMemberAvgFairFight(m);
    if (ff !== undefined) {
      ffSum += ff;
      ffCount += 1;
    }
  }

  return {
    memberCount,
    warWins,
    verifiedAssists,
    unverifiedAssists,
    warLosses,
    inside,
    lostWarScore,
    validOutside,
    invalidOutside,
    defensiveHosps,
    defensiveRevives,
    offensiveRevives,
    totalRespect,
    meanAvgFairFight: ffCount > 0 ? ffSum / ffCount : undefined,
    mugs,
    overseasAttacks,
    retaliationHits,
    totalValidScore,
    meanValidScore: memberCount > 0 ? totalValidScore / memberCount : 0,
    losses,
    armoryXanaxTotal,
    attacksPerXanax: armoryXanaxTotal > 0 ? totalAttacksForXanax / armoryXanaxTotal : null,
  };
}

function formatRespectValue(value: number | undefined): string {
  if (value === undefined) return '—';
  return value.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

function formatFairFightValue(value: number | undefined): string {
  if (value === undefined) return '—';
  return `${value.toFixed(2)}x`;
}

function MemberLink({ member }: { member: MemberAttackMetrics }) {
  if (!Number.isFinite(member.attackerId) || member.attackerId <= 0) {
    return <>{member.member}</>;
  }
  return (
    <a
      href={`${TORN_PROFILE_BASE}${member.attackerId}`}
      target="_blank"
      rel="noopener noreferrer"
      className={`text-inherit hover:text-primary underline-offset-2 hover:underline ${tableControlFocus}`}
    >
      {member.member}
    </a>
  );
}

export default function AttacksTable({
  members,
  onExportCsv,
  scoringConfig = DEFAULT_SCORING_CONFIG,
  initialSearch = '',
  initialQuickFilter = 'all',
}: AttacksTableProps) {
  const hasArmoryXanax = useMemo(
    () => members.some(m => m.armoryXanaxTotal !== undefined),
    [members],
  );
  const availableColumns = useMemo(
    () =>
      hasArmoryXanax
        ? ALL_COLUMNS
        : ALL_COLUMNS.filter(col => !ARMORY_XANAX_COLUMN_KEYS.has(col.key)),
    [hasArmoryXanax],
  );
  const [sortConfig, setSortConfig] = useState<{ key: keyof MemberAttackMetrics; direction: 'asc' | 'desc' } | null>(null);
  const [searchQuery, setSearchQuery] = useState(initialSearch);
  const [quickFilter, setQuickFilter] = useState<AttacksQuickFilter>(initialQuickFilter);
  const userToggledColsRef = useRef<Set<string>>(new Set());
  const [visibleCols, setVisibleCols] = useState<Set<string>>(() =>
    computeDefaultVisibleColumns(members),
  );
  const prevHasArmoryXanaxRef = useRef(hasArmoryXanax);
  const prevRosterSignatureRef = useRef(members.map(m => m.attackerId).join(','));
  const [detailsOpen, setDetailsOpen] = useState(false);
  const tableScrollRef = useRef<HTMLDivElement | null>(null);
  const [hasHorizontalOverflow, setHasHorizontalOverflow] = useState(false);

  // Sync smart default visibility if the loaded war roster changes (respecting manual toggles)
  useEffect(() => {
    const signature = members.map(m => m.attackerId).join(',');
    if (signature === prevRosterSignatureRef.current) return;
    prevRosterSignatureRef.current = signature;
    const defaults = computeDefaultVisibleColumns(members);
    setVisibleCols(current => {
      const next = new Set<string>(defaults);
      for (const key of userToggledColsRef.current) {
        if (current.has(key)) next.add(key);
        else next.delete(key);
      }
      return next;
    });
  }, [members]);

  useEffect(() => {
    const prev = prevHasArmoryXanaxRef.current;
    prevHasArmoryXanaxRef.current = hasArmoryXanax;
    if (prev === hasArmoryXanax) return;
    if (hasArmoryXanax) {
      setVisibleCols(current => {
        const next = new Set(current);
        next.add('armoryXanaxTotal');
        next.add('attacksPerXanax');
        return next;
      });
    } else {
      setVisibleCols(current => {
        const next = new Set(current);
        next.delete('armoryXanaxTotal');
        next.delete('attacksPerXanax');
        return next;
      });
      setSortConfig(current =>
        current && ARMORY_XANAX_COLUMN_KEYS.has(current.key) ? null : current,
      );
    }
  }, [hasArmoryXanax]);

  const visibleAvailableColumns = useMemo(
    () => availableColumns.filter(col => visibleCols.has(col.key)),
    [availableColumns, visibleCols],
  );

  const filteredMembers = useMemo(
    () => filterAttackMembers(members, { search: searchQuery, quickFilter }),
    [members, searchQuery, quickFilter],
  );

  const sortedMembers = useMemo(() => {
    const sortableMembers = [...filteredMembers];
    if (sortConfig !== null) {
      sortableMembers.sort((a, b) => {
        const readSortValue = (m: MemberAttackMetrics) => {
          if (sortConfig.key === 'totalRespect') return resolveMemberTotalRespect(m);
          if (sortConfig.key === 'avgFairFight') return resolveMemberAvgFairFight(m);
          return m[sortConfig.key];
        };
        const aValue = readSortValue(a);
        const bValue = readSortValue(b);
        if (aValue == null) return bValue == null ? 0 : 1;
        if (bValue == null) return -1;
        if (aValue < bValue) {
          return sortConfig.direction === 'asc' ? -1 : 1;
        }
        if (aValue > bValue) {
          return sortConfig.direction === 'asc' ? 1 : -1;
        }
        return 0;
      });
    }
    return sortableMembers;
  }, [filteredMembers, sortConfig]);

  const footerTotals = useMemo(
    () => computeAttackTableFooter(sortedMembers),
    [sortedMembers],
  );

  useEffect(() => {
    const el = tableScrollRef.current;
    if (!el) return;
    const checkOverflow = () => {
      setHasHorizontalOverflow(el.scrollWidth > el.clientWidth + 1);
    };
    checkOverflow();
    if (typeof ResizeObserver !== 'undefined') {
      const observer = new ResizeObserver(checkOverflow);
      observer.observe(el);
      return () => observer.disconnect();
    }
    window.addEventListener('resize', checkOverflow);
    return () => window.removeEventListener('resize', checkOverflow);
  }, [visibleCols, sortedMembers.length]);

  const toggleColumn = (key: string) => {
    if (key === 'member') return;
    userToggledColsRef.current.add(key);
    setVisibleCols(prev => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const requestSort = (key: keyof MemberAttackMetrics) => {
    let direction: 'asc' | 'desc' = 'asc';
    if (sortConfig && sortConfig.key === key && sortConfig.direction === 'asc') {
      direction = 'desc';
    }
    setSortConfig({ key, direction });
  };

  const weights = scoringConfig.weights;
  const isFiltered = searchQuery.trim().length > 0 || quickFilter !== 'all';

  return (
    <div>
      <div className="news-entry-header mb-4">
        <div className="space-y-1">
          <h3 className="theme-section-title">Front-Page Attack Report</h3>
          <p className="news-byline">War Wins · Assists · Losses · Outside Hits · Respect · Fair Fight · Score</p>
        </div>
        <button
          type="button"
          aria-label="Export member attacks CSV"
          onClick={onExportCsv}
          className={`btn btn-primary btn-sm min-h-11 shrink-0 flex items-center gap-2 self-start sm:self-auto ${tableControlFocus}`}
        >
          <Icon name="download" />
          <span className="text-sm font-medium">Export CSV</span>
        </button>
      </div>

      {/* Search & Quick Filter Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 mb-3 p-3 border border-[var(--theme-separator)] bg-base-100">
        <div className="flex flex-wrap items-center gap-2">
          <label className="sr-only" htmlFor="attacks-member-search">
            Search members
          </label>
          <input
            id="attacks-member-search"
            type="search"
            value={searchQuery}
            onChange={e => setSearchQuery(e.target.value)}
            placeholder="Search member…"
            aria-label="Search members"
            className={`input input-bordered input-sm min-h-10 w-full sm:w-52 ${tableControlFocus}`}
          />
          <div
            role="group"
            aria-label="Quick member filters"
            className="flex flex-wrap items-center gap-1.5"
          >
            {QUICK_FILTERS.map(filter => {
              const active = quickFilter === filter.id;
              return (
                <button
                  key={filter.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setQuickFilter(filter.id)}
                  className={`btn btn-xs min-h-9 px-2.5 ${
                    active
                      ? 'btn-primary font-semibold'
                      : 'btn-outline border-[var(--theme-separator)]'
                  } ${tableControlFocus}`}
                >
                  {filter.label}
                </button>
              );
            })}
          </div>
        </div>
        <p className="text-xs ledger-num theme-text-muted shrink-0">
          Showing {sortedMembers.length} of {members.length} {members.length === 1 ? 'member' : 'members'}
        </p>
      </div>

      {/* Column toggles */}
      <details
        open={detailsOpen}
        onToggle={(e) => setDetailsOpen(e.currentTarget.open)}
        className="bg-base-100 border border-[var(--theme-separator)] mb-3"
      >
        <summary className={`cursor-pointer text-sm p-3 min-h-11 font-medium ${tableControlFocus}`}>
          Choose columns ({visibleAvailableColumns.length} of {availableColumns.length} shown)
        </summary>
        <fieldset className="flex gap-2 text-xs flex-wrap p-3 pt-0">
          <legend className="sr-only">Visible columns</legend>
          {availableColumns.map(col => (
            <label
              key={col.key}
              title={col.tooltip}
              className="flex items-center gap-2 cursor-pointer text-xs min-h-11 px-3 rounded hover:bg-base-200"
            >
              <input
                type="checkbox"
                disabled={col.key === 'member'}
                checked={visibleCols.has(col.key)}
                onChange={() => toggleColumn(col.key)}
                className={`checkbox checkbox-sm checkbox-primary ${tableControlFocus}`}
              />
              <span>{col.label}{col.key === 'member' ? ' (always shown)' : ''}</span>
            </label>
          ))}
        </fieldset>
      </details>

      <TableMobileSort
        columns={availableColumns}
        sort={sortConfig}
        onChange={(key, direction) => setSortConfig({ key: key as keyof MemberAttackMetrics, direction })}
      />
      <p role="status" aria-live="polite" aria-atomic="true" className="text-xs text-base-content/80 mb-3">
        {sortConfig
          ? `Sorted by ${availableColumns.find(col => col.key === sortConfig.key)?.label}, ${sortConfig.direction === 'asc' ? 'ascending' : 'descending'}.`
          : 'Report order.'}
        {' '}
        {isFiltered
          ? `Showing ${sortedMembers.length} of ${members.length} ${members.length === 1 ? 'member' : 'members'}.`
          : `${members.length} ${members.length === 1 ? 'member' : 'members'}.`}
      </p>
      <details className="mb-3 border border-[var(--theme-separator)] bg-base-100">
        <summary className={`cursor-pointer min-h-11 p-3 text-sm ${tableControlFocus}`}>How scores work</summary>
        <div className="p-3 pt-0 text-sm space-y-2">
          <p>
            Outgoing war attempts are split into <strong>War Wins</strong> (successful war hits),{' '}
            <strong>Verified Assists</strong> (uninterrupted war assists matched within ±10s to a teammate’s winning group attack on the same defender),{' '}
            <strong>Unverified Assists</strong> (interrupted assists or assists without a matching teammate group win within ±10s), and{' '}
            <strong>War Losses</strong> (Lost, Interrupted, Stalemate, Escape, Timeout, or interrupted attacks).
          </p>
          <p>
            Outside hits count when their chain includes a winning war bonus hit. Other outside hits do not count toward score.
            Hospitalized teammates counts hits that put our own members in hospital. Our faction revives and Other faction revives count successful revives. Hits taken counts enemy war attacks against a member.
          </p>
          <p>
            Score adds war wins × {weights.warWin}, verified assists × {weights.verifiedAssist}, unverified assists × {weights.unverifiedAssist}, war losses × {weights.warLoss}, outside hits × {weights.validOutside}, our revives × {weights.defensiveRevive}, other revives × {weights.offensiveRevive}, and hospitalized teammates × {weights.defensiveHosp}.
          </p>
        </div>
      </details>

      {hasHorizontalOverflow && (
        <p className="hidden md:block text-xs theme-text-muted mb-1.5">
          Scroll sideways to see more columns. Member names stay pinned on the left.
        </p>
      )}

      {/* Desktop view */}
      <div
        ref={tableScrollRef}
        tabIndex={hasHorizontalOverflow ? 0 : undefined}
        className="hidden md:block overflow-x-auto"
      >
        <table className="table table-sm table-zebra w-full">
          <caption className="sr-only">Member attacks and score. Activate a column button to sort.</caption>
          <thead>
            <tr>
              {visibleAvailableColumns.map(col => {
                const isMember = col.key === 'member';
                return (
                  <th
                    key={col.key}
                    scope="col"
                    title={col.tooltip}
                    aria-sort={sortConfig?.key === col.key ? (sortConfig.direction === 'asc' ? 'ascending' : 'descending') : undefined}
                    className={`px-1.5 py-1 text-xs font-semibold align-bottom [overflow-wrap:normal] break-normal ${
                      isMember
                        ? 'text-left whitespace-nowrap sticky left-0 z-20 bg-base-100 border-r border-[var(--theme-separator)]'
                        : 'text-right whitespace-normal leading-tight'
                    }`}
                  >
                    <button
                      type="button"
                      title={col.tooltip}
                      onClick={() => requestSort(col.key)}
                      aria-label={`${col.label}: sort ${sortConfig?.key === col.key && sortConfig.direction === 'asc' ? 'descending' : 'ascending'}`}
                      className={`inline-flex items-center gap-1 min-h-11 min-w-11 px-1.5 py-1 w-full cursor-pointer text-inherit normal-case tracking-normal leading-tight [overflow-wrap:normal] break-normal ${
                        isMember ? 'justify-start text-left whitespace-nowrap' : 'justify-end text-right whitespace-normal'
                      } ${tableControlFocus}`}
                    >
                      <span>{col.label}</span>
                      <span aria-hidden="true" className="shrink-0 whitespace-nowrap">{sortConfig?.key === col.key ? (sortConfig.direction === 'asc' ? '↑' : '↓') : '↕'}</span>
                    </button>
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {sortedMembers.map((m, rowIndex) => {
              const memberRespect = resolveMemberTotalRespect(m);
              const memberAvgFf = resolveMemberAvgFairFight(m);
              return (
                <tr key={m.attackerId}>
                  {visibleCols.has('member') && (
                    <th
                      scope="row"
                      className={`text-left font-medium whitespace-nowrap px-2.5 py-2 sticky left-0 z-10 border-r border-[var(--theme-separator)] ${
                        rowIndex % 2 === 1 ? 'bg-base-200' : 'bg-base-100'
                      }`}
                    >
                      <MemberLink member={m} />
                    </th>
                  )}
                  {visibleCols.has('rank') && (
                    <td className="px-2 py-2 text-right whitespace-nowrap">
                      {m.rank}
                    </td>
                  )}
                  {visibleCols.has('warWins') && (
                    <td
                      className="px-2 py-2 text-right whitespace-nowrap tabular-nums"
                      title={m.warWins === undefined ? LEGACY_BREAKDOWN_TOOLTIP : `${m.warWins} winning war hits`}
                    >
                      {m.warWins ?? '—'}
                    </td>
                  )}
                  {visibleCols.has('verifiedAssists') && (
                    <td
                      className="px-2 py-2 text-right whitespace-nowrap tabular-nums"
                      title={
                        m.verifiedAssists === undefined
                          ? LEGACY_BREAKDOWN_TOOLTIP
                          : `${m.verifiedAssists} verified war assists (matched teammate winning group hit within ±10s)`
                      }
                    >
                      {m.verifiedAssists ?? '—'}
                    </td>
                  )}
                  {visibleCols.has('unverifiedAssists') && (
                    <td
                      className="px-2 py-2 text-right whitespace-nowrap tabular-nums"
                      title={
                        m.unverifiedAssists === undefined
                          ? LEGACY_BREAKDOWN_TOOLTIP
                          : `${m.unverifiedAssists} unverified or interrupted war assists`
                      }
                    >
                      {m.unverifiedAssists ?? '—'}
                    </td>
                  )}
                  {visibleCols.has('warLosses') && (
                    <td
                      className="px-2 py-2 text-right whitespace-nowrap tabular-nums"
                      title={m.warLosses === undefined ? LEGACY_BREAKDOWN_TOOLTIP : `${m.warLosses} non-winning outgoing war attempts`}
                    >
                      {m.warLosses ?? '—'}
                    </td>
                  )}
                  {visibleCols.has('inside') && (
                    <td className="px-2 py-2 text-right whitespace-nowrap tabular-nums">{m.inside}</td>
                  )}
                  {visibleCols.has('lostWarScore') && (
                    <td
                      className="px-2 py-2 text-right whitespace-nowrap tabular-nums"
                      title={m.lostWarAttacks === undefined ? 'Not recorded in this saved report; regenerate to see loss points' : `${m.lostWarAttacks} lost war attacks`}
                    >
                      {m.lostWarScore ?? '—'}
                      {m.lostWarAttacks !== undefined && (
                        <small className="block text-xs font-normal text-base-content/70">
                          {`${m.lostWarAttacks} ${m.lostWarAttacks === 1 ? 'attack' : 'attacks'}`}
                        </small>
                      )}
                    </td>
                  )}
                  {visibleCols.has('validOutside') && (
                    <td className="px-2 py-2 text-right whitespace-nowrap tabular-nums">{m.validOutside}</td>
                  )}
                  {visibleCols.has('invalidOutside') && (
                    <td className="px-2 py-2 text-right whitespace-nowrap tabular-nums">
                      {m.invalidOutside > 0 ? (
                        <span className="text-warning font-medium">{m.invalidOutside}</span>
                      ) : (
                        m.invalidOutside
                      )}
                    </td>
                  )}
                  {visibleCols.has('defensiveHosps') && (
                    <td className="px-2 py-2 text-right whitespace-nowrap tabular-nums">{m.defensiveHosps}</td>
                  )}
                  {visibleCols.has('defensiveRevives') && (
                    <td className="px-2 py-2 text-right whitespace-nowrap tabular-nums">{m.defensiveRevives}</td>
                  )}
                  {visibleCols.has('offensiveRevives') && (
                    <td className="px-2 py-2 text-right whitespace-nowrap tabular-nums">{m.offensiveRevives}</td>
                  )}
                  {visibleCols.has('totalRespect') && (
                    <td
                      className="px-2 py-2 text-right whitespace-nowrap tabular-nums"
                      title={
                        memberRespect !== undefined
                          ? `War: ${(m.warRespect ?? 0).toFixed(2)} · Chain bonus: ${(m.chainBonusRespect ?? 0).toFixed(2)} · Outside: ${(m.outsideRespect ?? 0).toFixed(2)}`
                          : 'Respect not recorded in this saved report'
                      }
                    >
                      {formatRespectValue(memberRespect)}
                    </td>
                  )}
                  {visibleCols.has('avgFairFight') && (
                    <td
                      className="px-2 py-2 text-right whitespace-nowrap tabular-nums"
                      title={
                        memberAvgFf !== undefined
                          ? `Average Fair Fight ${memberAvgFf.toFixed(2)}x on winning war hits`
                          : 'No winning war hits with Fair Fight recorded'
                      }
                    >
                      {formatFairFightValue(memberAvgFf)}
                    </td>
                  )}
                  {visibleCols.has('mugs') && (
                    <td className="px-2 py-2 text-right whitespace-nowrap tabular-nums">{m.mugs ?? '—'}</td>
                  )}
                  {visibleCols.has('overseasAttacks') && (
                    <td className="px-2 py-2 text-right whitespace-nowrap tabular-nums">{m.overseasAttacks ?? '—'}</td>
                  )}
                  {visibleCols.has('retaliationHits') && (
                    <td className="px-2 py-2 text-right whitespace-nowrap tabular-nums">{m.retaliationHits ?? '—'}</td>
                  )}
                  {visibleCols.has('validScore') && (
                    <td className="px-2 py-2 text-right whitespace-nowrap tabular-nums">{m.validScore.toFixed(1)}</td>
                  )}
                  {visibleCols.has('losses') && (
                    <td className="px-2 py-2 text-right whitespace-nowrap tabular-nums">
                      {m.losses === 0 ? '—' : <span className="text-error font-medium">{m.losses}</span>}
                    </td>
                  )}
                  {hasArmoryXanax && visibleCols.has('armoryXanaxTotal') && (
                    <td
                      className="px-2 py-2 text-right whitespace-nowrap tabular-nums"
                      title={`${m.armoryXanaxUsed ?? 0} used, ${m.armoryXanaxPulled ?? 0} pulled/given from armory`}
                    >
                      {m.armoryXanaxTotal ?? '—'}
                    </td>
                  )}
                  {hasArmoryXanax && visibleCols.has('attacksPerXanax') && (
                    <td
                      className="px-2 py-2 text-right whitespace-nowrap tabular-nums"
                      title={
                        m.attacksPerXanax != null
                          ? `${m.total} total attacks across ${m.armoryXanaxTotal ?? 0} armory Xanax`
                          : 'No faction armory Xanax taken in this window'
                      }
                    >
                      {m.attacksPerXanax != null ? m.attacksPerXanax.toFixed(1) : '—'}
                    </td>
                  )}
                </tr>
              );
            })}
            {sortedMembers.length === 0 && (
              <tr>
                <td
                  colSpan={visibleAvailableColumns.length}
                  className="text-center py-4 text-base-content/60 italic"
                >
                  {isFiltered ? 'No members match the current search or filter.' : 'No attack data available.'}
                </td>
              </tr>
            )}
          </tbody>
          {sortedMembers.length > 0 && (
            <tfoot>
              <tr className="font-semibold border-t-2 border-[var(--theme-border)] bg-base-200">
                {visibleCols.has('member') && (
                  <th
                    scope="row"
                    className="text-left font-bold whitespace-nowrap px-2.5 py-2 sticky left-0 z-10 bg-base-200 border-r border-[var(--theme-separator)]"
                  >
                    Totals / Avg
                  </th>
                )}
                {visibleCols.has('rank') && (
                  <td className="px-2 py-2 text-right whitespace-nowrap text-xs font-normal theme-text-muted">
                    {footerTotals.memberCount} {footerTotals.memberCount === 1 ? 'member' : 'members'}
                  </td>
                )}
                {visibleCols.has('warWins') && (
                  <td className="px-2 py-2 text-right whitespace-nowrap tabular-nums">
                    {footerTotals.warWins ?? '—'}
                  </td>
                )}
                {visibleCols.has('verifiedAssists') && (
                  <td className="px-2 py-2 text-right whitespace-nowrap tabular-nums">
                    {footerTotals.verifiedAssists ?? '—'}
                  </td>
                )}
                {visibleCols.has('unverifiedAssists') && (
                  <td className="px-2 py-2 text-right whitespace-nowrap tabular-nums">
                    {footerTotals.unverifiedAssists ?? '—'}
                  </td>
                )}
                {visibleCols.has('warLosses') && (
                  <td className="px-2 py-2 text-right whitespace-nowrap tabular-nums">
                    {footerTotals.warLosses ?? '—'}
                  </td>
                )}
                {visibleCols.has('inside') && (
                  <td className="px-2 py-2 text-right whitespace-nowrap tabular-nums">
                    {footerTotals.inside}
                  </td>
                )}
                {visibleCols.has('lostWarScore') && (
                  <td className="px-2 py-2 text-right whitespace-nowrap tabular-nums">
                    {footerTotals.lostWarScore ?? '—'}
                  </td>
                )}
                {visibleCols.has('validOutside') && (
                  <td className="px-2 py-2 text-right whitespace-nowrap tabular-nums">
                    {footerTotals.validOutside}
                  </td>
                )}
                {visibleCols.has('invalidOutside') && (
                  <td className="px-2 py-2 text-right whitespace-nowrap tabular-nums">
                    {footerTotals.invalidOutside}
                  </td>
                )}
                {visibleCols.has('defensiveHosps') && (
                  <td className="px-2 py-2 text-right whitespace-nowrap tabular-nums">
                    {footerTotals.defensiveHosps}
                  </td>
                )}
                {visibleCols.has('defensiveRevives') && (
                  <td className="px-2 py-2 text-right whitespace-nowrap tabular-nums">
                    {footerTotals.defensiveRevives}
                  </td>
                )}
                {visibleCols.has('offensiveRevives') && (
                  <td className="px-2 py-2 text-right whitespace-nowrap tabular-nums">
                    {footerTotals.offensiveRevives}
                  </td>
                )}
                {visibleCols.has('totalRespect') && (
                  <td className="px-2 py-2 text-right whitespace-nowrap tabular-nums">
                    {formatRespectValue(footerTotals.totalRespect)}
                  </td>
                )}
                {visibleCols.has('avgFairFight') && (
                  <td
                    className="px-2 py-2 text-right whitespace-nowrap tabular-nums"
                    title="Mean Avg Fair Fight across visible attackers"
                  >
                    {formatFairFightValue(footerTotals.meanAvgFairFight)}
                    {footerTotals.meanAvgFairFight !== undefined && (
                      <small className="block text-xs font-normal text-base-content/70">avg</small>
                    )}
                  </td>
                )}
                {visibleCols.has('mugs') && (
                  <td className="px-2 py-2 text-right whitespace-nowrap tabular-nums">
                    {footerTotals.mugs ?? '—'}
                  </td>
                )}
                {visibleCols.has('overseasAttacks') && (
                  <td className="px-2 py-2 text-right whitespace-nowrap tabular-nums">
                    {footerTotals.overseasAttacks ?? '—'}
                  </td>
                )}
                {visibleCols.has('retaliationHits') && (
                  <td className="px-2 py-2 text-right whitespace-nowrap tabular-nums">
                    {footerTotals.retaliationHits ?? '—'}
                  </td>
                )}
                {visibleCols.has('validScore') && (
                  <td className="px-2 py-2 text-right whitespace-nowrap tabular-nums">
                    {footerTotals.totalValidScore.toFixed(1)}
                    <small className="block text-xs font-normal text-base-content/70">
                      avg {footerTotals.meanValidScore.toFixed(1)}
                    </small>
                  </td>
                )}
                {visibleCols.has('losses') && (
                  <td className="px-2 py-2 text-right whitespace-nowrap tabular-nums">
                    {footerTotals.losses}
                  </td>
                )}
                {hasArmoryXanax && visibleCols.has('armoryXanaxTotal') && (
                  <td className="px-2 py-2 text-right whitespace-nowrap tabular-nums">
                    {footerTotals.armoryXanaxTotal}
                  </td>
                )}
                {hasArmoryXanax && visibleCols.has('attacksPerXanax') && (
                  <td className="px-2 py-2 text-right whitespace-nowrap tabular-nums">
                    {footerTotals.attacksPerXanax !== null ? footerTotals.attacksPerXanax.toFixed(1) : '—'}
                  </td>
                )}
              </tr>
            </tfoot>
          )}
        </table>
      </div>

      {/* Mobile view */}
      <div className="md:hidden flex flex-col gap-3 mt-3">
        {sortedMembers.length > 0 && (
          <div className="news-clipping p-3 text-xs space-y-1.5">
            <div className="font-bold text-base-content border-b border-[var(--theme-separator)] pb-1">
              Totals / Avg ({footerTotals.memberCount} {footerTotals.memberCount === 1 ? 'member' : 'members'})
            </div>
            <div className="grid grid-cols-2 gap-x-4 gap-y-1 ledger-num">
              <div>War Wins: <strong>{footerTotals.warWins ?? '—'}</strong></div>
              <div>Other Outside: <strong>{footerTotals.invalidOutside}</strong></div>
              <div>Respect: <strong>{formatRespectValue(footerTotals.totalRespect)}</strong></div>
              <div>Avg FF: <strong>{formatFairFightValue(footerTotals.meanAvgFairFight)}</strong></div>
              <div>Total Score: <strong>{footerTotals.totalValidScore.toFixed(1)}</strong></div>
              <div>Avg Score: <strong>{footerTotals.meanValidScore.toFixed(1)}</strong></div>
            </div>
          </div>
        )}
        {sortedMembers.map((m) => {
          const memberRespect = resolveMemberTotalRespect(m);
          const memberAvgFf = resolveMemberAvgFairFight(m);
          return (
            <div key={m.attackerId} className="theme-panel p-3">
              {visibleCols.has('member') && (
                <div className="flex items-center justify-between pb-2 border-b border-base-content/10 mb-2">
                  <span className="font-[var(--theme-font-display)] font-bold text-base text-primary">
                    <MemberLink member={m} />
                  </span>
                </div>
              )}
              <div className="grid grid-cols-2 gap-x-4 gap-y-1.5 text-xs">
                {visibleCols.has('rank') && (
                  <div className="flex justify-between items-center py-0.5 border-b border-base-content/5">
                    <span className="text-base-content/70">Rank:</span>
                    <span className="font-medium">
                      {m.rank}
                    </span>
                  </div>
                )}
                {visibleCols.has('warWins') && (
                  <div className="flex justify-between items-center py-0.5 border-b border-base-content/5">
                    <span className="text-base-content/70" title={ALL_COLUMNS.find(c => c.key === 'warWins')?.tooltip}>War Wins:</span>
                    <span
                      className="font-medium tabular-nums"
                      title={m.warWins === undefined ? LEGACY_BREAKDOWN_TOOLTIP : `${m.warWins} winning war hits`}
                    >
                      {m.warWins ?? '—'}
                    </span>
                  </div>
                )}
                {visibleCols.has('verifiedAssists') && (
                  <div className="flex justify-between items-center py-0.5 border-b border-base-content/5">
                    <span className="text-base-content/70" title={ALL_COLUMNS.find(c => c.key === 'verifiedAssists')?.tooltip}>Verified Assists:</span>
                    <span
                      className="font-medium tabular-nums"
                      title={
                        m.verifiedAssists === undefined
                          ? LEGACY_BREAKDOWN_TOOLTIP
                          : `${m.verifiedAssists} verified war assists (matched teammate winning group hit within ±10s)`
                      }
                    >
                      {m.verifiedAssists ?? '—'}
                    </span>
                  </div>
                )}
                {visibleCols.has('unverifiedAssists') && (
                  <div className="flex justify-between items-center py-0.5 border-b border-base-content/5">
                    <span className="text-base-content/70" title={ALL_COLUMNS.find(c => c.key === 'unverifiedAssists')?.tooltip}>Unverified Assists:</span>
                    <span
                      className="font-medium tabular-nums"
                      title={
                        m.unverifiedAssists === undefined
                          ? LEGACY_BREAKDOWN_TOOLTIP
                          : `${m.unverifiedAssists} unverified or interrupted war assists`
                      }
                    >
                      {m.unverifiedAssists ?? '—'}
                    </span>
                  </div>
                )}
                {visibleCols.has('warLosses') && (
                  <div className="flex justify-between items-center py-0.5 border-b border-base-content/5">
                    <span className="text-base-content/70" title={ALL_COLUMNS.find(c => c.key === 'warLosses')?.tooltip}>War Losses:</span>
                    <span
                      className="font-medium tabular-nums"
                      title={m.warLosses === undefined ? LEGACY_BREAKDOWN_TOOLTIP : `${m.warLosses} non-winning outgoing war attempts`}
                    >
                      {m.warLosses ?? '—'}
                    </span>
                  </div>
                )}
                {visibleCols.has('inside') && (
                  <div className="flex justify-between items-center py-0.5 border-b border-base-content/5">
                    <span className="text-base-content/70">Total war attempts:</span>
                    <span className="font-medium tabular-nums">{m.inside}</span>
                  </div>
                )}
                {visibleCols.has('lostWarScore') && (
                  <div className="flex justify-between items-center py-0.5 border-b border-base-content/5">
                    <span className="text-base-content/70">Lost war points:</span>
                    <span
                      className="font-medium text-right tabular-nums"
                      title={m.lostWarAttacks === undefined ? 'Not recorded in this saved report; regenerate to see loss points' : `${m.lostWarAttacks} lost war attacks`}
                    >
                      {m.lostWarScore ?? '—'}
                      {m.lostWarAttacks !== undefined && (
                        <small className="block text-xs font-normal text-base-content/70">
                          {`${m.lostWarAttacks} ${m.lostWarAttacks === 1 ? 'attack' : 'attacks'}`}
                        </small>
                      )}
                    </span>
                  </div>
                )}
                {visibleCols.has('validOutside') && (
                  <div className="flex justify-between items-center py-0.5 border-b border-base-content/5">
                    <span className="text-base-content/70">Outside hits (chain):</span>
                    <span className="font-medium tabular-nums">{m.validOutside}</span>
                  </div>
                )}
                {visibleCols.has('invalidOutside') && (
                  <div className="flex justify-between items-center py-0.5 border-b border-base-content/5">
                    <span className="text-base-content/70">Other outside hits:</span>
                    <span className="font-medium tabular-nums">{m.invalidOutside}</span>
                  </div>
                )}
                {visibleCols.has('defensiveHosps') && (
                  <div className="flex justify-between items-center py-0.5 border-b border-base-content/5">
                    <span className="text-base-content/70">Hospitalized teammates:</span>
                    <span className="font-medium tabular-nums">{m.defensiveHosps}</span>
                  </div>
                )}
                {visibleCols.has('defensiveRevives') && (
                  <div className="flex justify-between items-center py-0.5 border-b border-base-content/5">
                    <span className="text-base-content/70">Our revives:</span>
                    <span className="font-medium tabular-nums">{m.defensiveRevives}</span>
                  </div>
                )}
                {visibleCols.has('offensiveRevives') && (
                  <div className="flex justify-between items-center py-0.5 border-b border-base-content/5">
                    <span className="text-base-content/70">Other revives:</span>
                    <span className="font-medium tabular-nums">{m.offensiveRevives}</span>
                  </div>
                )}
                {visibleCols.has('totalRespect') && (
                  <div className="flex justify-between items-center py-0.5 border-b border-base-content/5">
                    <span className="text-base-content/70">Respect:</span>
                    <span className="font-medium tabular-nums">{formatRespectValue(memberRespect)}</span>
                  </div>
                )}
                {visibleCols.has('avgFairFight') && (
                  <div className="flex justify-between items-center py-0.5 border-b border-base-content/5">
                    <span className="text-base-content/70">Avg Fair Fight:</span>
                    <span className="font-medium tabular-nums">{formatFairFightValue(memberAvgFf)}</span>
                  </div>
                )}
                {visibleCols.has('mugs') && (
                  <div className="flex justify-between items-center py-0.5 border-b border-base-content/5">
                    <span className="text-base-content/70">Mugs:</span>
                    <span className="font-medium tabular-nums">{m.mugs ?? '—'}</span>
                  </div>
                )}
                {visibleCols.has('overseasAttacks') && (
                  <div className="flex justify-between items-center py-0.5 border-b border-base-content/5">
                    <span className="text-base-content/70">Overseas Hits:</span>
                    <span className="font-medium tabular-nums">{m.overseasAttacks ?? '—'}</span>
                  </div>
                )}
                {visibleCols.has('retaliationHits') && (
                  <div className="flex justify-between items-center py-0.5 border-b border-base-content/5">
                    <span className="text-base-content/70">Retaliations:</span>
                    <span className="font-medium tabular-nums">{m.retaliationHits ?? '—'}</span>
                  </div>
                )}
                {visibleCols.has('validScore') && (
                  <div className="flex justify-between items-center py-0.5 border-b border-base-content/5">
                    <span className="text-base-content/70">Score:</span>
                    <span className="font-medium tabular-nums">{m.validScore.toFixed(1)}</span>
                  </div>
                )}
                {visibleCols.has('losses') && (
                  <div className="flex justify-between items-center py-0.5 border-b border-base-content/5">
                    <span className="text-base-content/70">Hits taken:</span>
                    <span className="font-medium tabular-nums">
                      {m.losses === 0 ? '—' : <span className="text-error font-medium">{m.losses}</span>}
                    </span>
                  </div>
                )}
                {hasArmoryXanax && visibleCols.has('armoryXanaxTotal') && (
                  <div className="flex justify-between items-center py-0.5 border-b border-base-content/5">
                    <span className="text-base-content/70" title={ALL_COLUMNS.find(c => c.key === 'armoryXanaxTotal')?.tooltip}>Armory Xanax:</span>
                    <span
                      className="font-medium tabular-nums"
                      title={`${m.armoryXanaxUsed ?? 0} used, ${m.armoryXanaxPulled ?? 0} pulled/given from armory`}
                    >
                      {m.armoryXanaxTotal ?? '—'}
                    </span>
                  </div>
                )}
                {hasArmoryXanax && visibleCols.has('attacksPerXanax') && (
                  <div className="flex justify-between items-center py-0.5 border-b border-base-content/5">
                    <span className="text-base-content/70" title={ALL_COLUMNS.find(c => c.key === 'attacksPerXanax')?.tooltip}>Attacks / Xan:</span>
                    <span
                      className="font-medium tabular-nums"
                      title={
                        m.attacksPerXanax != null
                          ? `${m.total} total attacks across ${m.armoryXanaxTotal ?? 0} armory Xanax`
                          : 'No faction armory Xanax taken in this window'
                      }
                    >
                      {m.attacksPerXanax != null ? m.attacksPerXanax.toFixed(1) : '—'}
                    </span>
                  </div>
                )}
              </div>
            </div>
          );
        })}
        {sortedMembers.length === 0 && (
          <div className="text-center py-4 text-base-content/60 italic text-xs">
            {isFiltered ? 'No members match the current search or filter.' : 'No attack data available.'}
          </div>
        )}
      </div>
    </div>
  );
}
