import type { MemberPayoutBreakdown } from '../../lib/payout-engine';
import type { WarAchievementCard } from '../../lib/war-achievements';
import { tableControlFocus } from '../../lib/table-accessibility-controls';

export interface WarAchievementsGridProps {
  achievements: readonly WarAchievementCard[];
  slackers: readonly MemberPayoutBreakdown[];
  minAttacksRequired: number;
  hideSlackers: boolean;
  onToggleHideSlackers?: (hide: boolean) => void;
  showSlackersCard?: boolean;
}

/**
 * Renders the 8 Per-War Achievement Cards with clean empty states when nobody qualifies,
 * plus the dedicated Slackers card with a "Hide Slackers" toggle (#26).
 */
export function WarAchievementsGrid({
  achievements,
  slackers,
  minAttacksRequired,
  hideSlackers,
  onToggleHideSlackers,
  showSlackersCard = true,
}: WarAchievementsGridProps) {
  return (
    <div className="space-y-4">
      {/* Dedicated Slackers Card */}
      {showSlackersCard && (
        <section className="theme-panel p-4 space-y-3" aria-label="Slackers summary">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="space-y-0.5">
              <div className="flex items-center gap-2">
                <h4 className="font-bold text-sm text-base-content">Slackers</h4>
                <span className="badge badge-sm badge-outline ledger-num">
                  {slackers.length} non-qualifying
                </span>
              </div>
              <p className="text-xs theme-text-muted">
                {minAttacksRequired > 0
                  ? `Members below the minimum threshold of ${minAttacksRequired} attack${minAttacksRequired === 1 ? '' : 's'} required to qualify for payout.`
                  : 'Set Minimum Attacks Required above 0 to flag low-activity members as slackers.'}
              </p>
            </div>

            {onToggleHideSlackers && (
              <label className="inline-flex items-center gap-2 cursor-pointer text-xs font-semibold">
                <input
                  type="checkbox"
                  className={`toggle toggle-sm toggle-primary ${tableControlFocus}`}
                  checked={hideSlackers}
                  onChange={e => onToggleHideSlackers(e.target.checked)}
                />
                <span>Hide Slackers</span>
              </label>
            )}
          </div>

          {slackers.length === 0 ? (
            <p className="text-xs theme-text-muted italic">
              {minAttacksRequired > 0
                ? 'Everyone met the minimum attack requirement — zero slackers this war.'
                : 'No members are currently flagged as slackers.'}
            </p>
          ) : (
            <ul className="flex flex-wrap gap-2" aria-label="List of non-qualifying members">
              {slackers.map(slacker => (
                <li
                  key={slacker.memberId}
                  className="badge badge-ghost badge-sm gap-1.5 py-2.5 px-2.5"
                >
                  <span className="font-semibold">{slacker.memberName}</span>
                  <span className="theme-text-muted ledger-num">
                    ({slacker.qualifyingAttacks}/{minAttacksRequired})
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {/* 8 Bonus-Eligible War Awards */}
      <section className="space-y-2.5" aria-label="Bonus-eligible war awards">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div className="space-y-0.5">
            <h4 className="font-bold text-sm text-base-content">Bonus-Eligible War Awards</h4>
            <p className="text-xs theme-text-muted">
              Matches the war-stat leaders from Overview&rsquo;s Front-Page Awards, paired with top payout to help you spot quick bonus winners.
            </p>
          </div>
          <span className="text-xs theme-text-muted">
            {achievements.filter(a => a.awarded).length} of {achievements.length} awarded
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {achievements.map(card => (
            <article
              key={card.id}
              data-achievement-id={card.id}
              className={`theme-panel-raised p-3.5 flex flex-col justify-between gap-2 ${
                card.awarded ? '' : 'border-dashed'
              }`}
            >
              <div className="space-y-0.5">
                <div className="flex items-start justify-between gap-2">
                  <h5 className="font-bold text-sm text-base-content leading-snug">
                    {card.title}
                  </h5>
                  <span className="news-byline shrink-0">{card.metricLabel}</span>
                </div>
                <p className="text-xs theme-text-muted">{card.subtitle}</p>
              </div>

              {card.awarded && card.winner ? (
                <div className="pt-2 border-t border-[var(--theme-separator)] space-y-1">
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="font-bold text-sm text-base-content truncate">
                      {card.winner.memberName}
                    </span>
                    <span className="text-xs font-bold text-primary ledger-num shrink-0">
                      {card.formattedValue}
                    </span>
                  </div>
                  {card.detail && (
                    <p className="text-xs theme-text-muted ledger-num">{card.detail}</p>
                  )}
                  {card.tiedWinners.length > 1 && (
                    <p className="text-xs theme-text-muted">
                      Tied with:{' '}
                      {card.tiedWinners
                        .slice(1)
                        .map(w => w.memberName)
                        .join(', ')}
                    </p>
                  )}
                </div>
              ) : (
                <p className="pt-2 border-t border-[var(--theme-separator)] text-xs italic theme-text-muted">
                  {card.emptyStateText}
                </p>
              )}
            </article>
          ))}
        </div>
      </section>
    </div>
  );
}
